/**
 * Ruang Pulih OS — Dual-Service AI WhatsApp Receptionist Engine (Gemini + Supabase Auto-Booking)
 * Layanan 1: Totok Saraf & Terapi Holistik (10:00, 16:00, 19:00 WITA)
 * Layanan 2: Hipnoterapi Klinis & Konseling (12:30, 20:30 WITA — Offline Makassar & Online Video Call)
 * Lokasi: Jl. Batua Raya 10B No. 9, Makassar (WITA / Asia/Makassar)
 */

import { z } from 'zod';
import crypto from 'crypto';
import { createAdminClient } from '@/lib/supabase/server';
import { callGeminiJSON } from '@/lib/gemini/client';
import { normalizeIndonesianPhone } from '@/lib/utils/phone';
import {
  calculateDaySlots,
  calculateHipnoterapiDaySlots,
  formatWITADate,
  formatWITADateTime,
  getWITAParts,
  createWITAISOString,
} from '@/lib/utils/timezone';
import {
  encodeServiceNotes,
  inferSlotDurationMinutes,
  isHipnoterapiSlotTime,
  parseAppointmentServiceMeta,
  SERVICE_PACKAGE_CATALOG,
  toDbPackageType,
  type ServiceCategory,
  type ServicePackageKey,
  type SessionFormat,
} from '@/lib/utils/service-meta';
import {
  buildExactPhoneCandidates,
  hasActiveSlotCollision,
  isAppointmentNonVisited,
} from '@/lib/appointments/repeat-booking';
import { syncAppointmentToDualClinic } from '@/lib/clinic/dual-clinic';
import { buildPreVisitReminderInserts } from '@/lib/wa/reminders';

export type ServiceRoute = 'TOTOK_SARAF' | 'HIPNOTERAPI' | 'AMBIGUOUS';

export type HandoverReason =
  | 'CRISIS'
  | 'MEDICAL_EMERGENCY'
  | 'COMPLEX_CLINICAL'
  | 'ONLINE_OR_HIGH_TICKET_PAYMENT'
  | 'USER_REQUEST';

export const DEFAULT_TRIGGER_KEYWORDS = [
  '[totok-saraf]',
  '[totok-tensi]',
  '[totok]',
  '[hipno-lambung]',
  '[hipno-tidur]',
  '[hipno]',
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
  'pegal',
  'tensi',
  'gula',
  'gula darah',
  'lambung',
  'gerd',
  'daftar',
  'booking',
  'klinik',
  'praktik',
  'praktek',
  'hipnoterapi',
  'hipno',
  'hipnotis',
  'konseling',
  'cemas',
  'anxiety',
  'overthinking',
  'insomnia',
  'sulit tidur',
  'susah tidur',
  'dada berdebar',
  'psikosomatis',
  'trauma',
  'stres',
  'stress',
  'emosi',
  'video call',
  '[sumber: website',
  'ref:',
];

export const GeminiReceptionistResponseSchema = z.object({
  reply_text: z.string().describe('Teks balasan ramah dalam bahasa Indonesia santun, ringkas 2-4 paragraf, tanpa URL https://'),
  action: z.enum([
    'CONTINUE_CONVERSATION',
    'CREATE_BOOKING',
    'CONFIRM_ATTENDANCE',
    'RESCHEDULE_BOOKING',
    'CANCEL_BOOKING',
    'REQUEST_HUMAN',
  ]),
  service_route: z.enum(['TOTOK_SARAF', 'HIPNOTERAPI', 'AMBIGUOUS']).nullable().optional(),
  handover_reason: z
    .enum(['CRISIS', 'MEDICAL_EMERGENCY', 'COMPLEX_CLINICAL', 'ONLINE_OR_HIGH_TICKET_PAYMENT', 'USER_REQUEST'])
    .nullable()
    .optional(),
  reschedule_slot_start: z.string().nullable().optional(), // ISO 8601 (+08:00) for RESCHEDULE_BOOKING
  booking_data: z
    .object({
      full_name: z.string().nullable().optional(),
      complaint_summary: z.string().nullable().optional(),
      service_type: z
        .enum([
          'TOTOK_SARAF',
          'HIPNOTERAPI_KONSULTASI',
          'HIPNOTERAPI_LENGKAP',
          'HIPNOTERAPI_PAKET_3',
        ])
        .nullable()
        .optional(),
      session_format: z.enum(['OFFLINE', 'ONLINE']).nullable().optional(),
      package_type: z
        .enum([
          'SINGLE_150K',
          'PACKAGE_3X_400K',
          'HIPNOTERAPI_KONSULTASI',
          'HIPNOTERAPI_LENGKAP',
          'HIPNOTERAPI_PAKET_3',
        ])
        .nullable()
        .optional(),
      slot_start: z.string().nullable().optional(), // ISO 8601 string (+08:00)
    })
    .nullable()
    .optional(),
});

export type GeminiReceptionistResponse = z.infer<typeof GeminiReceptionistResponseSchema>;

/**
 * Get practitioner private WhatsApp number for internal handover notifications.
 */
export function getPractitionerWaNumber(): string {
  const raw = process.env.PRACTITIONER_WA_NUMBER;
  if (raw && raw.trim() !== '') {
    const normalized = normalizeIndonesianPhone(raw);
    if (normalized.isValid) return normalized.normalized;
  }
  return '62811443327';
}

/**
 * Check if incoming message has any trigger keyword (case-insensitive)
 */
export function hasClinicTrigger(message: string, keywords: string[] = DEFAULT_TRIGGER_KEYWORDS): boolean {
  if (!message || typeof message !== 'string') return false;
  const lower = message.toLowerCase();
  return keywords.some((kw) => lower.includes(kw.toLowerCase()));
}

/**
 * Extract source attribution from web CTA template or prefix tags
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

  const prefixMatch = message.match(/\[(TOTOK(?:-[A-Z0-9_]+)?|HIPNO(?:-[A-Z0-9_]+)?)\]/i);
  if (prefixMatch && prefixMatch[1]) {
    return `prefix_${prefixMatch[1].toLowerCase()}`;
  }

  return 'wa_ctwa_or_direct';
}

/**
 * Deterministic Dual-Service Router (Prefix + Intent Keywords + Chat Context)
 */
