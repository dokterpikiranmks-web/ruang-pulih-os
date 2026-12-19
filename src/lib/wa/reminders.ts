/**
 * Ruang Pulih OS — Shared WhatsApp Pre-Visit Reminder Enqueue & Safe Backfill Helpers
 * Ensures 100% consistent H_MINUS_1 & H_MINUS_2H creation across all booking channels:
 * - Website booking (/api/appointments/book)
 * - Admin manual booking (/api/admin/appointments/manual-book)
 * - Admin edit/reschedule (/api/admin/appointments/[id])
 * - Patient reschedule (/api/appointments/reschedule)
 * - 24/7 WA Bot auto-booking (receptionist-engine.ts)
 *
 * Supports dual-service templates (Totok Saraf vs Hipnoterapi Klinis Offline/Online)
 * with clean text compatible with Fonnte Free package (no URLs or control characters).
 */

import {
  calculateWAFollowUpTriggers,
  formatWITADateTime,
  formatWITATime,
  getWITAParts,
} from '@/lib/utils/timezone';
import {
  inferSlotDurationMinutes,
  parseAppointmentServiceMeta,
  SERVICE_PACKAGE_CATALOG,
  type ServiceCategory,
  type ServicePackageKey,
  type SessionFormat,
} from '@/lib/utils/service-meta';
import { buildManualWaUrl } from '@/lib/wa/fonnte';
import { parseSessionPackageTag } from '@/lib/appointments/repeat-booking';
import type { WATriggerType } from '@/types/database';

export const POST_REVIEW_DELAY_HOURS = 3;
export const POST_REVIEW_DELAY_MS = POST_REVIEW_DELAY_HOURS * 60 * 60 * 1000;

export interface WAQueueInsertRow {
  appointment_id: string;
  patient_id: string;
  trigger_type: WATriggerType;
  scheduled_for: string;
  message_body: string;
  status: 'PENDING';
  retry_count: number;
}

export interface BuildPreVisitRemindersInput {
  appointmentId: string;
  patientId: string;
  fullName: string;
  slotStart: string;
  nowMs?: number;
  gmapsUrl?: string;
  serviceCategory?: ServiceCategory;
  sessionFormat?: SessionFormat;
  packageType?: string | null;
  notes?: string | null;
  /**
   * Whether an immediate BOOKING confirmation message is already being sent right now.
   * When false (e.g. silent admin booking), evening H-1 bookings can still queue an H-1 reminder immediately if within window.
   */
  hasBookingTicket?: boolean;
}

function resolveServiceContext(input: {
  serviceCategory?: ServiceCategory;
  sessionFormat?: SessionFormat;
  packageType?: string | null;
  notes?: string | null;
  slotStart?: string;
}): { category: ServiceCategory; format: SessionFormat } {
  if (input.serviceCategory) {
    return {
      category: input.serviceCategory,
      format: input.sessionFormat || 'OFFLINE',
    };
  }
  const meta = parseAppointmentServiceMeta({
    package_type: input.packageType,
    notes: input.notes,
    slot_start: input.slotStart,
  });
  return {
    category: meta.category,
    format: input.sessionFormat || meta.format,
  };
}

export interface BookingTicketMessages {
  gatewayMessage: string; // 100% Fonnte Free-package safe (no https:// URLs)
  manualMessage: string;  // Full ticket ready for 1-click wa.me fallback / copy
  ticketUrl: string;
}

/**
 * Builds digital booking confirmation ticket messages for both Totok Saraf & Hipnoterapi.
 * - `gatewayMessage` strips raw `https://` hyperlinks so Fonnte Free package never drops or
 *   rejects the booking confirmation as URL spam.
 * - `manualMessage` includes full clickable links for 1-click practitioner WhatsApp fallback.
 */
