/**
 * Ruang Pulih OS — Strict WhatsApp Reminder Guard & Verification Engine
 * Enforces precise delivery windows for Asia/Makassar (WITA, UTC+8)
 * and hard guardrails preventing late, duplicate, or invalid reminder messages.
 */

import { getWITAParts } from '@/lib/utils/timezone';
import { AppointmentStatus, WATriggerType } from '@/types/database';

export interface ReminderAppointmentData {
  id: string;
  slot_start: string;
  slot_end: string;
  status: AppointmentStatus | string;
  created_at?: string;
}

export interface ReminderGuardInput {
  triggerType: WATriggerType | string;
  appointment: ReminderAppointmentData | null;
  hasPriorSent: boolean;
  nowMs?: number; // Injected for deterministic testing, defaults to Date.now()
  bookingCreatedAtMs?: number;
}

export interface ReminderGuardDecision {
  eligible: boolean;
  action: 'SEND' | 'CANCEL' | 'DEFER';
  reason: string;
  diffMinutes?: number;
}

/**
 * 3 Hard Guardrails + Strict WITA Windows Evaluation:
 *
 * 1. Rem Status: ONLY 'BOOKED' or 'CONFIRMED' appointments can receive pre-visit reminders.
 *    Any 'COMPLETED', 'CHECKED_IN', 'CANCELLED', 'NO_SHOW', 'RESCHEDULED' must be cancelled.
 * 2. Rem Waktu Lewat (Anti-Late Send):
 *    If diffMinutes <= 15 (less than 15 min before session, or session started/passed),
 *    MUST CANCEL immediately — NEVER SEND.
 * 3. Anti-Duplikat (Idempotency):
 *    If hasPriorSent is true for this appointment and trigger_type, CANCEL.
 * 4. Jendela Presisi WITA:
 *    - H_MINUS_2H: Strict window of 90 to 150 minutes before slot_start.
 *      If > 150 min -> DEFER (not ready yet).
 *      If < 90 min -> CANCEL (window missed, do not send late).
 *    - H_MINUS_1: Sent 1 day before appointment date (14 to 32 hours before session).
 *      If booked on Hari-H (same day) -> CANCEL.
 *      If diffMinutes < 14 hours (too late/morning of session) -> CANCEL.
 *      If diffMinutes > 36 hours -> DEFER.
 */