export function detectServiceRoute(
  message: string,
  chatHistory: Array<{ role: 'user' | 'assistant' | 'system'; content: string }> = []
): ServiceRoute {
  const classifySingleText = (text: string): ServiceRoute => {
    if (!text) return 'AMBIGUOUS';
    const lower = text.toLowerCase();

    // 1. Explicit Prefix Routing (Highest priority)
    if (/\[totok(?:-[a-z0-9_]+)?\]/i.test(text)) return 'TOTOK_SARAF';
    if (/\[hipno(?:-[a-z0-9_]+)?\]/i.test(text)) return 'HIPNOTERAPI';

    // 2. Strong Intent Keywords
    const totokCues = [
      'totok',
      'saraf kejepit',
      'syaraf kejepit',
      'kebas',
      'kesemutan',
      'pinggang',
      'pegal',
      'tensi',
      'darah tinggi',
      'gula darah',
      'diabetes',
      'kolesterol',
      'asam urat',
      'lutut',
      'leher kaku',
      'pundak',
      'pijat',
    ];

    const hipnoCues = [
      'hipnoterapi',
      'hipnotis',
      'hipno',
      'konseling',
      'psikosomatis',
      'psikologis',
      'overthinking',
      'anxiety',
      'cemas',
      'kecemasan',
      'insomnia',
      'sulit tidur',
      'susah tidur',
      'trauma',
      'fobia',
      'phobia',
      'emosi',
      'dada berdebar',
      'stres',
      'stress',
      'panik',
      'pikiran',
      'mental',
      'video call',
    ];

    const hasTotok = totokCues.some((kw) => lower.includes(kw));
    const hasHipno = hipnoCues.some((kw) => lower.includes(kw));

    // Slot-time cues in follow-up replies
    const hasHipnoSlotCue = /\b(12[:.]30|20[:.]30)\b/.test(lower);
    const hasTotokSlotCue = /\b(10[:.]00|16[:.]00|19[:.]00)\b/.test(lower);

    if ((hasHipno || hasHipnoSlotCue) && !(hasTotok || hasTotokSlotCue)) {
      return 'HIPNOTERAPI';
    }
    if ((hasTotok || hasTotokSlotCue) && !(hasHipno || hasHipnoSlotCue)) {
      return 'TOTOK_SARAF';
    }
    if ((hasHipno && hasTotok) || (hasHipnoSlotCue && hasTotokSlotCue)) {
      return 'AMBIGUOUS';
    }

    // Ambiguous stomach / general complaint without explicit mental/physical cue
    return 'AMBIGUOUS';
  };

  const currentRoute = classifySingleText(message);
  if (currentRoute !== 'AMBIGUOUS') {
    return currentRoute;
  }

  // Fallback to previous user context in the same session if current reply is a follow-up (e.g. name or date)
  for (let i = chatHistory.length - 1; i >= 0; i--) {
    const item = chatHistory[i];
    if (item.role === 'user') {
      const prevRoute = classifySingleText(item.content);
      if (prevRoute !== 'AMBIGUOUS') {
        return prevRoute;
      }
    }
  }

  return 'AMBIGUOUS';
}

/**
 * Detect emergency physical red flags (chest pain, acute stroke signs, heavy bleeding, loss of consciousness)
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

/**
 * Detect psychological crisis red flags (self-harm, suicide ideation, hallucinations, acute panic crisis)
 */
export function detectPsychologicalCrisis(text: string): boolean {
  if (!text) return false;
  const lower = text.toLowerCase();

  const crisisPhrases = [
    'bunuh diri',
    'menyakiti diri',
    'melukai diri',
    'mengakhiri hidup',
    'ingin mati',
    'pengen mati',
    'mau mati',
    'tidak ingin hidup',
    'gak mau hidup',
    'nggak mau hidup',
    'sayat tangan',
    'sayat nadi',
    'gantung diri',
    'overdosis',
    'halusinasi',
    'mendengar bisikan',
    'dikejar bayangan',
    'panik akut',
    'serangan panik parah',
    'self harm',
    'self-harm',
    'suicide',
  ];

  return crisisPhrases.some((phrase) => lower.includes(phrase));
}

/**
 * Detect deterministic Human Handover triggers:
 * a) Psychological crisis / Medical emergency
 * b) Deep/long trauma sharing or explicit request to speak with practitioner
 * c) Online booking / transfer payment for Rp 600k - Rp 1.5M packages
 */
export function detectHumanHandoverTrigger(
  text: string,
  routeHint?: ServiceRoute
): { triggered: boolean; reason?: HandoverReason } {
  if (!text) return { triggered: false };
  const lower = text.toLowerCase();

  if (detectPsychologicalCrisis(text)) {
    return { triggered: true, reason: 'CRISIS' };
  }

  if (detectMedicalEmergency(text)) {
    return { triggered: true, reason: 'MEDICAL_EMERGENCY' };
  }

  // Explicit request to speak directly with practitioner
  const directHumanPhrases = [
    'bicara langsung dengan praktisi',
    'bicara dengan praktisi',
    'bicara langsung sama praktisi',
    'ngomong langsung',
    'bicara sama pak ahmad',
    'chat langsung pak ahmad',
    'hubungi praktisi',
    'bicara dengan manusia',
    'admin manusia',
    'jangan bot',
    'tidak mau sama bot',
  ];
  if (directHumanPhrases.some((p) => lower.includes(p))) {
    return { triggered: true, reason: 'USER_REQUEST' };
  }

  // Long deep trauma sharing / complex clinical narrative
  const traumaKeywords = [
    'trauma',
    'pelecehan',
    'kekerasan',
    'kdrt',
    'depresi berat',
    'perceraian',
    'putus asa',
    'disiksa',
    'masa kecil',
  ];
  const hasTraumaKeyword = traumaKeywords.some((kw) => lower.includes(kw));
  if ((text.length >= 450 && hasTraumaKeyword) || text.length >= 750) {
    return { triggered: true, reason: 'COMPLEX_CLINICAL' };
  }

  // Online booking or payment/transfer for Rp 600rb - Rp 1,5jt packages
  const hasTransferOrPaymentIntent =
    lower.includes('transfer') ||
    lower.includes('rekening') ||
    lower.includes('no rek') ||
    lower.includes('norek') ||
    lower.includes('bayar di muka') ||
    lower.includes('bayar dimuka') ||
    lower.includes('dp ') ||
    lower.endsWith(' dp');

  const hasBookingIntent =
    lower.includes('booking') ||
    lower.includes('daftar') ||
    lower.includes('pesan jadwal') ||
    lower.includes('jadwalkan') ||
    lower.includes('ambil paket') ||
    lower.includes('mau sesi') ||
    hasTransferOrPaymentIntent;

  const mentionsOnlineLocation =
    lower.includes('video call') ||
    lower.includes('luar makassar') ||
    lower.includes('luar kota') ||
    /\bonline\b/.test(lower);

  const mentionsHighTicketPackage =
    lower.includes('600') ||
    lower.includes('1.500') ||
    lower.includes('1,5') ||
    lower.includes('1500') ||
    lower.includes('paket 3 sesi') ||
    lower.includes('sesi lengkap') ||
    lower.includes('21 hari');

  // If requesting online booking/transfer OR requesting transfer for 600k-1.5M package -> Handover
  if (mentionsOnlineLocation && hasBookingIntent && (routeHint === 'HIPNOTERAPI' || lower.includes('hipno') || lower.includes('konseling') || lower.includes('video call') || hasTransferOrPaymentIntent)) {
    return { triggered: true, reason: 'ONLINE_OR_HIGH_TICKET_PAYMENT' };
  }

  if (hasTransferOrPaymentIntent && (mentionsHighTicketPackage || routeHint === 'HIPNOTERAPI')) {
    return { triggered: true, reason: 'ONLINE_OR_HIGH_TICKET_PAYMENT' };
  }

  return { triggered: false };
}

