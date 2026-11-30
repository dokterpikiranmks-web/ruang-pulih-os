/**
 * Ruang Pulih OS — AI WhatsApp Receptionist Engine (Gemini + Supabase Auto-Booking)
 * Persona: Admin Ruang Pulih Makassar (WITA / Asia/Makassar)
 * Lokasi: Jl. Batua Raya 10B No. 9, Makassar
 */

import { z } from 'zod';
import crypto from 'crypto';
import { createAdminClient } from '@/lib/supabase/server';
import { callGeminiJSON } from '@/lib/gemini/client';
import { normalizeIndonesianPhone } from '@/lib/utils/phone';
import {
  calculateDaySlots,
  calculateWAFollowUpTriggers,
  formatWITADate,
  formatWITADateTime,
  formatWITATime,
  getWITAParts,
  createWITAISOString,
  DAILY_SLOT_STARTS,
} from '@/lib/utils/timezone';
import { evaluateReminderEligibility } from '@/lib/wa/reminder-guard';

export const DEFAULT_TRIGGER_KEYWORDS = [
  'totok',
  'saraf',
  'syaraf',
  'ruang pulih',
  'terapi',
  'tarif',
  'biaya',
  'harga',
  'jadwal',
  'alamat',
  'batua',
  'kebas',
  'kesemutan',
  'pinggang',
  'kejepit',
  'tensi',
  'gula',
  'lambung',
  'gerd',
  'daftar',
  'booking',
  'klinik',
  'praktik',
  'praktek',
  'hipnoterapi',
  '[sumber: website',
  'ref:',
];

export const GeminiReceptionistResponseSchema = z.object({
  reply_text: z.string().describe('Teks balasan ramah dalam bahasa Indonesia santun, ringkas 2-4 paragraf'),
  action: z.enum(['CONTINUE_CONVERSATION', 'CREATE_BOOKING', 'REQUEST_HUMAN']),
  booking_data: z
    .object({
      full_name: z.string().nullable().optional(),
      complaint_summary: z.string().nullable().optional(),
      package_type: z.enum(['SINGLE_150K', 'PACKAGE_3X_400K']).nullable().optional(),
      slot_start: z.string().nullable().optional(), // ISO 8601 string (+08:00)
    })
    .nullable()
    .optional(),
});

export type GeminiReceptionistResponse = z.infer<typeof GeminiReceptionistResponseSchema>;

/**
 * Check if incoming message has any trigger keyword (case-insensitive)
 */
export function hasClinicTrigger(message: string, keywords: string[] = DEFAULT_TRIGGER_KEYWORDS): boolean {
  if (!message || typeof message !== 'string') return false;
  const lower = message.toLowerCase();
  return keywords.some((kw) => lower.includes(kw.toLowerCase()));
}

/**
 * Extract source attribution from web CTA template
 * e.g. "[Sumber: Website | Ref: web_ad1_saraf]"
 */
export function extractSourceAttribution(message: string): string {
  if (!message) return 'wa_ctwa_or_direct';

  const match = message.match(/\[(?:sumber:\s*website\s*\|\s*)?ref:\s*([^\]]+)\]/i);
  if (match && match[1]) {
    return match[1].trim();
  }

  if (message.toLowerCase().includes('[sumber: website')) {
    return 'website_referral';
  }

  return 'wa_ctwa_or_direct';
}

/**
 * Detect emergency red flags (chest pain, acute stroke signs, heavy bleeding, loss of consciousness)
 */
export function detectMedicalEmergency(text: string): boolean {
  if (!text) return false;
  const lower = text.toLowerCase();

  const emergencyPhrases = [
    'nyeri dada',
    'sesak berat mendadak',
    'sesak nafas berat mendadak',
    'sesak napas berat mendadak',
    'lumpuh mendadak',
    'bicara pelo mendadak',
    'kelemahan sebelah mendadak',
    'pendarahan hebat',
    'pendarahan banyak',
    'muntah darah',
    'pingsan',
    'hilang kesadaran',
    'tidak sadarkan diri',
  ];

  return emergencyPhrases.some((phrase) => lower.includes(phrase));
}

