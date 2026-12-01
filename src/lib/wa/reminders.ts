/**
 * Ruang Pulih OS — Shared WhatsApp Pre-Visit Reminder Enqueue & Safe Backfill Helpers
 * Ensures 100% consistent H_MINUS_1 & H_MINUS_2H creation across all booking channels:
 * - Website booking (/api/appointments/book)
 * - Admin manual booking (/api/admin/appointments/manual-book)
 * - Admin edit/reschedule (/api/admin/appointments/[id])
 * - Patient reschedule (/api/appointments/reschedule)
 * - 24/7 WA Bot auto-booking (receptionist-engine.ts)
 */

import {
  calculateWAFollowUpTriggers,
  formatWITATime,
  getWITAParts,
} from '@/lib/utils/timezone';
import type { WATriggerType } from '@/types/database';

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
  /**
   * Whether an immediate BOOKING confirmation message is already being sent right now.
   * When false (e.g. silent admin booking), evening H-1 bookings can still queue an H-1 reminder immediately if within window.
   */
  hasBookingTicket?: boolean;
}

export function buildHMinus1MessageBody(params: {
  fullName: string;
  formattedTime: string;
}): string {
  return `Halo *${params.fullName}*, kami ingin mengingatkan jadwal terapi Anda di Ruang Pulih Makassar besok pukul ${params.formattedTime} di Jl. Batua Raya 10B No. 9, Makassar.\n\nMohon pastikan kehadiran Anda tepat waktu. Jika berhalangan hadir atau ingin mengubah jam, silakan balas pesan ini agar slot dapat kami sesuaikan. Terima kasih!`;
}

export function buildHMinus2hMessageBody(params: {
  fullName: string;
  formattedTime: string;
}): string {
  return `Halo *${params.fullName}*, pengingat keberangkatan: Sesi terapi Anda di Ruang Pulih Makassar akan dimulai sekitar 2 jam lagi (hari ini pukul ${params.formattedTime}).\n\nRuangan dan terapis kami di Jl. Batua Raya 10B No. 9, Makassar siap menyambut Anda. Hati-hati di jalan!`;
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
    .select('id, patient_id, slot_start, status, patients(id, full_name, whatsapp)')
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
      nowMs,
      hasBookingTicket: true, // Treat existing appointments as already having received booking confirmation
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
