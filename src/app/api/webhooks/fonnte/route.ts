import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { normalizeIndonesianPhone } from '@/lib/utils/phone';
import { sendWhatsAppViaFonnte } from '@/lib/wa/fonnte';
import {
  hasClinicTrigger,
  extractSourceAttribution,
  detectMedicalEmergency,
  detectPsychologicalCrisis,
  detectServiceRoute,
  buildHandoverReplyMessage,
  buildPractitionerLeadSummaryMessage,
  getPractitionerWaNumber,
  processReceptionistChat,
  DEFAULT_TRIGGER_KEYWORDS,
  type HandoverReason,
  type ServiceRoute,
} from '@/lib/wa/receptionist-engine';

export const maxDuration = 30;
export const dynamic = 'force-dynamic';

// In-memory cache for anti-duplicate prevention (5 seconds window)
const recentMessages = new Map<string, { text: string; timestamp: number }>();

function isRecentDuplicate(phone: string, text: string): boolean {
  const now = Date.now();
  const key = phone;
  const prev = recentMessages.get(key);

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

async function notifyPractitionerHandover(params: {
  patientPhone: string;
  patientName?: string | null;
  serviceRoute: ServiceRoute;
  reason: HandoverReason;
  complaintSummary: string;
}) {
  const practitionerPhone = getPractitionerWaNumber();
  // Prevent self-loop if practitioner tests using their own private number
  if (!practitionerPhone || practitionerPhone === params.patientPhone) {
    return;
  }

  const summaryMsg = buildPractitionerLeadSummaryMessage({
    patientName: params.patientName,
    patientPhone: params.patientPhone,
    serviceRoute: params.serviceRoute,
    reason: params.reason,
    complaintSummary: params.complaintSummary,
  });

  try {
    await sendWhatsAppViaFonnte({
      target: practitionerPhone,
      message: summaryMsg,
    });
  } catch (err) {
    console.warn('[Fonnte Webhook] Failed to notify practitioner handover:', err);
  }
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

    if (isGroup || rawSender.includes('@g.us')) {
      return NextResponse.json({ status: 'ignored', reason: 'group_message' });
    }

    const phoneNormalizedResult = normalizeIndonesianPhone(rawSender);
    if (!phoneNormalizedResult.isValid) {
      return NextResponse.json({ status: 'ignored', reason: 'invalid_phone_number' });
    }
    const phone = phoneNormalizedResult.normalized;

    if (!rawMessage && !hasMedia) {
      return NextResponse.json({ status: 'ignored', reason: 'empty_content' });
    }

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
    const triggerKeywords = Array.from(
      new Set([
        ...DEFAULT_TRIGGER_KEYWORDS,
        ...((settings?.trigger_keywords as string[]) || []),
      ])
    );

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
      .select('id, phone, status, paused_until, source_attribution, last_interaction_at, draft_data')
      .eq('phone', phone)
      .maybeSingle();

    const now = new Date();

    if (session) {
      if (session.status === 'HUMAN_HANDOVER') {
        return NextResponse.json({ status: 'ignored', reason: 'human_handover' });
      }

      if (session.status === 'PAUSED') {
        if (session.paused_until && new Date(session.paused_until) > now) {
          return NextResponse.json({ status: 'ignored', reason: 'session_paused' });
        }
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

    const isSessionExpired =
      !session ||
      now.getTime() - new Date(session.last_interaction_at).getTime() > 24 * 60 * 60 * 1000;

    // 6. Strict Trigger Gate for Mixed Safe Mode
    if (isSessionExpired && botMode === 'MIXED_SAFE') {
      const isTriggered = hasClinicTrigger(rawMessage, triggerKeywords);
      if (!isTriggered) {
        return NextResponse.json({ status: 'ignored', reason: 'no_clinic_trigger' });
      }
    }

    const extractedSource = extractSourceAttribution(rawMessage);
    const sourceAttribution =
      session?.source_attribution && session.source_attribution !== 'wa_ctwa_or_direct'
        ? session.source_attribution
        : extractedSource;

    const detectedRoute = detectServiceRoute(rawMessage);

    // Create or touch session
    if (!session) {
      await admin.from('wa_bot_sessions').insert({
        phone,
        sender_name: senderName,
        status: 'BOT_ACTIVE',
        source_attribution: sourceAttribution,
        draft_data: { service_route: detectedRoute },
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
        'Baik Bapak/Ibu, pesan/lampiran ini saya teruskan langsung kepada praktisi kami (*Bapak Ahmad Jawahir Zain, CHt*) ya agar dicek dengan teliti. Mohon tunggu sebentar, akan segera dibalas langsung. 🌿';

      const pausedUntil24h = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
      await admin
        .from('wa_bot_sessions')
        .update({
          status: 'HUMAN_HANDOVER',
          paused_until: pausedUntil24h,
          draft_data: {
            service_route: detectedRoute,
            handover_reason: 'COMPLEX_CLINICAL',
            lead_summary: rawMessage || `[Lampiran: ${mediaFilename || 'Media/Voice Note'}]`,
            updated_at: now.toISOString(),
          },
          updated_at: now.toISOString(),
        })
        .eq('phone', phone);

      await admin.from('wa_bot_messages').insert([
        {
          session_phone: phone,
          role: 'user',
          content: rawMessage
            ? `[Media/Lampiran: ${mediaFilename || 'file'}] ${rawMessage}`
            : '[Media/Voice Note/Lampiran]',
        },
        {
          session_phone: phone,
          role: 'assistant',
          content: handoverMsg,
        },
      ]);

      await sendWhatsAppViaFonnte({
        target: phone,
        message: handoverMsg,
      });

      await notifyPractitionerHandover({
        patientPhone: phone,
        patientName: senderName,
        serviceRoute: detectedRoute,
        reason: 'COMPLEX_CLINICAL',
        complaintSummary: rawMessage || `Mengirim lampiran (${mediaFilename || 'Media/VN'})`,
      });

      return NextResponse.json({ status: 'handled', action: 'media_handover' });
    }

    // 8A. Auto-Handover: Psychological Crisis Red-Flag Check
    if (detectPsychologicalCrisis(rawMessage)) {
      const crisisMsg = buildHandoverReplyMessage('CRISIS');
      const pausedUntil72h = new Date(now.getTime() + 72 * 60 * 60 * 1000).toISOString();

      await admin
        .from('wa_bot_sessions')
        .update({
          status: 'HUMAN_HANDOVER',
          paused_until: pausedUntil72h,
          draft_data: {
            service_route: 'HIPNOTERAPI',
            handover_reason: 'CRISIS',
            lead_summary: rawMessage.slice(0, 180),
            updated_at: now.toISOString(),
          },
          updated_at: now.toISOString(),
        })
        .eq('phone', phone);

      await admin.from('wa_bot_messages').insert([
        { session_phone: phone, role: 'user', content: rawMessage },
        { session_phone: phone, role: 'assistant', content: crisisMsg },
      ]);

      await sendWhatsAppViaFonnte({
        target: phone,
        message: crisisMsg,
      });

      await notifyPractitionerHandover({
        patientPhone: phone,
        patientName: senderName,
        serviceRoute: 'HIPNOTERAPI',
        reason: 'CRISIS',
        complaintSummary: rawMessage,
      });

      return NextResponse.json({ status: 'handled', action: 'crisis_handover' });
    }

    // 8B. Auto-Handover: Medical Emergency Red-Flag Check
    if (detectMedicalEmergency(rawMessage)) {
      const emergencyMsg = buildHandoverReplyMessage('MEDICAL_EMERGENCY');
      const pausedUntil24h = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();

      await admin
        .from('wa_bot_sessions')
        .update({
          status: 'HUMAN_HANDOVER',
          paused_until: pausedUntil24h,
          draft_data: {
            service_route: detectedRoute,
            handover_reason: 'MEDICAL_EMERGENCY',
            lead_summary: rawMessage.slice(0, 180),
            updated_at: now.toISOString(),
          },
          updated_at: now.toISOString(),
        })
        .eq('phone', phone);

      await admin.from('wa_bot_messages').insert([
        { session_phone: phone, role: 'user', content: rawMessage },
        { session_phone: phone, role: 'assistant', content: emergencyMsg },
      ]);

      await sendWhatsAppViaFonnte({
        target: phone,
        message: emergencyMsg,
      });

      await notifyPractitionerHandover({
        patientPhone: phone,
        patientName: senderName,
        serviceRoute: detectedRoute,
        reason: 'MEDICAL_EMERGENCY',
        complaintSummary: rawMessage,
      });

      return NextResponse.json({ status: 'handled', action: 'emergency_handover' });
    }

    // 9. Fetch Recent Chat History (Last 10 messages)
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

    await admin.from('wa_bot_messages').insert({
      session_phone: phone,
      role: 'user',
      content: rawMessage,
    });

    // 10. Process with Dual-Service Gemini Receptionist Brain + Real-time WITA Slots
    const botResult = await processReceptionistChat({
      phone,
      senderName,
      incomingMessage: rawMessage,
      sourceAttribution,
      chatHistory,
    });

    await sendWhatsAppViaFonnte({
      target: phone,
      message: botResult.replyText,
    });

    await admin.from('wa_bot_messages').insert({
      session_phone: phone,
      role: 'assistant',
      content: botResult.replyText,
    });

    if (botResult.action === 'CREATE_BOOKING') {
      const pausedUntil12h = new Date(now.getTime() + 12 * 60 * 60 * 1000).toISOString();
      await admin
        .from('wa_bot_sessions')
        .update({
          status: 'PAUSED',
          paused_until: pausedUntil12h,
          draft_data: {
            service_route: botResult.serviceRoute,
            updated_at: now.toISOString(),
          },
          updated_at: now.toISOString(),
        })
        .eq('phone', phone);
    } else if (botResult.action === 'REQUEST_HUMAN') {
      const handoverReason: HandoverReason = botResult.handoverReason || 'USER_REQUEST';
      const pauseHours = handoverReason === 'CRISIS' ? 72 : 24;
      const pausedUntil = new Date(now.getTime() + pauseHours * 60 * 60 * 1000).toISOString();

      await admin
        .from('wa_bot_sessions')
        .update({
          status: 'HUMAN_HANDOVER',
          paused_until: pausedUntil,
          draft_data: {
            service_route: botResult.serviceRoute,
            handover_reason: handoverReason,
            lead_summary: botResult.leadSummary || rawMessage.slice(0, 180),
            updated_at: now.toISOString(),
          },
          updated_at: now.toISOString(),
        })
        .eq('phone', phone);

      await notifyPractitionerHandover({
        patientPhone: phone,
        patientName: senderName,
        serviceRoute: botResult.serviceRoute,
        reason: handoverReason,
        complaintSummary: botResult.leadSummary || rawMessage,
      });
    } else {
      await admin
        .from('wa_bot_sessions')
        .update({
          draft_data: {
            service_route: botResult.serviceRoute,
            updated_at: now.toISOString(),
          },
          updated_at: now.toISOString(),
        })
        .eq('phone', phone);
    }

    return NextResponse.json({
      status: 'success',
      action: botResult.action,
      serviceRoute: botResult.serviceRoute,
      bookingResult: botResult.bookingResult,
    });
  } catch (err) {
    console.error('[Fonnte Webhook] Unexpected error:', err);
    return NextResponse.json({ status: 'error', message: (err as Error).message }, { status: 200 });
  }
}