export interface AvailableSlotInfo {
  date_str: string; // YYYY-MM-DD
  date_formatted: string;
  slot_start: string; // ISO 8601
  time_label: string;
  is_available: boolean;
}

/**
 * Fetch real-time 7-day slot availability in Asia/Makassar (WITA)
 */
export async function getUpcomingWITASlots(daysAhead: number = 7): Promise<{
  slots: AvailableSlotInfo[];
  summaryText: string;
}> {
  const admin = createAdminClient();
  const now = new Date();
  const nowMs = now.getTime();
  const nowWita = getWITAParts(now);

  const startIso = createWITAISOString(nowWita.year, nowWita.month, nowWita.day, 0, 0, 0);

  // End of window (7 days ahead)
  const endDateObj = new Date(now.getTime() + daysAhead * 24 * 60 * 60 * 1000);
  const endWita = getWITAParts(endDateObj);
  const endIso = createWITAISOString(endWita.year, endWita.month, endWita.day, 23, 59, 59);

  const bookedStarts = new Set<string>();

  try {
    const { data: booked } = await admin
      .from('appointments')
      .select('slot_start, status')
      .gte('slot_start', startIso)
      .lte('slot_start', endIso)
      .in('status', ['BOOKED', 'CONFIRMED']);

    if (booked) {
      for (const row of booked) {
        bookedStarts.add(new Date(row.slot_start).toISOString());
      }
    }
  } catch (err) {
    console.warn('[Receptionist Engine] Failed to fetch booked slots:', err);
  }

  const allSlots: AvailableSlotInfo[] = [];
  const linesByDay: string[] = [];

  for (let i = 0; i < daysAhead; i++) {
    const dayDate = new Date(now.getTime() + i * 24 * 60 * 60 * 1000);
    const dayWita = getWITAParts(dayDate);
    const dateStr = `${dayWita.year}-${String(dayWita.month).padStart(2, '0')}-${String(dayWita.day).padStart(2, '0')}`;
    const daySlots = calculateDaySlots(dateStr);
    const dayFormatted = formatWITADate(new Date(daySlots[0].slot_start));

    const slotStatuses: string[] = [];

    for (const slot of daySlots) {
      const slotMs = new Date(slot.slot_start).getTime();
      const slotIso = new Date(slot.slot_start).toISOString();
      const isPast = slotMs <= nowMs + 15 * 60 * 1000; // exclude slots starting in <= 15m
      const isBooked = bookedStarts.has(slotIso);
      const isAvailable = !isPast && !isBooked;

      allSlots.push({
        date_str: dateStr,
        date_formatted: dayFormatted,
        slot_start: slot.slot_start,
        time_label: slot.time_label,
        is_available: isAvailable,
      });

      const timeOnly = slot.time_label.split(' - ')[0] + ' WITA';
      slotStatuses.push(`${timeOnly}: ${isAvailable ? '✅ Tersedia' : '❌ Penuh/Lewat'}`);
    }

    linesByDay.push(`• ${dayFormatted}:\n  ${slotStatuses.join(' | ')}`);
  }

  return {
    slots: allSlots,
    summaryText: linesByDay.join('\n'),
  };
}

/**
 * Execute Atomic Booking in Supabase
 */