export function buildHandoverReplyMessage(reason: HandoverReason): string {
  if (reason === 'CRISIS') {
    return `Kami sangat peduli dengan kondisi yang sedang Bapak/Ibu rasakan saat ini. Karena ini membutuhkan pendampingan segera dan aman, mohon segera hubungi orang terdekat/keluarga di sekitar Anda atau layanan darurat medis terdekat (IGD RS / 119).\n\nPesan ini juga langsung kami teruskan kepada praktisi kami (*Bapak Ahmad Jawahir Zain, CHt*) untuk perhatian khusus. Balasan otomatis AI kami hentikan sementara agar praktisi dapat menindaklanjuti secara langsung. 🌿`;
  }

  if (reason === 'MEDICAL_EMERGENCY') {
    return `⚠️ *PERINGATAN DARURAT MEDIS:*\nGejala yang Bapak/Ibu sampaikan berpotensi membutuhkan penanganan medis segera. Mohon segera menuju *IGD Rumah Sakit terdekat* atau hubungi layanan ambulans gawat darurat (118/119).\n\nRuang Pulih Makassar bukan unit gawat darurat medis. Pesan Anda turut kami teruskan ke praktisi kami (*Bapak Ahmad Jawahir Zain, CHt*).`;
  }

  if (reason === 'ONLINE_OR_HIGH_TICKET_PAYMENT') {
    return `Baik Bapak/Ibu, terima kasih atas kepercayaannya kepada *Ruang Pulih Makassar*. 🌿\n\nUntuk konfirmasi jadwal sesi *Online Video Call* atau panduan transfer paket *Konseling & Hipnoterapi Klinis*, pesan ini sedang saya teruskan langsung kepada praktisi kami (*Bapak Ahmad Jawahir Zain, CHt*) agar beliau dapat mengirimkan detail rekening resmi dan mengunci komitmen jadwal Anda secara personal.\n\nMohon tunggu sebentar ya, beliau akan segera membalas langsung di chat ini.`;
  }

  return `Baik Bapak/Ibu, terima kasih sudah berbagi dengan terbuka. 🌿\n\nAgar keluhan dan kebutuhan Anda dapat ditelaah lebih mendalam dan personal, pesan ini sedang saya teruskan langsung kepada praktisi kami (*Bapak Ahmad Jawahir Zain, CHt*).\n\nBalasan otomatis kami jeda sementara supaya Bapak/Ibu bisa berkomunikasi langsung dengan praktisi kami. Mohon ditunggu sebentar ya.`;
}

export function buildPractitionerLeadSummaryMessage(params: {
  patientName?: string | null;
  patientPhone: string;
  serviceRoute: ServiceRoute;
  reason: HandoverReason;
  complaintSummary: string;
}): string {
  const serviceLabel =
    params.serviceRoute === 'HIPNOTERAPI'
      ? 'Hipnoterapi Klinis & Konseling'
      : params.serviceRoute === 'TOTOK_SARAF'
      ? 'Totok Saraf & Terapi Holistik'
      : 'Dual-Layanan (Belum Spesifik)';

  const reasonLabels: Record<HandoverReason, string> = {
    CRISIS: '🚨 RED-FLAG KRISIS PSIKOLOGIS',
    MEDICAL_EMERGENCY: '🚨 DARURAT MEDIS',
    COMPLEX_CLINICAL: '💬 Curhat Mendalam / Klinis Kompleks',
    ONLINE_OR_HIGH_TICKET_PAYMENT: '💳 Booking Online / Transfer Paket 600rb–1,5jt',
    USER_REQUEST: '👤 Minta Bicara Langsung dengan Praktisi',
  };

  const singleLineSummary = params.complaintSummary.replace(/\s+/g, ' ').trim().slice(0, 180);

  return `🔔 *HANDOVER AI RESEPSIONIS*\n• *Pasien:* ${params.patientName || 'Pasien'} (${params.patientPhone})\n• *Layanan:* ${serviceLabel}\n• *Alasan:* ${reasonLabels[params.reason]}\n• *Ringkasan:* ${singleLineSummary}\n\nAI Bot di-pause otomatis untuk nomor ini. Balas langsung via WA (${params.patientPhone}) atau aktifkan kembali AI di /admin.`;
}

export interface AvailableSlotInfo {
  date_str: string; // YYYY-MM-DD
  date_formatted: string;
  slot_start: string; // ISO 8601
  slot_end: string; // ISO 8601
  time_label: string;
  session_name: string;
  service_category: ServiceCategory;
  is_available: boolean;
}

/**
 * Fetch real-time 7-day slot availability in Asia/Makassar (WITA) for BOTH Totok Saraf & Hipnoterapi
 * with interval-overlap anti-collision checking.
 */
export async function getUpcomingWITASlots(daysAhead: number = 7): Promise<{
  slots: AvailableSlotInfo[];
  totokSlots: AvailableSlotInfo[];
  hipnoSlots: AvailableSlotInfo[];
  summaryText: string;
  totokSummaryText: string;
  hipnoSummaryText: string;
}> {
  const admin = createAdminClient();
  const now = new Date();
  const nowMs = now.getTime();
  const nowWita = getWITAParts(now);

  const startIso = createWITAISOString(nowWita.year, nowWita.month, nowWita.day, 0, 0, 0);

  const endDateObj = new Date(now.getTime() + daysAhead * 24 * 60 * 60 * 1000);
  const endWita = getWITAParts(endDateObj);
  const endIso = createWITAISOString(endWita.year, endWita.month, endWita.day, 23, 59, 59);

  const bookedIntervals: Array<{ startMs: number; endMs: number; startIso: string }> = [];

  try {
    const { data: booked } = await admin
      .from('appointments')
      .select('slot_start, slot_end, status')
      .gte('slot_start', startIso)
      .lte('slot_start', endIso)
      .in('status', ['BOOKED', 'CONFIRMED']);

    if (booked) {
      for (const row of booked) {
        const startMs = new Date(row.slot_start).getTime();
        const endMs = row.slot_end
          ? new Date(row.slot_end).getTime()
          : startMs + inferSlotDurationMinutes(row.slot_start) * 60 * 1000;
        bookedIntervals.push({
          startMs,
          endMs,
          startIso: new Date(row.slot_start).toISOString(),
        });
      }
    }
  } catch (err) {
    console.warn('[Receptionist Engine] Failed to fetch booked slots:', err);
  }

  const isSlotBookedOrOverlapping = (slotStartIso: string, slotEndIso: string): boolean => {
    const sMs = new Date(slotStartIso).getTime();
    const eMs = new Date(slotEndIso).getTime();
    const isoNorm = new Date(slotStartIso).toISOString();
    return bookedIntervals.some(
      (b) => b.startIso === isoNorm || (b.startMs < eMs && b.endMs > sMs)
    );
  };

  const totokSlots: AvailableSlotInfo[] = [];
  const hipnoSlots: AvailableSlotInfo[] = [];
  const totokLines: string[] = [];
  const hipnoLines: string[] = [];

  for (let i = 0; i < daysAhead; i++) {
    const dayDate = new Date(now.getTime() + i * 24 * 60 * 60 * 1000);
    const dayWita = getWITAParts(dayDate);
    const dateStr = `${dayWita.year}-${String(dayWita.month).padStart(2, '0')}-${String(dayWita.day).padStart(2, '0')}`;

    const dayTotok = calculateDaySlots(dateStr);
    const dayHipno = calculateHipnoterapiDaySlots(dateStr);
    const dayFormatted = formatWITADate(new Date(dayTotok[0].slot_start));

    const totokStatuses: string[] = [];
    for (const slot of dayTotok) {
      const slotMs = new Date(slot.slot_start).getTime();
      const isPast = slotMs <= nowMs + 15 * 60 * 1000;
      const isBooked = isSlotBookedOrOverlapping(slot.slot_start, slot.slot_end);
      const isAvailable = !isPast && !isBooked;

      totokSlots.push({
        date_str: dateStr,
        date_formatted: dayFormatted,
        slot_start: slot.slot_start,
        slot_end: slot.slot_end,
        time_label: slot.time_label,
        session_name: slot.session_name,
        service_category: 'TOTOK_SARAF',
        is_available: isAvailable,
      });

      const timeOnly = slot.time_label.split(' - ')[0] + ' WITA';
      totokStatuses.push(`${timeOnly}: ${isAvailable ? '✅ Tersedia' : '❌ Penuh/Lewat'}`);
    }
    totokLines.push(`• ${dayFormatted}:\n  ${totokStatuses.join(' | ')}`);

    const hipnoStatuses: string[] = [];
    for (const slot of dayHipno) {
      const slotMs = new Date(slot.slot_start).getTime();
      const isPast = slotMs <= nowMs + 15 * 60 * 1000;
      const isBooked = isSlotBookedOrOverlapping(slot.slot_start, slot.slot_end);
      const isAvailable = !isPast && !isBooked;

      hipnoSlots.push({
        date_str: dateStr,
        date_formatted: dayFormatted,
        slot_start: slot.slot_start,
        slot_end: slot.slot_end,
        time_label: slot.time_label,
        session_name: slot.session_name,
        service_category: 'HIPNOTERAPI',
        is_available: isAvailable,
      });

      const formatHint = slot.time_label.startsWith('12:30') ? 'Klinik' : 'Klinik/Online';
      hipnoStatuses.push(`${slot.time_label} (${formatHint}): ${isAvailable ? '✅ Tersedia' : '❌ Penuh/Lewat'}`);
    }
    hipnoLines.push(`• ${dayFormatted}:\n  ${hipnoStatuses.join(' | ')}`);
  }

  const totokSummaryText = totokLines.join('\n');
  const hipnoSummaryText = hipnoLines.join('\n');
  const combinedSlots = [...totokSlots, ...hipnoSlots].sort(
    (a, b) => new Date(a.slot_start).getTime() - new Date(b.slot_start).getTime()
  );

  return {
    slots: combinedSlots,
    totokSlots,
    hipnoSlots,
    totokSummaryText,
    hipnoSummaryText,
    summaryText: `[SLOT TOTOK SARAF]\n${totokSummaryText}\n\n[SLOT HIPNOTERAPI KLINIS]\n${hipnoSummaryText}`,
  };
}

