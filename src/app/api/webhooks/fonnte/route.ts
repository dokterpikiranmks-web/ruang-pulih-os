import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { normalizeIndonesianPhone } from '@/lib/utils/phone';
import { sendWhatsAppViaFonnte } from '@/lib/wa/fonnte';
import {
  hasClinicTrigger,
  extractSourceAttribution,
  detectMedicalEmergency,
  processReceptionistChat,
  DEFAULT_TRIGGER_KEYWORDS,
} from '@/lib/wa/receptionist-engine';

export const maxDuration = 30;
export const dynamic = 'force-dynamic';

// In-memory cache for anti-duplicate prevention (5 seconds window)
const recentMessages = new Map<string, { text: string; timestamp: number }>();

function isRecentDuplicate(phone: string, text: string): boolean {
  const now = Date.now();
  const key = phone;
  const prev = recentMessages.get(key);

  // Clean old entries (older than 15s)
  if (recentMessages.size > 200) {
    for (const [k, v] of recentMessages.entries()) {
      if (now - v.timestamp > 15000) recentMessages.delete(k);
    }
  }

  if (prev && prev.text === text && now - prev.timestamp < 5000) {
    return true;
  }

  recentMessages.set(key, { text, timestamp: now });
  return false;
}

export async function POST(request: Request) {
  try {
    // 1. Defensive Parsing of Fonnte Payload (JSON or FormData)
    let payload: Record<string, unknown> = {};

    const contentType = request.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      payload = await request.json().catch(() => ({}));
    } else {
      const formData = await request.formData().catch(() => null);
      if (formData) {
        for (const [key, value] of formData.entries()) {
          payload[key] = value;
        }
      }
    }

    const rawSender = String(payload.sender || payload.from || payload.phone || '').trim();
    const rawMessage = String(payload.message || payload.text || '').trim();
    const senderName = String(payload.name || payload.pushname || 'Pasien').trim();
    const mediaUrl = payload.url ? String(payload.url) : null;
    const mediaFilename = payload.filename ? String(payload.filename) : null;
    const isGroup = Boolean(payload.isgroup === true || payload.isgroup === 'true' || payload.member);
    const hasMedia = Boolean(mediaUrl || mediaFilename);

    // 2. Anti-Loop & Group Filters
    if (!rawSender) {
      return NextResponse.json({ status: 'ignored', reason: 'empty_sender' });
    }

    // Ignore Group Messages
    if (isGroup || rawSender.includes('@g.us')) {
      return NextResponse.json({ status: 'ignored', reason: 'group_message' });
    }

    // Normalize Indonesian Phone Number (628...)
    const phoneNormalizedResult = normalizeIndonesianPhone(rawSender);
    if (!phoneNormalizedResult.isValid) {
      return NextResponse.json({ status: 'ignored', reason: 'invalid_phone_number' });
    }
    const phone = phoneNormalizedResult.normalized;

    // Ignore Empty Messages without media
    if (!rawMessage && !hasMedia) {
      return NextResponse.json({ status: 'ignored', reason: 'empty_content' });
    }

    // Anti-Duplicate (within 5 seconds)
    if (isRecentDuplicate(phone, rawMessage + (hasMedia ? '_media' : ''))) {
      return NextResponse.json({ status: 'ignored', reason: 'duplicate_5s' });
    }

    const admin = createAdminClient();

    // 3. Strict Gate: Bot Settings Check
    const { data: settings } = await admin
      .from('wa_bot_settings')
      .select('is_enabled, mode, trigger_keywords')
      .eq('id', 1)
      .maybeSingle();

    const isEnabled = settings?.is_enabled ?? false;
    const botMode = settings?.mode ?? 'MIXED_SAFE';
    const triggerKeywords = (settings?.trigger_keywords as string[]) || DEFAULT_TRIGGER_KEYWORDS;

    if (!isEnabled) {
      return NextResponse.json({ status: 'ignored', reason: 'bot_disabled' });
    }

    // 4. Strict Gate: Personal / Family Blacklist Check
    const { data: blacklisted } = await admin
      .from('wa_bot_ignored_numbers')
      .select('id, label')
      .eq('phone', phone)
      .maybeSingle();

    if (blacklisted) {
      return NextResponse.json({ status: 'ignored', reason: 'personal_blacklist', label: blacklisted.label });
    }

    // 5. Session Lookup
    const { data: session } = await admin
      .from('wa_bot_sessions')
      .select('id, phone, status, paused_until, source_attribution, last_interaction_at')
      .eq('phone', phone)
      .maybeSingle();

    const now = new Date();

    if (session) {
      // Check if paused or handed over to human
      if (session.status === 'HUMAN_HANDOVER') {
        return NextResponse.json({ status: 'ignored', reason: 'human_handover' });
      }

      if (session.status === 'PAUSED') {
        if (session.paused_until && new Date(session.paused_until) > now) {
          return NextResponse.json({ status: 'ignored', reason: 'session_paused' });
        }
        // Paused has expired, resume to BOT_ACTIVE
        await admin
          .from('wa_bot_sessions')
          .update({
            status: 'BOT_ACTIVE',
            paused_until: null,
            updated_at: now.toISOString(),
          })
          .eq('phone', phone);
      }
    }

    // Determine if this is a fresh conversation or expired interaction (> 24 hours ago)
    const isSessionExpired = !session || (now.getTime() - new Date(session.last_interaction_at).getTime() > 24 * 60 * 60 * 1000);

    // 6. Strict Trigger Gate for Mixed Safe Mode
    if (isSessionExpired && botMode === 'MIXED_SAFE') {
      const isTriggered = hasClinicTrigger(rawMessage, triggerKeywords);
      if (!isTriggered) {
        // 100% QUIET / SILENT for personal / family / friend chat!
        return NextResponse.json({ status: 'ignored', reason: 'no_clinic_trigger' });
      }
    }

    // Extract source attribution
    const extractedSource = extractSourceAttribution(rawMessage);
    const sourceAttribution =
      session?.source_attribution && session.source_attribution !== 'wa_ctwa_or_direct'
        ? session.source_attribution
        : extractedSource;

    // Create or touch session
    if (!session) {
      await admin.from('wa_bot_sessions').insert({
        phone,
        sender_name: senderName,
        status: 'BOT_ACTIVE',
        source_attribution: sourceAttribution,
        last_interaction_at: now.toISOString(),
      });
    } else {
      await admin
        .from('wa_bot_sessions')
        .update({
          sender_name: senderName,
          status: 'BOT_ACTIVE',
          source_attribution: sourceAttribution,
          last_interaction_at: now.toISOString(),
          updated_at: now.toISOString(),
        })
        .eq('phone', phone);
    }

    // 7. Auto-Handover: Media / Voice Note Check
    if (hasMedia) {
      const handoverMsg =
        'Baik Pak/Bu, pesan/lampiran ini saya teruskan langsung ke praktisi kami ya agar dicek dengan teliti. Mohon tunggu sebentar, akan segera dibalas setelah sesi terapi selesai. 🌿';

      // Set session to HUMAN_HANDOVER (pause for 24 hours)
      const pausedUntil24h = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
      await admin
        .from('wa_bot_sessions')
        .update({
          status: 'HUMAN_HANDOVER',
          paused_until: pausedUntil24h,
          updated_at: now.toISOString(),
        })
        .eq('phone', phone);

      // Record incoming and reply message
      await admin.from('wa_bot_messages').insert([
        {
          session_phone: phone,
          role: 'user',
          content: rawMessage ? `[Media/Lampiran: ${mediaFilename || 'file'}] ${rawMessage}` : '[Media/Voice Note/Lampiran]',
        },
        {
          session_phone: phone,
          role: 'assistant',
          content: handoverMsg,
        },
      ]);

      // Send 1 polite reply via Fonnte
      await sendWhatsAppViaFonnte({
        target: phone,
        message: handoverMsg,
        delay: '3',
      });

      return NextResponse.json({ status: 'handled', action: 'media_handover' });
    }

    // 8. Auto-Handover: Medical Emergency Red Flag Check
    if (detectMedicalEmergency(rawMessage)) {
      const emergencyMsg =
        '⚠️ *PERINGATAN DARURAT MEDIS:*\nGejala yang Bapak/Ibu sampaikan berpotensi membutuhkan penanganan medis segera. Mohon segera menuju *IGD Rumah Sakit terdekat* atau hubungi layanan ambulans gawat darurat (118/119).\n\nRuang Pulih Makassar bukan unit gawat darurat medis.';

      const pausedUntil24h = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
      await admin
        .from('wa_bot_sessions')
        .update({
          status: 'HUMAN_HANDOVER',
          paused_until: pausedUntil24h,
          updated_at: now.toISOString(),
        })
        .eq('phone', phone);

      await admin.from('wa_bot_messages').insert([
        {
          session_phone: phone,
          role: 'user',
          content: rawMessage,
        },
        {
          session_phone: phone,
          role: 'assistant',
          content: emergencyMsg,
        },
      ]);

      await sendWhatsAppViaFonnte({
        target: phone,
        message: emergencyMsg,
        delay: '2',
      });

      return NextResponse.json({ status: 'handled', action: 'emergency_handover' });
    }

    // 9. Fetch Recent Chat History (Last 8-10 messages)
    const { data: recentLogs } = await admin
      .from('wa_bot_messages')
      .select('role, content, created_at')
      .eq('session_phone', phone)
      .order('created_at', { ascending: true })
      .limit(10);

    const chatHistory = (recentLogs || []).map((m) => ({
      role: m.role as 'user' | 'assistant' | 'system',
      content: m.content,
    }));

    // Record incoming user message
    await admin.from('wa_bot_messages').insert({
      session_phone: phone,
      role: 'user',
      content: rawMessage,
    });

    // 10. Process with Gemini Receptionist Brain + Real-time WITA Slots
    const botResult = await processReceptionistChat({
      phone,
      senderName,
      incomingMessage: rawMessage,
      sourceAttribution,
      chatHistory,
    });

    // Send reply via Fonnte
    await sendWhatsAppViaFonnte({
      target: phone,
      message: botResult.replyText,
      delay: '3',
    });

    // Record assistant reply
    await admin.from('wa_bot_messages').insert({
      session_phone: phone,
      role: 'assistant',
      content: botResult.replyText,
    });

    // If auto-booking succeeded, pause session for 12 hours so it doesn't disturb patient
    if (botResult.action === 'CREATE_BOOKING') {
      const pausedUntil12h = new Date(now.getTime() + 12 * 60 * 60 * 1000).toISOString();
      await admin
        .from('wa_bot_sessions')
        .update({
          status: 'PAUSED',
          paused_until: pausedUntil12h,
          updated_at: now.toISOString(),
        })
        .eq('phone', phone);
    } else if (botResult.action === 'REQUEST_HUMAN') {
      const pausedUntil24h = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
      await admin
        .from('wa_bot_sessions')
        .update({
          status: 'HUMAN_HANDOVER',
          paused_until: pausedUntil24h,
          updated_at: now.toISOString(),
        })
        .eq('phone', phone);
    }

    return NextResponse.json({
      status: 'success',
      action: botResult.action,
      bookingResult: botResult.bookingResult,
    });
  } catch (err) {
    console.error('[Fonnte Webhook] Unexpected error:', err);
    // Always return HTTP 200 OK so Fonnte doesn't spam retry loops
    return NextResponse.json({ status: 'error', message: (err as Error).message }, { status: 200 });
  }
}