export async function executeAutoBooking(params: {
  sessionPhone: string;
  fullName: string;
  complaintSummary: string;
  packageType: 'SINGLE_150K' | 'PACKAGE_3X_400K';
  slotStart: string;
  sourceAttribution?: string;
}): Promise<{
  success: boolean;
  appointmentId?: string;
  confirmationMessage?: string;
  error?: string;
}> {
  const admin = createAdminClient();
  const phoneResult = normalizeIndonesianPhone(params.sessionPhone);
  if (!phoneResult.isValid) {
    return { success: false, error: 'Nomor WhatsApp tidak valid.' };
  }

  const normalizedPhone = phoneResult.normalized;
  const pinLast4 = phoneResult.pin_last4;

  const slotStartDate = new Date(params.slotStart);
  if (isNaN(slotStartDate.getTime())) {
    return { success: false, error: 'Format slot_start tidak valid.' };
  }

  // Calculate slot_end (+60 minutes)
  const slotEndDate = new Date(slotStartDate.getTime() + 60 * 60 * 1000);
  const endParts = getWITAParts(slotEndDate);
  const slotEndIso = createWITAISOString(
    endParts.year,
    endParts.month,
    endParts.day,
    endParts.hour,
    endParts.minute,
    0
  );

  // 1. Check or create patient
  let patientId: string;
  let magicToken: string;

  const { data: existingPatient } = await admin
    .from('patients')
    .select('id, magic_token')
    .eq('whatsapp', normalizedPhone)
    .maybeSingle();

  if (existingPatient) {
    patientId = existingPatient.id;
    magicToken = existingPatient.magic_token;
    await admin
      .from('patients')
      .update({
        full_name: params.fullName,
        pin_last4: pinLast4,
      })
      .eq('id', patientId);
  } else {
    magicToken = `rp-${crypto.randomBytes(8).toString('hex')}`;
    const { data: newPatient, error: pErr } = await admin
      .from('patients')
      .insert({
        full_name: params.fullName,
        whatsapp: normalizedPhone,
        magic_token: magicToken,
        pin_last4: pinLast4,
        address: 'Makassar',
      })
      .select('id')
      .single();

    if (pErr || !newPatient) {
      console.error('[Receptionist] Failed to create patient:', pErr);
      return { success: false, error: 'Gagal mencatat data pasien.' };
    }
    patientId = newPatient.id;
  }

  // 2. Create lead triage entry
  const { data: leadData } = await admin
    .from('leads_triage')
    .insert({
      complaint_category: params.complaintSummary,
      triage_summary: `Pendaftaran mandiri via AI Resepsionis WA: ${params.complaintSummary}`,
      disclaimer_accepted: true,
      utm_source: 'wa_receptionist_bot',
      utm_content: params.sourceAttribution || 'wa_ctwa_or_direct',
    })
    .select('id')
    .single();

  const leadId = leadData?.id || null;

  // 3. Insert Appointment with anti-double-booking unique index check
  const { data: appt, error: apptError } = await admin
    .from('appointments')
    .insert({
      patient_id: patientId,
      lead_id: leadId,
      slot_start: params.slotStart,
      slot_end: slotEndIso,
      package_type: params.packageType,
      status: 'BOOKED',
      amount_paid_idr: 0,
      notes: `[Booking WA Bot] ${params.complaintSummary}`,
      utm_source: 'wa_receptionist_bot',
      utm_content: params.sourceAttribution || 'wa_ctwa_or_direct',
    })
    .select('id')
    .single();

  if (apptError) {
    if (
      apptError.code === '23505' ||
      apptError.message?.includes('idx_unique_active_slot') ||
      apptError.message?.toLowerCase().includes('unique')
    ) {
      return {
        success: false,
        error: 'Maaf, slot jadwal ini baru saja diambil pasien lain. Silakan pilih jam kosong lainnya.',
      };
    }
    console.error('[Receptionist] Appointment insert error:', apptError);
    return { success: false, error: 'Gagal memesan slot jadwal di sistem.' };
  }

  const appointmentId = appt.id;
  const nowMs = Date.now();
  const triggers = calculateWAFollowUpTriggers(params.slotStart);
  const formattedDateTime = formatWITADateTime(slotStartDate);
  const formattedTime = formatWITATime(slotStartDate);
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://ruang-pulih-os.vercel.app';
  const intakeUrl = `${baseUrl}/intake/${magicToken}`;

  // 4. Enqueue reminders to wa_queue
  const queueInserts: Array<{
    appointment_id: string;
    patient_id: string;
    trigger_type: 'H_MINUS_1' | 'H_MINUS_2H';
    scheduled_for: string;
    message_body: string;
    status: 'PENDING';
    retry_count: number;
  }> = [];

  // Check H_MINUS_1 eligibility
  const h1Eval = evaluateReminderEligibility({
    triggerType: 'H_MINUS_1',
    appointment: {
      id: appointmentId,
      slot_start: params.slotStart,
      slot_end: slotEndIso,
      status: 'BOOKED',
    },
    hasPriorSent: false,
    nowMs,
  });

  if (h1Eval.eligible || h1Eval.action === 'DEFER') {
    queueInserts.push({
      appointment_id: appointmentId,
      patient_id: patientId,
      trigger_type: 'H_MINUS_1',
      scheduled_for: triggers.hMinus1,
      message_body: `Halo *${params.fullName}*, mengingatkan jadwal terapi di Ruang Pulih Makassar besok:\n\n📅 *Waktu:* Besok pukul ${formattedTime}\n📍 *Lokasi:* Jl. Batua Raya 10B No. 9, Makassar\n\nMohon hadir 10 menit lebih awal. Jika berhalangan hadir, silakan balas pesan ini agar slot dapat dialihkan. Terima kasih!`,
      status: 'PENDING',
      retry_count: 0,
    });
  }

  // Check H_MINUS_2H eligibility
  const h2Eval = evaluateReminderEligibility({
    triggerType: 'H_MINUS_2H',
    appointment: {
      id: appointmentId,
      slot_start: params.slotStart,
      slot_end: slotEndIso,
      status: 'BOOKED',
    },
    hasPriorSent: false,
    nowMs,
  });

  if (h2Eval.eligible || h2Eval.action === 'DEFER') {
    queueInserts.push({
      appointment_id: appointmentId,
      patient_id: patientId,
      trigger_type: 'H_MINUS_2H',
      scheduled_for: triggers.hMinus2h,
      message_body: `Halo *${params.fullName}*, pengingat keberangkatan: Sesi terapi Anda di Ruang Pulih Makassar akan dimulai dalam 2 jam (pukul ${formattedTime}).\n\nRuangan dan praktisi kami di Jl. Batua Raya 10B No. 9 Makassar siap menyambut Anda. Hati-hati di jalan!`,
      status: 'PENDING',
      retry_count: 0,
    });
  }

  if (queueInserts.length > 0) {
    await admin.from('wa_queue').insert(queueInserts);
  }

  // 5. Generate confirmation ticket message
  const packageLabel =
    params.packageType === 'SINGLE_150K'
      ? '1 Sesi Terapi Awal (Rp 150.000 / 60 Menit)'
      : 'Paket Pemulihan 3 Sesi (Rp 400.000 - Hemat Rp 50.000)';

  const confirmationMessage = `Alhamdulillah, terima kasih Bapak/Ibu *${params.fullName}*. Reservasi jadwal terapi Anda di *Ruang Pulih Makassar* telah berhasil terdaftar! 🌿

📋 *TIKET JADWAL KEDATANGAN:*
• *Nama Pasien:* ${params.fullName}
• *Jadwal Terapi:* ${formattedDateTime}
• *Pilihan Paket:* ${packageLabel}
• *Alamat Klinik:* Jl. Batua Raya 10B No. 9, Makassar (Panakkukang / Batua)
• *Peta Google Maps:* https://maps.google.com/?q=Ruang+Pulih+Makassar

💡 *Panduan Sebelum Datang:*
- Kenakan pakaian santai / longgar (kaos & celana training).
- Hindari makan berat 1 jam sebelum terapi.
- Mohon hadir 10 menit lebih awal.

📝 *Kuesioner Singkat (60 Detik):*
Agar praktisi kami dapat mempelajari riwayat keluhan Anda sebelum tiba, silakan lengkapi formulir awal di sini:
👉 ${intakeUrl}
*(Gunakan 4 digit terakhir nomor WhatsApp Anda: **${pinLast4}** sebagai PIN masuk)*

Sampai bertemu di klinik. Jika ingin mengubah jadwal, silakan hubungi kami kembali. Semoga lekas pulih!`;

  return {
    success: true,
    appointmentId,
    confirmationMessage,
  };
}