export function buildBookingTicketMessage(params: {
  fullName: string;
  slotStart: string;
  magicToken: string;
  pinLast4: string;
  serviceKey?: ServicePackageKey;
  packageType?: string | null;
  notes?: string | null;
  sessionFormat?: SessionFormat;
  customPriceIdr?: number | null;
  isPackageSession?: boolean;
  packageNote?: string | null;
  visitNumber?: number | null;
  appUrl?: string;
  gmapsUrl?: string;
}): BookingTicketMessages {
  const meta = params.serviceKey
    ? {
        ...SERVICE_PACKAGE_CATALOG[params.serviceKey],
        format: params.sessionFormat || 'OFFLINE',
      }
    : parseAppointmentServiceMeta({
        package_type: params.packageType,
        notes: params.notes,
        slot_start: params.slotStart,
      });

  const format = params.sessionFormat || meta.format;
  const effectivePriceIdr =
    format === 'HOMECARE' && typeof params.customPriceIdr === 'number' && Number.isFinite(params.customPriceIdr)
      ? Math.round(params.customPriceIdr)
      : meta.priceIdr;
  const resolvedLabel =
    format === 'HOMECARE' && !meta.label.includes('[Homecare]')
      ? `${meta.label} [Homecare]`
      : meta.label;

  const parsedSessionMeta = parseSessionPackageTag(params.notes);
  const isPackageSession =
    params.isPackageSession === true || parsedSessionMeta.isPackageSession;
  const resolvedVisitNumber =
    typeof params.visitNumber === 'number' && params.visitNumber >= 1
      ? params.visitNumber
      : parsedSessionMeta.visitNumber;
  const resolvedPackageNote = (params.packageNote || parsedSessionMeta.packageNote || '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\b(dokter|kedokteran)\b/gi, 'praktisi')
    .trim();

  const baseUrl = (params.appUrl || process.env.NEXT_PUBLIC_APP_URL || 'https://ruangpulihmakassar.com').replace(
    /\/+$/,
    ''
  );
  const gmapsUrl =
    params.gmapsUrl ||
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_LOCATION_URL ||
    process.env.NEXT_PUBLIC_GMAPS_REVIEW_URL ||
    'https://maps.google.com/?q=Ruang+Pulih+Makassar';
  // Keep ticketUrl pointing to clinic page/maps instead of pre-visit intake form
  const ticketUrl = `${baseUrl}/#booking`;

  const formattedDateTime = formatWITADateTime(new Date(params.slotStart));
  const priceText = isPackageSession
    ? resolvedPackageNote
      ? resolvedPackageNote.toLowerCase().includes('lunas')
        ? `${resolvedPackageNote} — Tanpa Biaya Tambahan`
        : `${resolvedPackageNote} — Sudah Lunas, Tanpa Biaya Tambahan`
      : 'Termasuk Paket 3 Sesi — Sudah Lunas, Tanpa Biaya Tambahan'
    : `Rp ${effectivePriceIdr.toLocaleString('id-ID')}`;
  const serviceSummaryLine = `${resolvedLabel} (${priceText})`;
  const visitLineGateway =
    resolvedVisitNumber && resolvedVisitNumber >= 2
      ? `\n*Kunjungan:* Sesi ke-${resolvedVisitNumber} (Lanjutan)`
      : '';
  const visitLineManual =
    resolvedVisitNumber && resolvedVisitNumber >= 2
      ? `\n🔁 *Kunjungan:* Sesi ke-${resolvedVisitNumber} (Lanjutan)`
      : '';
  const durationMinutes = inferSlotDurationMinutes(
    params.slotStart,
    params.serviceKey || ('key' in meta ? meta.key : meta.serviceKey)
  );

  const noMobileFormNote =
    format === 'HOMECARE'
      ? 'Catatan: Tidak perlu isi formulir dari HP — pemeriksaan & pendataan keluhan dilakukan langsung saat terapis tiba di lokasi Anda.'
      : 'Catatan: Tidak perlu isi formulir dari HP — pemeriksaan & pendataan keluhan dilakukan langsung saat Anda tiba di klinik.';

  if (meta.category === 'HIPNOTERAPI') {
    const gatewayFormatLine =
      format === 'ONLINE'
        ? 'Online via Video Call'
        : format === 'HOMECARE'
        ? 'Homecare (Kunjungan ke Rumah Pasien)'
        : 'Offline di Klinik — Jl. Batua Raya 10B No. 9, Makassar (Cari Ruang Pulih Makassar di Google Maps)';
    const manualFormatLine =
      format === 'ONLINE'
        ? 'Online via Video Call'
        : format === 'HOMECARE'
        ? 'Homecare (Kunjungan ke Rumah Pasien)'
        : `Offline di Klinik — Jl. Batua Raya 10B No. 9, Makassar (${gmapsUrl})`;

    const gatewayMessage = `Halo *${params.fullName}*, jadwal sesi *Konseling & Hipnoterapi Klinis* Anda di *Ruang Pulih Makassar* telah terkonfirmasi:

*Jadwal Sesi:* ${formattedDateTime}${visitLineGateway}
*Estimasi Durasi:* ${durationMinutes} menit
*Format:* ${gatewayFormatLine}
*Pilihan Layanan:* ${serviceSummaryLine}

*Catatan Sebelum Sesi:*
- Hipnoterapi Klinis dilakukan dalam kondisi *100% sadar penuh, nyaman, dan terkendali*.
- Hindari konsumsi kafein berlebih 2 jam sebelum sesi.
${format === 'ONLINE' ? '- Siapkan ruangan tenang, privat, dan koneksi internet stabil.' : format === 'HOMECARE' ? '- Mohon siapkan ruangan tenang dan privat di rumah Anda.' : '- Mohon hadir 10 menit lebih awal.'}

${format === 'ONLINE' ? 'Catatan: Tidak perlu isi formulir dari HP — asesmen & pendataan keluhan dilakukan langsung bersama praktisi saat sesi dimulai.' : noMobileFormNote}

Sampai jumpa di sesi Anda!`;

    const manualMessage = `Halo *${params.fullName}*, jadwal sesi *Konseling & Hipnoterapi Klinis* Anda di *Ruang Pulih Makassar* telah terkonfirmasi:

📅 *Jadwal Sesi:* ${formattedDateTime}${visitLineManual}
⏱️ *Estimasi Durasi:* ${durationMinutes} menit
📍 *Format:* ${manualFormatLine}
🏷️ *Pilihan Layanan:* ${serviceSummaryLine}

💡 *Catatan Sebelum Sesi:*
- Hipnoterapi Klinis dilakukan dalam kondisi *100% sadar penuh, nyaman, dan terkendali*.
- Hindari konsumsi kafein berlebih 2 jam sebelum sesi.
${format === 'ONLINE' ? '- Siapkan ruangan tenang, privat, dan koneksi internet stabil.' : format === 'HOMECARE' ? '- Mohon siapkan ruangan tenang dan privat di rumah Anda.' : '- Mohon hadir 10 menit lebih awal.'}

✅ ${format === 'ONLINE' ? 'Catatan: Tidak perlu isi formulir dari HP — asesmen & pendataan keluhan dilakukan langsung bersama praktisi saat sesi dimulai.' : noMobileFormNote}

Sampai jumpa di sesi Anda!`;

    return { gatewayMessage, manualMessage, ticketUrl };
  }

  const gatewayLocationLine =
    format === 'HOMECARE'
      ? '*Format / Lokasi:* Homecare (Kunjungan ke Rumah Pasien)'
      : '*Alamat Klinik:* Jl. Batua Raya 10B No. 9, Makassar (Cari Ruang Pulih Makassar di Google Maps)';
  const manualLocationLines =
    format === 'HOMECARE'
      ? '🏠 *Format / Lokasi:* Homecare (Kunjungan ke Rumah Pasien)'
      : `📍 *Alamat Klinik:* Jl. Batua Raya 10B No. 9, Makassar\n🗺️ *Google Maps:* ${gmapsUrl}`;

  const gatewayMessage = `Halo *${params.fullName}*, jadwal *Totok Saraf* Anda di *Ruang Pulih Makassar* telah terkonfirmasi:

*Jadwal Terapi:* ${formattedDateTime}${visitLineGateway}
*Estimasi Durasi:* ${durationMinutes} menit
${gatewayLocationLine}
*Pilihan Paket:* ${serviceSummaryLine}

*Tips Persiapan:*
- Kenakan pakaian longgar dan nyaman (kaos & celana training).
- Hindari makan berat 1 jam sebelum sesi terapi.
${format === 'HOMECARE' ? '- Mohon siapkan ruangan/alas nyaman di rumah & pastikan alamat sudah sesuai.' : '- Mohon hadir 10 menit lebih awal.'}

${noMobileFormNote}

Sampai jumpa di sesi terapi Anda!`;

  const manualMessage = `Halo *${params.fullName}*, jadwal *Totok Saraf* Anda di *Ruang Pulih Makassar* telah terkonfirmasi:

📅 *Jadwal Terapi:* ${formattedDateTime}${visitLineManual}
${manualLocationLines}
🏷️ *Pilihan Paket:* ${serviceSummaryLine}

💡 *Tips Persiapan:*
- Kenakan pakaian longgar dan nyaman (kaos & celana training).
- Hindari makan berat 1 jam sebelum sesi terapi.
${format === 'HOMECARE' ? '- Mohon siapkan ruangan/alas nyaman di rumah & pastikan alamat sudah sesuai.' : '- Mohon hadir 10 menit lebih awal.'}

✅ ${noMobileFormNote}

Sampai jumpa di sesi terapi Anda!`;

  return { gatewayMessage, manualMessage, ticketUrl };
}

export function buildHMinus1MessageBody(params: {
  fullName: string;
  formattedTime: string;
  serviceCategory?: ServiceCategory;
  sessionFormat?: SessionFormat;
}): string {
  const category = params.serviceCategory || 'TOTOK_SARAF';
  const format = params.sessionFormat || 'OFFLINE';

  if (category === 'HIPNOTERAPI') {
    if (format === 'ONLINE') {
      return `Halo *${params.fullName}*, pengingat jadwal sesi *Konseling & Hipnoterapi Klinis (Online Video Call)* Anda bersama Ruang Pulih Makassar besok pukul ${params.formattedTime}.\n\nMohon siapkan ruangan yang tenang, privat, dan koneksi internet stabil. Jika berhalangan atau ingin ubah jadwal, balas pesan ini ya. Terima kasih.`;
    }
    if (format === 'HOMECARE') {
      return `Halo *${params.fullName}*, pengingat jadwal *Homecare Konseling & Hipnoterapi Klinis* Anda bersama Ruang Pulih Makassar besok pukul ${params.formattedTime}.\n\nMohon siapkan ruangan tenang dan privat di rumah Anda. Jika berhalangan atau ingin mengubah jam, balas pesan ini agar jadwal dapat kami sesuaikan. Terima kasih.`;
    }
    return `Halo *${params.fullName}*, pengingat jadwal sesi *Konseling & Hipnoterapi Klinis* Anda di Ruang Pulih Makassar besok pukul ${params.formattedTime} di Jl. Batua Raya 10B No. 9, Makassar.\n\nMohon hadir 10 menit lebih awal. Jika berhalangan hadir atau ingin mengubah jam, balas pesan ini agar slot dapat kami sesuaikan. Terima kasih.`;
  }

  if (format === 'HOMECARE') {
    return `Halo *${params.fullName}*, pengingat jadwal *Homecare Totok Saraf* Anda bersama Ruang Pulih Makassar besok pukul ${params.formattedTime}.\n\nPraktisi kami akan berkunjung ke lokasi Anda sesuai alamat yang telah dikonfirmasi. Jika berhalangan atau ingin mengubah jam, balas pesan ini ya. Terima kasih.`;
  }

  return `Halo *${params.fullName}*, pengingat jadwal *Totok Saraf* Anda di Ruang Pulih Makassar besok pukul ${params.formattedTime} di Jl. Batua Raya 10B No. 9, Makassar.\n\nMohon pastikan kehadiran Anda tepat waktu. Jika berhalangan hadir atau ingin mengubah jam, balas pesan ini agar slot dapat kami sesuaikan. Terima kasih.`;
}

export function buildHMinus2hMessageBody(params: {
  fullName: string;
  formattedTime: string;
  serviceCategory?: ServiceCategory;
  sessionFormat?: SessionFormat;
}): string {
  const category = params.serviceCategory || 'TOTOK_SARAF';
  const format = params.sessionFormat || 'OFFLINE';

  if (category === 'HIPNOTERAPI') {
    if (format === 'ONLINE') {
      return `Halo *${params.fullName}*, pengingat sesi: *Konseling & Hipnoterapi Klinis (Online)* Anda akan dimulai sekitar 2 jam lagi (hari ini pukul ${params.formattedTime}).\n\nSilakan siapkan tempat duduk nyaman, suasana tenang, serta earphone bila ada. Praktisi kami siap memandu Anda.`;
    }
    if (format === 'HOMECARE') {
      return `Halo *${params.fullName}*, pengingat sesi: *Homecare Konseling & Hipnoterapi Klinis* Anda akan dimulai sekitar 2 jam lagi (hari ini pukul ${params.formattedTime}).\n\nPraktisi kami bersiap menuju lokasi Anda. Mohon siapkan ruangan tenang dan privat di rumah ya.`;
    }
    return `Halo *${params.fullName}*, pengingat keberangkatan: Sesi *Konseling & Hipnoterapi Klinis* Anda di Ruang Pulih Makassar akan dimulai sekitar 2 jam lagi (hari ini pukul ${params.formattedTime}).\n\nRuangan konsultasi yang tenang dan praktisi kami di Jl. Batua Raya 10B No. 9, Makassar siap menyambut Anda. Hati-hati di jalan.`;
  }

  if (format === 'HOMECARE') {
    return `Halo *${params.fullName}*, pengingat sesi: *Homecare Totok Saraf* Anda akan dimulai sekitar 2 jam lagi (hari ini pukul ${params.formattedTime}).\n\nTerapis kami bersiap menuju lokasi Anda. Mohon siapkan pakaian longgar dan ruangan yang nyaman ya.`;
  }

  return `Halo *${params.fullName}*, pengingat keberangkatan: Sesi *Totok Saraf* Anda di Ruang Pulih Makassar akan dimulai sekitar 2 jam lagi (hari ini pukul ${params.formattedTime}).\n\nRuangan dan terapis kami di Jl. Batua Raya 10B No. 9, Makassar siap menyambut Anda. Hati-hati di jalan.`;
}

export interface BuildPostReviewMessageInput {
  fullName: string;
  serviceCategory?: ServiceCategory;
  sessionFormat?: SessionFormat;
  packageType?: string | null;
  notes?: string | null;
  slotStart?: string;
}

/**
 * Builds post-therapy follow-up message (+3 hours after COMPLETED).
 * Strictly free of https:// URLs (Fonnte Free safe), 0 "dokter" wording, and no 100% cure claims.
 * Automatically differentiates Totok Saraf vs Hipnoterapi Klinis.
 */
export function buildPostReviewMessageBody(params: BuildPostReviewMessageInput): string {
  const serviceCtx = resolveServiceContext({
    serviceCategory: params.serviceCategory,
    sessionFormat: params.sessionFormat,
    packageType: params.packageType,
    notes: params.notes,
    slotStart: params.slotStart,
  });

  if (serviceCtx.category === 'HIPNOTERAPI') {
    const formatSuffix =
      serviceCtx.format === 'ONLINE'
        ? ' (Online)'
        : serviceCtx.format === 'HOMECARE'
        ? ' (Homecare)'
        : '';
    return `Halo Bapak/Ibu *${params.fullName}*, terima kasih telah menjalani sesi *Konseling & Hipnoterapi Klinis*${formatSuffix} hari ini bersama *Ruang Pulih Makassar*.

Bagaimana rasa ketenangan, kenyamanan pikiran, dan kualitas istirahat/tidur Anda beberapa jam setelah sesi tadi?

*Pengingat Latihan Mandiri:*
- Luangkan 5-10 menit di rumah untuk latihan napas tenang dan relaksasi ringan seperti yang telah dipandu agar pikiran makin nyaman beradaptasi.
- Beri ruang bagi diri sendiri untuk beristirahat cukup dan nikmati proses perubahan secara bertahap.

Jika ada pertanyaan atau ingin memberi kabar mengenai perkembangan Anda, silakan balas pesan ini kapan saja. Praktisi kami siap mendampingi Anda.`;
  }

  return `Halo Bapak/Ibu *${params.fullName}*, terima kasih telah menjalani sesi *Totok Saraf*${serviceCtx.format === 'HOMECARE' ? ' (Homecare)' : ''} hari ini bersama *Ruang Pulih Makassar*.

Bagaimana kondisi tubuh dan rasa nyaman Anda sekarang beberapa jam pasca sesi terapi tadi?

*Catatan Adaptasi Pasca Sesi:*
- Reaksi adaptasi ringan seperti rasa pegal halus, hangat, atau mengantuk selama 1-2 hari adalah hal yang wajar saat otot dan saraf mulai merelaksasi ketegangannya.
- Perbanyak minum air hangat, hindari aktivitas angkat beban berat terlebih dahulu, dan berikan waktu istirahat yang cukup bagi tubuh.

Setiap tubuh merespons pemulihan secara bertahap. Jika ada yang ingin ditanyakan atau ingin memberi kabar mengenai perkembangan tubuh Anda, silakan balas pesan ini kapan saja ya.`;
}

export interface BuildPostReviewQueueInput extends BuildPostReviewMessageInput {
  appointmentId: string;
  patientId: string;
  nowMs?: number;
}

/**
 * Builds the `wa_queue` insert row for `POST_REVIEW` scheduled exactly +3 hours after completion.
 */
export function buildPostReviewQueueInsert(input: BuildPostReviewQueueInput): WAQueueInsertRow {
  const nowMs = typeof input.nowMs === 'number' ? input.nowMs : Date.now();
  const scheduledFor = new Date(nowMs + POST_REVIEW_DELAY_MS).toISOString();

  return {
    appointment_id: input.appointmentId,
    patient_id: input.patientId,
    trigger_type: 'POST_REVIEW',
    scheduled_for: scheduledFor,
    message_body: buildPostReviewMessageBody({
      fullName: input.fullName,
      serviceCategory: input.serviceCategory,
      sessionFormat: input.sessionFormat,
      packageType: input.packageType,
      notes: input.notes,
      slotStart: input.slotStart,
    }),
    status: 'PENDING',
    retry_count: 0,
  };
}

export interface BuildManualHMinus2hWaUrlInput {
  whatsapp: string;
  fullName: string;
  slotStart: string;
  formattedTime?: string;
  serviceCategory?: ServiceCategory;
  sessionFormat?: SessionFormat;
  packageType?: string | null;
  notes?: string | null;
}

/**
 * Generates a ready-to-click `https://wa.me/628...?text=...` URL for manual H-2 hour reminder.
 */
export function buildManualHMinus2hWaUrl(params: BuildManualHMinus2hWaUrlInput): string {
  const serviceCtx = resolveServiceContext({
    serviceCategory: params.serviceCategory,
    sessionFormat: params.sessionFormat,
    packageType: params.packageType,
    notes: params.notes,
    slotStart: params.slotStart,
  });

  const parsedDate = new Date(params.slotStart);
  const formattedTime =
    params.formattedTime ||
    (!isNaN(parsedDate.getTime()) ? formatWITATime(parsedDate) : params.slotStart);

  const message = buildHMinus2hMessageBody({
    fullName: params.fullName,
    formattedTime,
    serviceCategory: serviceCtx.category,
    sessionFormat: serviceCtx.format,
  });

  return buildManualWaUrl(params.whatsapp, message);
}

export interface BuildManualPostTherapyWaUrlInput extends BuildPostReviewMessageInput {
  whatsapp: string;
}

/**
 * Generates a ready-to-click `https://wa.me/628...?text=...` URL for manual post-therapy (+3h) follow-up.
 */
export function buildManualPostTherapyWaUrl(params: BuildManualPostTherapyWaUrlInput): string {
  const message = buildPostReviewMessageBody({
    fullName: params.fullName,
    serviceCategory: params.serviceCategory,
    sessionFormat: params.sessionFormat,
    packageType: params.packageType,
    notes: params.notes,
    slotStart: params.slotStart,
  });

  return buildManualWaUrl(params.whatsapp, message);
}

/**
 * Deterministically builds H_MINUS_1 and H_MINUS_2H queue inserts for any active appointment.
 * - Always skips H_MINUS_1 if the appointment is on the same calendar day in WITA (Hari-H booking).
 * - Schedules H_MINUS_1 at 19:00 WITA on H-1 (or immediate if silent booking during 16:00-20:59 WITA H-1).
 * - Schedules H_MINUS_2H at 2 hours before slot_start if > 30 minutes remain before slot_start.
 */
export function buildPreVisitReminderInserts(
  input: BuildPreVisitRemindersInput
): WAQueueInsertRow[] {
  const nowMs = typeof input.nowMs === 'number' ? input.nowMs : Date.now();
  const slotStartDate = new Date(input.slotStart);
  if (isNaN(slotStartDate.getTime())) {
    return [];
  }

  const slotStartMs = slotStartDate.getTime();
  const diffMinutesToSlot = (slotStartMs - nowMs) / 60000;
  if (diffMinutesToSlot <= 30) {
    return [];
  }

  const serviceCtx = resolveServiceContext({
    serviceCategory: input.serviceCategory,
    sessionFormat: input.sessionFormat,
    packageType: input.packageType,
    notes: input.notes,
    slotStart: input.slotStart,
  });

  const triggers = calculateWAFollowUpTriggers(input.slotStart);
  const formattedTime = formatWITATime(slotStartDate);

  const apptParts = getWITAParts(slotStartDate);
  const nowParts = getWITAParts(nowMs);
  const isSameDayWITA =
    apptParts.year === nowParts.year &&
    apptParts.month === nowParts.month &&
    apptParts.day === nowParts.day;

  const inserts: WAQueueInsertRow[] = [];

  // 1. H_MINUS_1 (never on Hari-H WITA)
  if (!isSameDayWITA) {
    const hMinus1Ms = new Date(triggers.hMinus1).getTime();
    const diffHoursToSlot = diffMinutesToSlot / 60;

    if (hMinus1Ms > nowMs) {
      inserts.push({
        appointment_id: input.appointmentId,
        patient_id: input.patientId,
        trigger_type: 'H_MINUS_1',
        scheduled_for: triggers.hMinus1,
        message_body: buildHMinus1MessageBody({
          fullName: input.fullName,
          formattedTime,
          serviceCategory: serviceCtx.category,
          sessionFormat: serviceCtx.format,
        }),
        status: 'PENDING',
        retry_count: 0,
      });
    } else if (
      !input.hasBookingTicket &&
      nowParts.hour >= 16 &&
      nowParts.hour < 21 &&
      diffHoursToSlot >= 12 &&
      diffHoursToSlot <= 30
    ) {
      // Silent booking created during H-1 evening after 19:00 WITA still gets H-1 reminder
      inserts.push({
        appointment_id: input.appointmentId,
        patient_id: input.patientId,
        trigger_type: 'H_MINUS_1',
        scheduled_for: new Date(nowMs).toISOString(),
        message_body: buildHMinus1MessageBody({
          fullName: input.fullName,
          formattedTime,
          serviceCategory: serviceCtx.category,
          sessionFormat: serviceCtx.format,
        }),
        status: 'PENDING',
        retry_count: 0,
      });
    }
  }

  // 2. H_MINUS_2H (only if > 30 minutes before slot_start)
  const hMinus2hMs = new Date(triggers.hMinus2h).getTime();
  if (hMinus2hMs > nowMs) {
    inserts.push({
      appointment_id: input.appointmentId,
      patient_id: input.patientId,
      trigger_type: 'H_MINUS_2H',
      scheduled_for: triggers.hMinus2h,
      message_body: buildHMinus2hMessageBody({
        fullName: input.fullName,
        formattedTime,
        serviceCategory: serviceCtx.category,
        sessionFormat: serviceCtx.format,
      }),
      status: 'PENDING',
      retry_count: 0,
    });
  } else if (!input.hasBookingTicket && diffMinutesToSlot >= 60 && diffMinutesToSlot <= 165) {
    // Silent booking created right inside the H-2h window
    inserts.push({
      appointment_id: input.appointmentId,
      patient_id: input.patientId,
      trigger_type: 'H_MINUS_2H',
      scheduled_for: new Date(nowMs).toISOString(),
      message_body: buildHMinus2hMessageBody({
        fullName: input.fullName,
        formattedTime,
        serviceCategory: serviceCtx.category,
        sessionFormat: serviceCtx.format,
      }),
      status: 'PENDING',
      retry_count: 0,
    });
  }

  return inserts;
}

/**
 * Safe backfill for active future appointments (slot_start > now()) that are missing
 * H_MINUS_1 or H_MINUS_2H entries in wa_queue. Never duplicates existing PENDING or SENT rows.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function backfillMissingRemindersForActiveAppointments(admin: any, nowMs: number = Date.now()) {
  const nowIso = new Date(nowMs).toISOString();

  const { data: activeAppts, error: apptErr } = await admin
    .from('appointments')
    .select('id, patient_id, slot_start, status, package_type, notes, patients(id, full_name, whatsapp)')
    .in('status', ['BOOKED', 'CONFIRMED'])
    .gt('slot_start', nowIso)
    .order('slot_start', { ascending: true });

  if (apptErr) {
    throw new Error(`Gagal mengambil appointment aktif untuk backfill: ${apptErr.message}`);
  }

  const appts = (activeAppts || []) as Array<{
    id: string;
    patient_id: string;
    slot_start: string;
    status: string;
    package_type?: string | null;
    notes?: string | null;
    patients?: { id: string; full_name: string; whatsapp: string } | null;
  }>;

  if (appts.length === 0) {
    return {
      checked_appointments: 0,
      backfilled_appointments: 0,
      inserted_rows: 0,
    };
  }

  const apptIds = appts.map((a) => a.id);
  const { data: existingQueue, error: qErr } = await admin
    .from('wa_queue')
    .select('appointment_id, trigger_type, status')
    .in('appointment_id', apptIds)
    .in('trigger_type', ['H_MINUS_1', 'H_MINUS_2H'])
    .in('status', ['PENDING', 'SENT']);

  if (qErr) {
    throw new Error(`Gagal memeriksa antrean WA existing: ${qErr.message}`);
  }

  const existingByAppt = new Map<string, Set<string>>();
  for (const row of existingQueue || []) {
    if (!row.appointment_id) continue;
    const set = existingByAppt.get(row.appointment_id) || new Set<string>();
    set.add(row.trigger_type);
    existingByAppt.set(row.appointment_id, set);
  }

  const allInserts: WAQueueInsertRow[] = [];
  const backfilledApptIds = new Set<string>();

  for (const appt of appts) {
    if (!appt.patients?.whatsapp) continue;
    const existingTriggers = existingByAppt.get(appt.id) || new Set<string>();

    const candidates = buildPreVisitReminderInserts({
      appointmentId: appt.id,
      patientId: appt.patient_id,
      fullName: appt.patients.full_name || 'Bapak/Ibu',
      slotStart: appt.slot_start,
      packageType: appt.package_type,
      notes: appt.notes,
      nowMs,
      hasBookingTicket: true,
    });

    const missing = candidates.filter((c) => !existingTriggers.has(c.trigger_type));
    if (missing.length > 0) {
      allInserts.push(...missing);
      backfilledApptIds.add(appt.id);
    }
  }

  if (allInserts.length > 0) {
    const { error: insertErr } = await admin.from('wa_queue').insert(allInserts);
    if (insertErr) {
      throw new Error(`Gagal menyimpan backfill wa_queue: ${insertErr.message}`);
    }
  }

  return {
    checked_appointments: appts.length,
    backfilled_appointments: backfilledApptIds.size,
    inserted_rows: allInserts.length,
  };
}