function resolveServicePackageKey(params: {
  serviceType?: string | null;
  packageType?: string | null;
  slotStart?: string;
}): ServicePackageKey {
  const candidates = [params.serviceType, params.packageType];
  for (const c of candidates) {
    if (c === 'HIPNOTERAPI_KONSULTASI') return 'HIPNOTERAPI_KONSULTASI';
    if (c === 'HIPNOTERAPI_LENGKAP') return 'HIPNOTERAPI_LENGKAP';
    if (c === 'HIPNOTERAPI_PAKET_3') return 'HIPNOTERAPI_PAKET_3';
    if (c === 'PACKAGE_3X_400K') return 'PACKAGE_3X_400K';
    if (c === 'SINGLE_150K') return 'SINGLE_150K';
  }
  if (params.slotStart && isHipnoterapiSlotTime(params.slotStart)) {
    return 'HIPNOTERAPI_LENGKAP';
  }
  return 'SINGLE_150K';
}

/**
 * Execute Atomic Booking in Supabase (Supports both Totok Saraf & Offline Hipnoterapi)
 */
export async function executeAutoBooking(params: {
  sessionPhone: string;
  fullName: string;
  complaintSummary: string;
  packageType?: string | null;
  serviceType?: string | null;
  sessionFormat?: SessionFormat;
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

  const serviceKey = resolveServicePackageKey({
    serviceType: params.serviceType,
    packageType: params.packageType,
    slotStart: params.slotStart,
  });
  const serviceDef = SERVICE_PACKAGE_CATALOG[serviceKey];
  const sessionFormat: SessionFormat = params.sessionFormat || 'OFFLINE';
  const durationMinutes = inferSlotDurationMinutes(slotStartDate, serviceKey);

  // Calculate slot_end accurately in WITA
  const slotEndDate = new Date(slotStartDate.getTime() + durationMinutes * 60 * 1000);
  const endParts = getWITAParts(slotEndDate);
  const slotEndIso = createWITAISOString(
    endParts.year,
    endParts.month,
    endParts.day,
    endParts.hour,
    endParts.minute,
    0
  );

  // Anti-collision time-overlap check against existing BOOKED/CONFIRMED slots
  try {
    const startParts = getWITAParts(slotStartDate);
    const dayStartIso = createWITAISOString(startParts.year, startParts.month, startParts.day, 0, 0, 0);
    const dayEndIso = createWITAISOString(startParts.year, startParts.month, startParts.day, 23, 59, 59);
    const { data: dayAppts } = await admin
      .from('appointments')
      .select('slot_start, slot_end')
      .gte('slot_start', dayStartIso)
      .lte('slot_start', dayEndIso)
      .in('status', ['BOOKED', 'CONFIRMED']);

    const reqStartMs = slotStartDate.getTime();
    const reqEndMs = slotEndDate.getTime();
    const hasOverlap = (dayAppts || []).some((row) => {
      const sMs = new Date(row.slot_start).getTime();
      const eMs = row.slot_end
        ? new Date(row.slot_end).getTime()
        : sMs + inferSlotDurationMinutes(row.slot_start) * 60 * 1000;
      return sMs < reqEndMs && eMs > reqStartMs;
    });

    if (hasOverlap) {
      return {
        success: false,
        error: 'Maaf, slot jadwal ini baru saja terisi atau berbenturan dengan sesi lain. Silakan pilih jam kosong lainnya.',
      };
    }
  } catch (overlapErr) {
    console.warn('[Receptionist] Overlap pre-check warning:', overlapErr);
  }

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
        address: sessionFormat === 'ONLINE' ? 'Luar Makassar (Online)' : 'Makassar',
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
      complaint_category: `${serviceDef.category}: ${params.complaintSummary}`,
      triage_summary: `Pendaftaran mandiri via AI Resepsionis WA (${serviceDef.key}): ${params.complaintSummary}`,
      disclaimer_accepted: true,
      utm_source: 'wa_receptionist_bot',
      utm_content: params.sourceAttribution || 'wa_ctwa_or_direct',
    })
    .select('id')
    .single();

  const leadId = leadData?.id || null;
  const taggedNotes = encodeServiceNotes(
    `[Booking WA Bot] ${params.complaintSummary}`,
    serviceKey,
    sessionFormat
  );

  // 3. Insert Appointment with DB-safe package_type & unique index anti-double-booking
  const { data: appt, error: apptError } = await admin
    .from('appointments')
    .insert({
      patient_id: patientId,
      lead_id: leadId,
      slot_start: params.slotStart,
      slot_end: slotEndIso,
      package_type: toDbPackageType(serviceKey),
      status: 'BOOKED',
      amount_paid_idr: 0,
      notes: taggedNotes,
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

  // 3b. Dual-Clinic V3 Auto-Routing & Isolated Domain Patient Sync (fail-safe)
  await syncAppointmentToDualClinic(admin, {
    appointmentId,
    legacyPatientId: patientId,
    fullName: params.fullName,
    waNumber: normalizedPhone,
    serviceKey,
    packageType: toDbPackageType(serviceKey),
    notes: taggedNotes,
    slotStart: params.slotStart,
  });
  const formattedDateTime = formatWITADateTime(slotStartDate);

  // 4. Enqueue reminders to wa_queue using dual-service reminder builder
  const queueInserts = buildPreVisitReminderInserts({
    appointmentId,
    patientId,
    fullName: params.fullName,
    slotStart: params.slotStart,
    serviceCategory: serviceDef.category,
    sessionFormat,
    packageType: toDbPackageType(serviceKey),
    notes: taggedNotes,
    nowMs,
    hasBookingTicket: true,
  });

  if (queueInserts.length > 0) {
    await admin.from('wa_queue').insert(queueInserts);
  }

  // 5. Generate dual-service confirmation ticket message (100% Fonnte Free safe: ZERO https:// URLs, ZERO /intake/, ZERO PIN)
  let confirmationMessage = '';

  if (serviceDef.category === 'HIPNOTERAPI') {
    const hipnoLabelMap: Record<string, string> = {
      HIPNOTERAPI_KONSULTASI: 'Konsultasi & Asesmen Mendalam (Rp 300.000 / 90 Menit)',
      HIPNOTERAPI_LENGKAP: 'Konsultasi + Konseling + Hipnoterapi Klinis (Rp 600.000 / 2 Jam)',
      HIPNOTERAPI_PAKET_3: 'Paket 3 Sesi Lengkap + Pendampingan 21 Hari (Rp 1.500.000)',
    };
    const packageLabel = hipnoLabelMap[serviceKey] || serviceDef.label;

    confirmationMessage = `Alhamdulillah, terima kasih Bapak/Ibu *${params.fullName}*. Reservasi jadwal *Konseling & Hipnoterapi Klinis* Anda di *Ruang Pulih Makassar* telah tercatat!

*TIKET JADWAL SESI:*
- *Nama Klien:* ${params.fullName}
- *Jadwal Sesi:* ${formattedDateTime}
- *Pilihan Layanan:* ${packageLabel}
- *Format:* ${sessionFormat === 'ONLINE' ? 'Online via Video Call' : 'Offline di Klinik'}
- *Lokasi Klinik:* Jl. Batua Raya 10B No. 9, Makassar (Cari "Ruang Pulih Makassar" di Google Maps)

*Catatan Penting Sebelum Sesi:*
- Hipnoterapi Klinis dilakukan dalam kondisi *100% sadar penuh, nyaman, dan terkendali* (bukan tidur/tidak sadar).
- Hindari konsumsi kafein berlebih 2 jam sebelum sesi agar tubuh lebih rileks.
- ${sessionFormat === 'ONLINE' ? 'Siapkan ruangan tenang, privat, dan koneksi internet stabil.' : 'Mohon hadir 10 menit lebih awal.'}
- Tidak perlu mengisi formulir dari HP; asesmen awal dilakukan langsung bersama praktisi kami (Bapak Ahmad Jawahir Zain, CHt) saat sesi dimulai.

Jika ada perubahan jadwal, silakan balas pesan ini. Sampai bertemu dan semoga hati serta tubuh semakin tenang & pulih!`;
  } else {
    const packageLabel =
      serviceKey === 'SINGLE_150K'
        ? '1 Sesi Totok Saraf Awal (Rp 150.000 / 60 Menit)'
        : 'Paket Pemulihan 3 Sesi Totok Saraf (Rp 400.000 - Hemat Rp 50.000)';

    confirmationMessage = `Alhamdulillah, terima kasih Bapak/Ibu *${params.fullName}*. Reservasi jadwal terapi Anda di *Ruang Pulih Makassar* telah berhasil terdaftar!

*TIKET JADWAL KEDATANGAN:*
- *Nama Pasien:* ${params.fullName}
- *Jadwal Terapi:* ${formattedDateTime}
- *Pilihan Paket:* ${packageLabel}
- *Alamat Klinik:* Jl. Batua Raya 10B No. 9, Makassar (Cari "Ruang Pulih Makassar" di Google Maps)

*Panduan Sebelum Datang:*
- Kenakan pakaian santai / longgar (kaos & celana training).
- Hindari makan berat 1 jam sebelum terapi.
- Mohon hadir 10 menit lebih awal.
- Tidak perlu mengisi formulir dari HP; pemeriksaan & pendataan keluhan dilakukan langsung saat Anda tiba di klinik.

Sampai bertemu di klinik. Jika ingin mengubah jadwal, silakan balas pesan ini. Semoga lekas pulih!`;
  }

  return {
    success: true,
    appointmentId,
    confirmationMessage,
  };
}

/**
 * Main Dual-Service AI Receptionist Processor
 */
export async function processReceptionistChat(params: {
  phone: string;
  senderName?: string;
  incomingMessage: string;
  sourceAttribution?: string;
  chatHistory: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>;
}): Promise<{
  replyText: string;
  action:
    | 'CONTINUE_CONVERSATION'
    | 'CREATE_BOOKING'
    | 'CONFIRM_ATTENDANCE'
    | 'RESCHEDULE_BOOKING'
    | 'CANCEL_BOOKING'
    | 'REQUEST_HUMAN';
  serviceRoute: ServiceRoute;
  handoverReason?: HandoverReason;
  leadSummary?: string;
  bookingResult?: { success: boolean; error?: string; appointmentId?: string };
}> {
  const detectedRoute = detectServiceRoute(params.incomingMessage, params.chatHistory);

  // 1. Deterministic Handover Pre-Gate (Crisis, Emergency, Deep Trauma, Online/High-Ticket Payment)
  const handoverCheck = detectHumanHandoverTrigger(params.incomingMessage, detectedRoute);
  if (handoverCheck.triggered && handoverCheck.reason) {
    return {
      replyText: buildHandoverReplyMessage(handoverCheck.reason),
      action: 'REQUEST_HUMAN',
      serviceRoute: detectedRoute,
      handoverReason: handoverCheck.reason,
      leadSummary: params.incomingMessage.slice(0, 180),
    };
  }

  // 2. Fetch real-time available slots + sender's active upcoming appointment (for self-confirm / reschedule / cancel)
  const slotData = await getUpcomingWITASlots(7);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let activeUpcomingAppt: any = null;
  try {
    const admin = createAdminClient();
    const phoneCandidates = buildExactPhoneCandidates(params.phone);
    const { data: matchedPatient } = await admin
      .from('patients')
      .select('id, full_name, whatsapp')
      .in('whatsapp', phoneCandidates)
      .limit(1)
      .maybeSingle();

    if (matchedPatient?.id) {
      const twoHoursAgoIso = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
      const { data: appts } = await admin
        .from('appointments')
        .select('id, patient_id, slot_start, slot_end, package_type, status, notes')
        .eq('patient_id', matchedPatient.id)
        .in('status', ['BOOKED', 'CONFIRMED'])
        .gte('slot_start', twoHoursAgoIso)
        .order('slot_start', { ascending: true })
        .limit(3);

      activeUpcomingAppt =
        (appts || []).find((a: { status?: string | null; notes?: string | null }) => !isAppointmentNonVisited(a)) ||
        null;
      if (activeUpcomingAppt) {
        activeUpcomingAppt.patient_full_name = matchedPatient.full_name;
      }
    }
  } catch (apptLookupErr) {
    console.warn('[Receptionist Engine] Active appointment lookup warning:', apptLookupErr);
  }

  const activeApptContextText = activeUpcomingAppt
    ? `\nJADWAL AKTIF PASIEN INI SAAT INI:\n- ID: ${activeUpcomingAppt.id}\n- Nama: ${activeUpcomingAppt.patient_full_name || params.senderName || 'Pasien'}\n- Jadwal Terdaftar: ${formatWITADateTime(new Date(activeUpcomingAppt.slot_start))}\n- Layanan: ${parseAppointmentServiceMeta({ package_type: activeUpcomingAppt.package_type, notes: activeUpcomingAppt.notes, slot_start: activeUpcomingAppt.slot_start }).label}\n- Status: ${activeUpcomingAppt.status}\n`
    : '\nJADWAL AKTIF PASIEN INI SAAT INI: Tidak ada jadwal aktif mendatang.\n';

  const systemInstruction = `Anda adalah AI Resepsionis & Asisten Administrasi resmi dari "Ruang Pulih Makassar", yang melayani 2 jalur layanan dalam 1 nomor resmi klinik:
1. JALUR 1: Totok Saraf & Terapi Holistik
2. JALUR 2: Hipnoterapi Klinis & Konseling (dipandu Bapak Ahmad Jawahir Zain, CHt)

Anda melayani klien melalui WhatsApp secara santun, hangat, empatik, tenang, dan mudah dipahami.

KEPATUHAN & PANTANGAN MUTLAK (STRICT COMPLIANCE):
1. DILARANG KERAS menggunakan kata "dokter", "kedokteran", atau istilah medis formal dokter. Gunakan sebutan "praktisi kami" atau "terapis kami".
2. DILARANG menjanjikan kesembuhan 100% atau hasil instan. Sampaikan bahwa pemulihan adalah proses bertahap melalui rilis ketegangan saraf, pikiran, dan kebiasaan tubuh.
3. Batasi panjang setiap balasan maksimal 2-4 paragraf pendek agar nyaman dibaca di layar HP WhatsApp.
4. Alamat resmi klinik: Jl. Batua Raya 10B No. 9, Makassar (daerah Batua / Panakkukang).

JALUR LAYANAN DETECTED SAAT INI: ${detectedRoute}

====================================================
JALUR 1: TOTOK SARAF & TERAPI HOLISTIK
====================================================
- Pemicu: Prefix [TOTOK-SARAF], [TOTOK-TENSI], atau keluhan fisik (kebas, kesemutan, saraf kejepit, pinggang, pegal, tensi, gula darah, totok saraf).
- Tarif Resmi:
  * 1 Sesi: Rp 150.000 (durasi 60 menit sesi privat) -> kode: SINGLE_150K
  * Paket Pemulihan 3 Sesi: Rp 400.000 -> kode: PACKAGE_3X_400K
- Format: Offline di Jl. Batua Raya 10B No. 9, Makassar.
- Slot Jadwal WITA Totok Saraf (3 slot/hari):
${slotData.totokSummaryText}

====================================================
JALUR 2: HIPNOTERAPI KLINIS & KONSELING
====================================================
- Pemicu: Prefix [HIPNO-LAMBUNG], [HIPNO-TIDUR], [HIPNO], atau keluhan psikologis/psikosomatis (asam lambung/GERD karena cemas, dada berdebar saat stres, overthinking, anxiety, sulit tidur/insomnia, emosi, trauma, konseling, hipnoterapi).
- Katalog & Tarif Resmi (Tampilkan ke-3 opsi berikut secara transparan & elegan ketika klien menanyakan biaya atau alur terapi):
  1. Konsultasi & Asesmen Mendalam: Rp 300.000 (durasi 90 menit) -> kode: HIPNOTERAPI_KONSULTASI
  2. Konsultasi + Konseling + Hipnoterapi Klinis (Sesi Lengkap): Rp 600.000 (durasi 2 jam) -> kode: HIPNOTERAPI_LENGKAP
  3. Paket 3 Sesi Lengkap + Pendampingan 21 Hari: Rp 1.500.000 -> kode: HIPNOTERAPI_PAKET_3
- Format:
  * Offline di Jl. Batua Raya 10B No. 9, Makassar (utama).
  * Online via Video Call khusus klien di luar Kota Makassar (WAJIB info bahwa sesi Online dikonfirmasi setelah transfer di muka, dan untuk booking Online/transfer paket Rp 600rb-1,5jt akan diteruskan ke praktisi).
- Aturan Komunikasi Wajib Hipnoterapi:
  * Selalu edukasi singkat dengan tenang bahwa Hipnoterapi Klinis dilakukan dalam kondisi 100% sadar penuh, nyaman, dan terkendali (bukan hipnotis tidur/hiburan TV).
  * 0 kata "dokter" / "kedokteran", 0 klaim sembuh 100% / instan.
- Slot Jadwal WITA Hipnoterapi (2 slot/hari, anti-tabrakan dengan Totok Saraf):
${slotData.hipnoSummaryText}

====================================================
JALUR AMBIGU (KELUHAN CAMPURAN / TANPA PREFIX)
====================================================
- Jika klien baru menyapa ("Halo/Assalamu'alaikum") atau keluhannya belum jelas fisik vs pikiran (misal hanya bilang "lambung sering kambuh"), ajukan 1 pertanyaan singkat yang ramah untuk memastikan apakah ingin fokus ke:
  1. Totok Saraf (penanganan fisik, Rp 150rb), atau
  2. Konseling & Hipnoterapi Klinis (akar pikiran/cemas, mulai Rp 300rb).
- JANGAN langsung memaksa booking sebelum jalur layanannya jelas.

====================================================
ATURAN KEPUTUSAN ACTION & HANDOVER
====================================================
1. CREATE_BOOKING (HANYA untuk sesi OFFLINE di Klinik):
   - Jika jalur layanan sudah jelas (TOTOK_SARAF atau HIPNOTERAPI Offline), dan ke-4 data sudah lengkap:
     (a) Nama lengkap, (b) Keluhan singkat, (c) Pilihan paket, (d) Tanggal & Jam slot WITA yang berstatus Tersedia (10:00/16:00/19:00 untuk Totok Saraf; 12:30/20:30 untuk Hipnoterapi).
   - Set action: "CREATE_BOOKING", isi booking_data lengkap (service_type, session_format: "OFFLINE", package_type, slot_start format ISO +08:00).
2. REQUEST_HUMAN (HANDOVER WAJIB):
   - Klien mengalami krisis psikologis (menyakiti diri, halusinasi, panik akut) -> handover_reason: "CRISIS".
   - Klien bercerita trauma sangat panjang / pertanyaan klinis kompleks / minta bicara langsung dengan praktisi -> handover_reason: "COMPLEX_CLINICAL" atau "USER_REQUEST".
   - Klien ingin booking sesi ONLINE (luar Makassar) atau meminta rekening/transfer untuk paket Rp 600rb - Rp 1,5jt -> handover_reason: "ONLINE_OR_HIGH_TICKET_PAYMENT".
   - Set action: "REQUEST_HUMAN", sampaikan dengan sopan bahwa pesan diteruskan langsung ke praktisi (Bapak Ahmad Jawahir Zain, CHt).
3. CONFIRM_ATTENDANCE / RESCHEDULE_BOOKING / CANCEL_BOOKING (HANYA jika JADWAL AKTIF PASIEN INI ada):
   - Jika pasien membalas konfirmasi akan datang ("siap hadir", "insyaAllah datang", "iya jadi besok") -> set action: "CONFIRM_ATTENDANCE".
   - Jika pasien meminta ubah/geser/pindah jadwal ke salah satu slot yang Tersedia -> set action: "RESCHEDULE_BOOKING" dan isi reschedule_slot_start (ISO 8601 +08:00). Jika jam yang diminta penuh/tidak tersedia, gunakan action: "CONTINUE_CONVERSATION" dan tawarkan slot tersedia terdekat.
   - Jika pasien menyatakan batal/cancel -> set action: "CANCEL_BOOKING" dan balas dengan sopan tanpa menyertakan tautan http/https.
4. CONTINUE_CONVERSATION:
   - Jika info belum lengkap, masih perlu edukasi/klarifikasi jalur ambigu, atau slot yang dipilih tidak tersedia.
5. DILARANG menyertakan URL/tautan https:// atau http:// di dalam reply_text.
${activeApptContextText}`;

  const historyParts = params.chatHistory
    .map((m) => `${m.role === 'user' ? 'Pasien' : 'Admin'}: ${m.content}`)
    .join('\n');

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
    const effectiveRoute: ServiceRoute =
      parsed.service_route && parsed.service_route !== 'AMBIGUOUS'
        ? parsed.service_route
        : detectedRoute;

    // Enforce Online-booking safety guardrail: never lock CONFIRMED/BOOKED without transfer verification
    if (
      parsed.action === 'CREATE_BOOKING' &&
      parsed.booking_data?.session_format === 'ONLINE'
    ) {
      return {
        replyText: buildHandoverReplyMessage('ONLINE_OR_HIGH_TICKET_PAYMENT'),
        action: 'REQUEST_HUMAN',
        serviceRoute: 'HIPNOTERAPI',
        handoverReason: 'ONLINE_OR_HIGH_TICKET_PAYMENT',
        leadSummary: `Booking Online (${parsed.booking_data.full_name || params.senderName || 'Klien'}) - ${parsed.booking_data.complaint_summary || params.incomingMessage.slice(0, 120)}`,
      };
    }

    if (parsed.action === 'REQUEST_HUMAN') {
      const reason = parsed.handover_reason || 'USER_REQUEST';
      return {
        replyText: parsed.reply_text || buildHandoverReplyMessage(reason),
        action: 'REQUEST_HUMAN',
        serviceRoute: effectiveRoute,
        handoverReason: reason,
        leadSummary: parsed.booking_data?.complaint_summary || params.incomingMessage.slice(0, 180),
      };
    }

    // Handle Self-Service Attendance Confirmation / Reschedule / Cancel for Active Appointment
    if (activeUpcomingAppt) {
      const admin = createAdminClient();
      const apptMeta = parseAppointmentServiceMeta({
        package_type: activeUpcomingAppt.package_type,
        notes: activeUpcomingAppt.notes,
        slot_start: activeUpcomingAppt.slot_start,
      });

      if (parsed.action === 'CONFIRM_ATTENDANCE') {
        await admin
          .from('appointments')
          .update({ status: 'CONFIRMED' })
          .eq('id', activeUpcomingAppt.id);

        const cleanReply = (parsed.reply_text ||
          `Baik Bapak/Ibu *${activeUpcomingAppt.patient_full_name || params.senderName || ''}*, kehadiran Anda pada *${formatWITADateTime(new Date(activeUpcomingAppt.slot_start))}* sudah kami konfirmasi di jadwal praktisi. Sampai bertemu di Ruang Pulih Makassar!`).replace(/https?:\/\/\S+/gi, '').trim();

        return {
          replyText: cleanReply,
          action: 'CONFIRM_ATTENDANCE',
          serviceRoute: apptMeta.category === 'HIPNOTERAPI' ? 'HIPNOTERAPI' : 'TOTOK_SARAF',
          bookingResult: { success: true, appointmentId: activeUpcomingAppt.id },
        };
      }

      if (parsed.action === 'CANCEL_BOOKING') {
        const { error: cancelErr } = await admin
          .from('appointments')
          .update({ status: 'CANCELLED' })
          .eq('id', activeUpcomingAppt.id);

        if (
          cancelErr &&
          (cancelErr.code === '23514' || cancelErr.message?.includes('appointments_status_check'))
        ) {
          const prevNote = String(activeUpcomingAppt.notes || '').replace(/\[DIBATALKAN\]\s*/gi, '').trim();
          await admin
            .from('appointments')
            .update({
              status: 'RESCHEDULED',
              notes: prevNote ? `[DIBATALKAN] ${prevNote}` : '[DIBATALKAN]',
            })
            .eq('id', activeUpcomingAppt.id);
        }

        await admin
          .from('wa_queue')
          .update({ status: 'CANCELLED', last_error: 'Dibatalkan pasien via WA Bot.' })
          .eq('appointment_id', activeUpcomingAppt.id)
          .eq('status', 'PENDING');

        const cleanReply = (parsed.reply_text ||
          `Baik Bapak/Ibu *${activeUpcomingAppt.patient_full_name || params.senderName || ''}*, jadwal Anda pada *${formatWITADateTime(new Date(activeUpcomingAppt.slot_start))}* sudah kami batalkan dan slotnya dibuka kembali. Kapan pun Anda siap menjadwalkan ulang, silakan chat kembali ya. Semoga sehat selalu!`).replace(/https?:\/\/\S+/gi, '').trim();

        return {
          replyText: cleanReply,
          action: 'CANCEL_BOOKING',
          serviceRoute: apptMeta.category === 'HIPNOTERAPI' ? 'HIPNOTERAPI' : 'TOTOK_SARAF',
          bookingResult: { success: true, appointmentId: activeUpcomingAppt.id },
        };
      }

      if (parsed.action === 'RESCHEDULE_BOOKING' && parsed.reschedule_slot_start) {
        const newStart = new Date(parsed.reschedule_slot_start);
        if (!isNaN(newStart.getTime())) {
          const dur = inferSlotDurationMinutes(newStart, apptMeta.serviceKey);
          const newEnd = new Date(newStart.getTime() + dur * 60 * 1000);
          const endP = getWITAParts(newEnd);
          const newEndIso = createWITAISOString(endP.year, endP.month, endP.day, endP.hour, endP.minute, 0);

          const collision = await hasActiveSlotCollision(
            admin,
            parsed.reschedule_slot_start,
            newEndIso,
            { excludeAppointmentId: activeUpcomingAppt.id }
          );

          if (!collision) {
            const { error: reschErr } = await admin
              .from('appointments')
              .update({
                slot_start: parsed.reschedule_slot_start,
                slot_end: newEndIso,
                status: 'CONFIRMED',
              })
              .eq('id', activeUpcomingAppt.id);

            if (!reschErr) {
              await admin
                .from('wa_queue')
                .update({ status: 'CANCELLED', last_error: 'Reschedule oleh pasien via WA Bot.' })
                .eq('appointment_id', activeUpcomingAppt.id)
                .eq('status', 'PENDING');

              const reminders = buildPreVisitReminderInserts({
                appointmentId: activeUpcomingAppt.id,
                patientId: activeUpcomingAppt.patient_id,
                fullName: activeUpcomingAppt.patient_full_name || params.senderName || 'Bapak/Ibu',
                slotStart: parsed.reschedule_slot_start,
                serviceCategory: apptMeta.category,
                sessionFormat: apptMeta.format,
                packageType: activeUpcomingAppt.package_type,
                notes: activeUpcomingAppt.notes,
                nowMs: Date.now(),
                hasBookingTicket: true,
              });
              if (reminders.length > 0) {
                await admin.from('wa_queue').insert(reminders);
              }

              const formattedNew = formatWITADateTime(newStart);
              return {
                replyText: `Baik Bapak/Ibu *${activeUpcomingAppt.patient_full_name || params.senderName || ''}*, jadwal *${apptMeta.shortLabel}* Anda sudah berhasil dipindahkan ke:\n\n*Jadwal Baru:* ${formattedNew}\n*Lokasi:* ${apptMeta.format === 'ONLINE' ? 'Online via Video Call' : 'Jl. Batua Raya 10B No. 9, Makassar'}\n\nSampai jumpa di jadwal yang baru ya!`,
                action: 'RESCHEDULE_BOOKING',
                serviceRoute: apptMeta.category === 'HIPNOTERAPI' ? 'HIPNOTERAPI' : 'TOTOK_SARAF',
                bookingResult: { success: true, appointmentId: activeUpcomingAppt.id },
              };
            }
          }
        }

        const relevantSummary =
          apptMeta.category === 'HIPNOTERAPI'
            ? slotData.hipnoSummaryText
            : slotData.totokSummaryText;
        return {
          replyText: `Mohon maaf Bapak/Ibu, slot baru yang diminta tidak tersedia atau sudah terisi pasien lain. Berikut pilihan jadwal yang masih kosong:\n\n${relevantSummary}\n\nSilakan sebutkan tanggal & jam pengganti yang Anda pilih.`,
          action: 'CONTINUE_CONVERSATION',
          serviceRoute: apptMeta.category === 'HIPNOTERAPI' ? 'HIPNOTERAPI' : 'TOTOK_SARAF',
        };
      }
    }

    // Handle Offline Booking action
    if (
      parsed.action === 'CREATE_BOOKING' &&
      parsed.booking_data?.slot_start &&
      parsed.booking_data.full_name
    ) {
      const bookingOutcome = await executeAutoBooking({
        sessionPhone: params.phone,
        fullName: parsed.booking_data.full_name,
        complaintSummary:
          parsed.booking_data.complaint_summary || 'Keluhan umum saraf / ketegangan tubuh & pikiran',
        serviceType: parsed.booking_data.service_type,
        packageType: parsed.booking_data.package_type || 'SINGLE_150K',
        sessionFormat: parsed.booking_data.session_format || 'OFFLINE',
        slotStart: parsed.booking_data.slot_start,
        sourceAttribution: params.sourceAttribution,
      });

      if (bookingOutcome.success && bookingOutcome.confirmationMessage) {
        return {
          replyText: bookingOutcome.confirmationMessage,
          action: 'CREATE_BOOKING',
          serviceRoute: effectiveRoute,
          bookingResult: {
            success: true,
            appointmentId: bookingOutcome.appointmentId,
          },
        };
      } else {
        const relevantSummary =
          effectiveRoute === 'HIPNOTERAPI'
            ? slotData.hipnoSummaryText
            : slotData.totokSummaryText;
        return {
          replyText: `Mohon maaf Bapak/Ibu ${parsed.booking_data.full_name}, slot jam yang dipilih baru saja terisi atau tidak tersedia. Berikut jadwal terdekat kami yang masih tersedia:\n\n${relevantSummary}\n\nKira-kira Bapak/Ibu berkenan di tanggal dan jam berapa di antara pilihan tersebut?`,
          action: 'CONTINUE_CONVERSATION',
          serviceRoute: effectiveRoute,
          bookingResult: {
            success: false,
            error: bookingOutcome.error,
          },
        };
      }
    }

    return {
      replyText: (parsed.reply_text || '').replace(/https?:\/\/\S+/gi, '').trim(),
      action: parsed.action,
      serviceRoute: effectiveRoute,
    };
  } catch (err) {
    console.error('[Receptionist Engine] Gemini call failed, using graceful fallback:', err);

    if (detectedRoute === 'HIPNOTERAPI') {
      return {
        replyText: `Halo! Terima kasih telah menghubungi *Ruang Pulih Makassar* 🌿\n\nKami melayani *Konseling & Hipnoterapi Klinis* untuk membantu mengatasi asam lambung psikosomatis, kecemasan, overthinking, hingga sulit tidur (dilakukan dalam kondisi *100% sadar penuh, nyaman, dan terkendali*).\n\n🏷️ *Pilihan Layanan:*\n1. Konsultasi & Asesmen (90 mnt): Rp 300.000\n2. Konseling + Hipnoterapi Lengkap (2 jam): Rp 600.000\n3. Paket 3 Sesi + Pendampingan 21 Hari: Rp 1.500.000\n\n⏰ *Jadwal WITA:* 12.30 WITA (Klinik) & 20.30 WITA (Klinik / Online Video Call)\n📍 *Alamat:* Jl. Batua Raya 10B No. 9, Makassar\n\nBoleh dibantu nama lengkap Bapak/Ibu serta apakah lebih nyaman sesi Offline di Makassar atau Online Video Call?`,
        action: 'CONTINUE_CONVERSATION',
        serviceRoute: 'HIPNOTERAPI',
      };
    }

    if (detectedRoute === 'AMBIGUOUS') {
      return {
        replyText: `Assalamu'alaikum / Halo Bapak/Ibu! Selamat datang di *Ruang Pulih Makassar* 🌿\n\nDi klinik kami (Jl. Batua Raya 10B No. 9, Makassar) tersedia 2 layanan utama:\n1. *Totok Saraf & Terapi Holistik* (fokus keluhan fisik: saraf kejepit, pinggang, kebas, tensi — Rp 150.000/sesi)\n2. *Konseling & Hipnoterapi Klinis* (fokus akar pikiran/cemas, psikosomatis lambung, insomnia — mulai Rp 300.000)\n\nUntuk keluhan yang Bapak/Ibu rasakan saat ini, apakah ingin fokus ke *Totok Saraf (fisik)* atau *Konseling & Hipnoterapi Klinis (pikiran/cemas)*?`,
        action: 'CONTINUE_CONVERSATION',
        serviceRoute: 'AMBIGUOUS',
      };
    }

    const fallbackText = `Halo! Terima kasih telah menghubungi *Ruang Pulih Makassar* 🌿\n\nKami melayani terapi Totok Saraf terarah untuk meredakan nyeri pinggang, leher kaku, saraf kejepit, kebas kesemutan, hingga pemulihan stamina.\n\n📍 *Alamat:* Jl. Batua Raya 10B No. 9, Makassar\n🏷️ *Tarif:* Rp 150.000 / Sesi privat 60 menit (Paket 3 Sesi Rp 400.000)\n⏰ *Sesi WITA:* 10.00, 16.00, dan 19.00 WITA\n\nBoleh kami bantu dengan nama lengkap Bapak/Ibu dan keluhan yang dirasakan saat ini?`;

    return {
      replyText: fallbackText,
      action: 'CONTINUE_CONVERSATION',
      serviceRoute: 'TOTOK_SARAF',
    };
  }
}
