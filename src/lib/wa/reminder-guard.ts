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
 * 1. Rem Status: Active scheduled statuses ('BOOKED', 'CONFIRMED', 'PENDING', 'SCHEDULED')
 *    can receive pre-visit reminders. Any 'COMPLETED', 'CHECKED_IN', 'CANCELLED', 'NO_SHOW',
 *    or 'RESCHEDULED' must be cancelled immediately.
 * 2. Rem Waktu Lewat (Anti-Late Send):
 *    If diffMinutes <= 30 (30 min or less before session, or session started/passed),
 *    MUST CANCEL immediately — NEVER SEND.
 * 3. Anti-Duplikat (Idempotency):
 *    If hasPriorSent is true for this appointment and trigger_type, CANCEL.
 * 4. Jendela Presisi WITA:
 *    - H_MINUS_2H: Safe window of 60 to 165 minutes before slot_start.
 *      If > 165 min -> DEFER (not ready yet).
 *      If < 60 min -> CANCEL (window missed, do not send late).
 *    - H_MINUS_1: Sent on H-1 evening WITA (16:00–21:59 WITA, 12 to 30 hours before session).
 *      If booked on Hari-H (same day) -> CANCEL.
 *      If diffMinutes < 12 hours (morning of session / too late) -> CANCEL.
 *      If sleep hours (22:00–05:59 WITA) or before 16:00 WITA -> DEFER.
 *      If diffMinutes > 30 hours -> DEFER.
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
        const normalizedStatus = String(appointment.status || '').toUpperCase().trim();
        if (normalizedStatus === 'CANCELLED' || normalizedStatus === 'NO_SHOW') {
          return {
            eligible: false,
            action: 'CANCEL',
            reason: `Appointment berstatus ${normalizedStatus}. Konfirmasi booking dibatalkan.`,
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
      const normalizedStatus = appointment ? String(appointment.status || '').toUpperCase().trim() : '';
      if (appointment && normalizedStatus !== 'COMPLETED') {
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
  const normalizedStatus = String(appointment.status || '').toUpperCase().trim();
  const blockedStatuses = new Set([
    'COMPLETED',
    'CHECKED_IN',
    'CANCELLED',
    'NO_SHOW',
    'RESCHEDULED',
  ]);
  const activeStatuses = new Set(['BOOKED', 'CONFIRMED', 'PENDING', 'SCHEDULED']);

  if (blockedStatuses.has(normalizedStatus) || !activeStatuses.has(normalizedStatus)) {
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
  // If session starts in <= 30 minutes, or already started/passed, NEVER SEND.
  if (diffMinutes <= 30) {
    return {
      eligible: false,
      action: 'CANCEL',
      diffMinutes,
      reason: `Rem Waktu Lewat: Sesi dimulai dalam ${Math.round(diffMinutes)} menit (<= 30 menit) atau jadwal sudah lewat. WAJIB SKIP / CANCEL agar pasien tidak terganggu.`,
    };
  }

  // 5. JENDELA PENGIRIMAN: H_MINUS_2H
  if (triggerType === 'H_MINUS_2H') {
    // Window rule: 60 to 165 minutes before session (tolerates minor cron drift while blocking <= 30m or too early)
    if (diffMinutes > 165) {
      return {
        eligible: false,
        action: 'DEFER',
        diffMinutes,
        reason: `Belum masuk jendela H-2 jam (masih ${Math.round(diffMinutes)} menit sebelum sesi; jendela valid: 60-165 menit). Ditunda ke siklus berikutnya.`,
      };
    }

    if (diffMinutes < 60) {
      return {
        eligible: false,
        action: 'CANCEL',
        diffMinutes,
        reason: `Jendela pengiriman H-2 jam telah terlewat (tersisa ${Math.round(diffMinutes)} menit < 60 menit). Dibatalkan agar tidak mengirim telat ke pasien.`,
      };
    }

    // Within [60, 165] minutes
    return {
      eligible: true,
      action: 'SEND',
      diffMinutes,
      reason: `Presisi H-2 jam terpenuhi: ${Math.round(diffMinutes)} menit sebelum sesi terapi (jendela: 60-165 menit).`,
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

    // Rule C: Expiration check: Less than 12 hours before session
    if (diffMinutes < 12 * 60) {
      return {
        eligible: false,
        action: 'CANCEL',
        diffMinutes,
        reason: `Jendela H-1 telah lewat (tersisa ${Math.round(diffMinutes / 60)} jam menuju sesi, kurang dari batas 12 jam). Dibatalkan.`,
      };
    }

    // Rule D: Too early check: More than 30 hours before session
    if (diffMinutes > 30 * 60) {
      return {
        eligible: false,
        action: 'DEFER',
        diffMinutes,
        reason: `Belum masuk jendela H-1 (masih ${Math.round(diffMinutes / 60)} jam sebelum sesi; jendela valid: 12-30 jam). Ditunda ke siklus berikutnya.`,
      };
    }

    // Rule E: Sleep hours & daytime guard in WITA (only send H-1 in afternoon/evening 16:00-21:59 WITA)
    if (nowParts.hour >= 22 || nowParts.hour < 6) {
      return {
        eligible: false,
        action: 'DEFER',
        diffMinutes,
        reason: `Jam tidur malam WITA (${String(nowParts.hour).padStart(2, '0')}:${String(nowParts.minute).padStart(2, '0')} WITA). Reminder H-1 ditunda agar tidak mengganggu istirahat pasien.`,
      };
    }

    if (nowParts.hour < 16) {
      return {
        eligible: false,
        action: 'DEFER',
        diffMinutes,
        reason: `Belum masuk jendela sore/malam H-1 (saat ini pukul ${String(nowParts.hour).padStart(2, '0')}:${String(nowParts.minute).padStart(2, '0')} WITA; target: 16:00-21:59 WITA). Ditunda.`,
      };
    }

    // Eligible H-1 window: 12 to 30 hours before session, and 16:00-21:59 WITA on day before session
    return {
      eligible: true,
      action: 'SEND',
      diffMinutes,
      reason: `Presisi H-1 terpenuhi: ${Math.round(diffMinutes / 60)} jam sebelum sesi terapi besok di WITA (pukul ${String(nowParts.hour).padStart(2, '0')}:${String(nowParts.minute).padStart(2, '0')} WITA).`,
    };
  }

  return {
    eligible: false,
    action: 'CANCEL',
    reason: `Tipe pemicu "${triggerType}" tidak dikenali.`,
  };
}