export function evaluateReminderEligibility(input: ReminderGuardInput): ReminderGuardDecision {
  const { triggerType, appointment, hasPriorSent } = input;
  const nowMs = typeof input.nowMs === 'number' ? input.nowMs : Date.now();

  // Guard: Standalone non-reminder triggers (e.g. general broadcast)
  if (triggerType !== 'H_MINUS_1' && triggerType !== 'H_MINUS_2H') {
    // If it's a BOOKING message
    if (triggerType === 'BOOKING') {
      if (hasPriorSent) {
        return {
          eligible: false,
          action: 'CANCEL',
          reason: 'Duplikat pesan BOOKING terdeteksi (sudah pernah terkirim).',
        };
      }
      if (appointment) {
        if (appointment.status === 'CANCELLED' || appointment.status === 'NO_SHOW') {
          return {
            eligible: false,
            action: 'CANCEL',
            reason: `Appointment berstatus ${appointment.status}. Konfirmasi booking dibatalkan.`,
          };
        }
        const slotEndMs = new Date(appointment.slot_end).getTime();
        if (nowMs > slotEndMs) {
          return {
            eligible: false,
            action: 'CANCEL',
            reason: 'Sesi jadwal sudah selesai saat pesan konfirmasi diproses.',
          };
        }
      }
      return { eligible: true, action: 'SEND', reason: 'Pesan BOOKING valid untuk dikirim.' };
    }

    // If it's a POST_REVIEW message
    if (triggerType === 'POST_REVIEW') {
      if (hasPriorSent) {
        return {
          eligible: false,
          action: 'CANCEL',
          reason: 'Duplikat pesan POST_REVIEW terdeteksi (sudah pernah terkirim).',
        };
      }
      if (appointment && appointment.status !== 'COMPLETED') {
        return {
          eligible: false,
          action: 'CANCEL',
          reason: `Pesan POST_REVIEW hanya boleh dikirim ke appointment COMPLETED (status saat ini: ${appointment.status}).`,
        };
      }
      return { eligible: true, action: 'SEND', reason: 'Pesan POST_REVIEW valid untuk dikirim.' };
    }

    // Default for other triggers (e.g. H_PLUS_3, WEEKLY_CHECKIN)
    if (hasPriorSent) {
      return {
        eligible: false,
        action: 'CANCEL',
        reason: `Duplikat pesan ${triggerType} terdeteksi.`,
      };
    }
    return { eligible: true, action: 'SEND', reason: `Pesan ${triggerType} valid untuk dikirim.` };
  }

  // --- PRE-VISIT REMINDERS (H_MINUS_1 & H_MINUS_2H) ---

  // 1. HARD GUARDRAIL: Appointment Existence
  if (!appointment) {
    return {
      eligible: false,
      action: 'CANCEL',
      reason: 'Data appointment tidak ditemukan di database.',
    };
  }

  // 2. HARD GUARDRAIL 1: Rem Status
  const activeStatuses = ['BOOKED', 'CONFIRMED'];
  if (!activeStatuses.includes(appointment.status)) {
    return {
      eligible: false,
      action: 'CANCEL',
      reason: `Rem Status: Appointment berstatus "${appointment.status}" (bukan aktif/terjadwal). Dilarang keras mengirim reminder.`,
    };
  }

  // 3. HARD GUARDRAIL 3: Anti-Duplikat (Idempotency)
  if (hasPriorSent) {
    return {
      eligible: false,
      action: 'CANCEL',
      reason: `Anti-Duplikat: Reminder jenis "${triggerType}" sudah pernah terkirim untuk appointment ini.`,
    };
  }

  // Parse slot_start timestamp
  const slotStartMs = new Date(appointment.slot_start).getTime();
  if (isNaN(slotStartMs)) {
    return {
      eligible: false,
      action: 'CANCEL',
      reason: `Format waktu slot_start "${appointment.slot_start}" tidak valid.`,
    };
  }

  const diffMs = slotStartMs - nowMs;
  const diffMinutes = diffMs / (60 * 1000);

  // 4. HARD GUARDRAIL 2: Rem Waktu Lewat (Anti-Late Send)
  // If session starts in <= 15 minutes, or already started/passed, NEVER SEND.
  if (diffMinutes <= 15) {
    return {
      eligible: false,
      action: 'CANCEL',
      diffMinutes,
      reason: `Rem Waktu Lewat: Sesi dimulai dalam ${Math.round(diffMinutes)} menit (<= 15 menit) atau jadwal sudah lewat. WAJIB SKIP / CANCEL agar pasien tidak terganggu.`,
    };
  }

  // 5. JENDELA PENGIRIMAN: H_MINUS_2H
  if (triggerType === 'H_MINUS_2H') {
    // Window rule: Strictly 90 minutes to 150 minutes before session
    if (diffMinutes > 150) {
      return {
        eligible: false,
        action: 'DEFER',
        diffMinutes,
        reason: `Belum masuk jendela H-2 jam (masih ${Math.round(diffMinutes)} menit sebelum sesi; jendela valid: 90-150 menit). Ditunda ke siklus berikutnya.`,
      };
    }

    if (diffMinutes < 90) {
      return {
        eligible: false,
        action: 'CANCEL',
        diffMinutes,
        reason: `Jendela pengiriman H-2 jam telah terlewat (tersisa ${Math.round(diffMinutes)} menit < 90 menit). Dibatalkan agar tidak mengirim telat ke pasien.`,
      };
    }

    // Within [90, 150] minutes
    return {
      eligible: true,
      action: 'SEND',
      diffMinutes,
      reason: `Presisi H-2 jam terpenuhi: ${Math.round(diffMinutes)} menit sebelum sesi terapi (jendela: 90-150 menit).`,
    };
  }

  // 6. JENDELA PENGIRIMAN: H_MINUS_1
  if (triggerType === 'H_MINUS_1') {
    const apptParts = getWITAParts(slotStartMs);
    const nowParts = getWITAParts(nowMs);

    // Rule A: Booking Hari-H — If appointment date is TODAY in WITA, NEVER send H-1
    const isSameDayWITA =
      apptParts.year === nowParts.year &&
      apptParts.month === nowParts.month &&
      apptParts.day === nowParts.day;

    if (isSameDayWITA) {
      return {
        eligible: false,
        action: 'CANCEL',
        diffMinutes,
        reason: 'Sesi terapi berlangsung hari ini (Hari-H WITA). Reminder H-1 dibatalkan.',
      };
    }

    // Rule B: If booking was created on the day of the session
    if (input.bookingCreatedAtMs) {
      const createdParts = getWITAParts(input.bookingCreatedAtMs);
      if (
        createdParts.year === apptParts.year &&
        createdParts.month === apptParts.month &&
        createdParts.day === apptParts.day
      ) {
        return {
          eligible: false,
          action: 'CANCEL',
          diffMinutes,
          reason: 'Pasien baru melakukan booking di hari-H WITA. Reminder H-1 dilarang terkirim.',
        };
      }
    }

    // Rule C: Expiration check: Less than 14 hours before session
    // (e.g. cron is running on the morning of the appointment)
    if (diffMinutes < 14 * 60) {
      return {
        eligible: false,
        action: 'CANCEL',
        diffMinutes,
        reason: `Jendela H-1 telah lewat (tersisa ${Math.round(diffMinutes / 60)} jam menuju sesi, kurang dari batas 14 jam). Dibatalkan.`,
      };
    }

    // Rule D: Too early check: More than 36 hours before session
    if (diffMinutes > 36 * 60) {
      return {
        eligible: false,
        action: 'DEFER',
        diffMinutes,
        reason: `Belum masuk jendela H-1 (masih ${Math.round(diffMinutes / 60)} jam sebelum sesi). Ditunda ke siklus berikutnya.`,
      };
    }

    // Eligible H-1 window: 14 to 36 hours before session, on calendar day before session in WITA
    return {
      eligible: true,
      action: 'SEND',
      diffMinutes,
      reason: `Presisi H-1 terpenuhi: ${Math.round(diffMinutes / 60)} jam sebelum sesi terapi besok di WITA.`,
    };
  }

  return {
    eligible: false,
    action: 'CANCEL',
    reason: `Tipe pemicu "${triggerType}" tidak dikenali.`,
  };
}