/**
 * Main AI Receptionist Processor
 */
export async function processReceptionistChat(params: {
  phone: string;
  senderName?: string;
  incomingMessage: string;
  sourceAttribution?: string;
  chatHistory: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>;
}): Promise<{
  replyText: string;
  action: 'CONTINUE_CONVERSATION' | 'CREATE_BOOKING' | 'REQUEST_HUMAN';
  bookingResult?: { success: boolean; error?: string; appointmentId?: string };
}> {
  // Fetch real-time available slots for the prompt
  const slotData = await getUpcomingWITASlots(7);

  const systemInstruction = `Anda adalah AI Resepsionis & Asisten Administrasi resmi dari "Ruang Pulih Makassar", klinik terapi pemulihan tubuh & saraf di Makassar.
Anda bertugas melayani pasien melalui WhatsApp secara santun, ramah, hangat, tenang, dan bersahabat untuk rentang usia 32–60 tahun (bahasa Indonesia yang sopan dan mudah dipahami, hindari istilah teknis yang rumit).

KEPATUHAN & PANTANGAN MUTLAK (STRICT COMPLIANCE):
1. DILARANG KERAS menggunakan kata "dokter", "kedokteran", atau istilah medis formal dokter. Gunakan sebutan "praktisi kami" atau "terapis kami".
2. DILARANG menjanjikan kesembuhan 100% atau hasil instan. Sampaikan bahwa pemulihan adalah proses bertahap melalui rilis ketegangan saraf & perbaikan fungsional tubuh.
3. Batasi panjang setiap balasan maksimal 2-4 paragraf pendek agar nyaman dibaca di layar HP WhatsApp.

INFORMASI AKURAT KLINIK:
- Metode: Totok Saraf terarah (tanpa obat kimia, tanpa jarum, stimulasi titik meridian & saraf tepi) dipadukan pendekatan Holistik Fungsional untuk mencari akar masalah & menyusun panduan pemulihan di rumah.
- Tarif: 
  * 1 Sesi: Rp 150.000 (durasi 60 menit sesi privat)
  * Paket Pemulihan 3 Sesi: Rp 400.000 (hemat Rp 50.000, sesi ke-2 & 3 dijadwalkan bertahap setelah evaluasi sesi pertama)
- Alamat Lengkap: Jl. Batua Raya 10B No. 9, Makassar (daerah Batua / Panakkukang).
- Jam Operasional Sesi (WITA): Tepat 3 sesi per hari:
  1. Sesi Pagi: 10:00 – 11:00 WITA
  2. Sesi Sore: 16:00 – 17:00 WITA
  3. Sesi Malam: 19:00 – 20:00 WITA

JADWAL REAL-TIME 7 HARI KE DEPAN (WITA):
${slotData.summaryText}

ALUR PERCAKAPAN & PENDAFTARAN:
- Jika pasien bertanya info umum (alamat, tarif, metode, keluhan seperti pinggang kejepit, leher kaku, kebas kaki/tangan, migrain, asam lambung/gerd), jawab dengan hangat, jelaskan bagaimana terapi totok saraf membantu meredakan ketegangan tersebut, lalu tawarkan jadwal kosong terdekat.
- Jika pasien ingin mendaftar / konsultasi langsung, bantu kumpulkan data pendaftaran secara bertahap atau sekaligus:
  1. Nama Lengkap pasien
  2. Keluhan singkat yang dirasakan
  3. Pilihan Paket (1 Sesi Rp 150rb atau Paket 3 Sesi Rp 400rb)
  4. Pilihan Tanggal & Jam Sesi yang masih berstatus "Tersedia"
- JIKA DAN HANYA JIKA ke-4 data di atas sudah lengkap dan slot yang dipilih pasien valid dan berstatus tersedia:
  * Set action: "CREATE_BOOKING"
  * Isi booking_data dengan: full_name, complaint_summary, package_type ('SINGLE_150K' atau 'PACKAGE_3X_400K'), dan slot_start (format ISO 8601 dengan offset +08:00, contoh: "2026-12-01T10:00:00+08:00").
  * reply_text bisa berupa pesan penutup ramah sebelum tiket dibuat.
- Jika data belum lengkap, atau slot yang diminta pasien penuh/tidak tersedia:
  * Set action: "CONTINUE_CONVERSATION"
  * Berikan balasan informatif dan tanyakan data yang belum lengkap atau tawarkan jam kosong lain yang tertera di atas.
  * booking_data: null
- Jika pasien meminta berbicara langsung dengan praktisi manusia atau menolak bicara dengan bot:
  * Set action: "REQUEST_HUMAN"
  * Sampaikan bahwa pesan akan segera diteruskan ke praktisi kami.`;

  // Build conversational context
  const historyParts = params.chatHistory.map((m) => `${m.role === 'user' ? 'Pasien' : 'Admin'}: ${m.content}`).join('\n');
  const userPrompt = `RIWAYAT PERCAKAPAN SEBELUMNYA:
${historyParts || '(Belum ada percakapan sebelumnya)'}

PESAN BARU DARI PASIEN (${params.senderName || 'Pasien'}):
"${params.incomingMessage}"

Berikan respon JSON terstruktur sesuai schema.`;

  try {
    const geminiRes = await callGeminiJSON({
      prompt: userPrompt,
      systemInstruction,
      schema: GeminiReceptionistResponseSchema,
      endpoint: '/api/webhooks/fonnte',
      agentName: 'wa_receptionist_bot',
      tier: 'flash',
      temperature: 0.3,
    });

    const parsed = geminiRes.data;

    // Handle Booking action
    if (parsed.action === 'CREATE_BOOKING' && parsed.booking_data?.slot_start && parsed.booking_data.full_name) {
      const bookingOutcome = await executeAutoBooking({
        sessionPhone: params.phone,
        fullName: parsed.booking_data.full_name,
        complaintSummary: parsed.booking_data.complaint_summary || 'Keluhan umum saraf / ketegangan tubuh',
        packageType: parsed.booking_data.package_type || 'SINGLE_150K',
        slotStart: parsed.booking_data.slot_start,
        sourceAttribution: params.sourceAttribution,
      });

      if (bookingOutcome.success && bookingOutcome.confirmationMessage) {
        return {
          replyText: bookingOutcome.confirmationMessage,
          action: 'CREATE_BOOKING',
          bookingResult: {
            success: true,
            appointmentId: bookingOutcome.appointmentId,
          },
        };
      } else {
        // Slot failed or already taken
        return {
          replyText: `Mohon maaf Bapak/Ibu ${parsed.booking_data.full_name}, slot jam yang dipilih baru saja terisi atau berhalangan. Berikut jadwal terdekat kami yang masih tersedia:\n\n${slotData.summaryText}\n\nKira-kira Bapak/Ibu berkenan di tanggal dan jam berapa di antara pilihan tersebut?`,
          action: 'CONTINUE_CONVERSATION',
          bookingResult: {
            success: false,
            error: bookingOutcome.error,
          },
        };
      }
    }

    return {
      replyText: parsed.reply_text,
      action: parsed.action,
    };
  } catch (err) {
    console.error('[Receptionist Engine] Gemini call failed, using graceful fallback:', err);
    // Graceful fallback response
    const fallbackText = `Halo! Terima kasih telah menghubungi *Ruang Pulih Makassar* 🌿\n\nKami melayani terapi Totok Saraf terarah untuk meredakan nyeri pinggang, leher kaku, saraf kejepit, kebas kesemutan, hingga pemulihan stamina.\n\n📍 *Alamat:* Jl. Batua Raya 10B No. 9, Makassar\n🏷️ *Tarif:* Rp 150.000 / Sesi privat 60 menit\n⏰ *Sesi:* 10.00, 16.00, dan 19.00 WITA\n\nBoleh kami bantu dengan nama lengkap Bapak/Ibu dan keluhan yang dirasakan saat ini?`;

    return {
      replyText: fallbackText,
      action: 'CONTINUE_CONVERSATION',
    };
  }
}
