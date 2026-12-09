/**
 * Ruang Pulih OS V3 — Urgent / Out-of-Schedule Admin Booking Helpers
 *
 * Strictly for authenticated `/admin` endpoints ONLY (NEVER exposed on public `/api/appointments/book`).
 * Zero SQL migration required: encodes `[URGENT / DI LUAR JADWAL]` and complaint mode cleanly in `appointments.notes`.
 */

import { createWITAISOString, getWITAParts } from '@/lib/utils/timezone';

export const URGENT_NOTE_TAG = '[URGENT / DI LUAR JADWAL]';
export const COMPLAINT_MODE_NEW_TAG = '[KELUHAN_BARU]';
export const COMPLAINT_MODE_FOLLOWUP_TAG = '[LANJUTAN]';

export type VisitComplaintMode = 'keluhan_baru' | 'lanjutan';

const URGENT_TAG_REGEX = /\[URGENT\s*\/\s*DI\s*LUAR\s*JADWAL\]\s*/gi;
const COMPLAINT_MODE_TAG_REGEX = /\[(KELUHAN_BARU|LANJUTAN)\]\s*/gi;

export function isUrgentAppointmentNotes(notes?: string | null): boolean {
  if (!notes) return false;
  return /\[URGENT\s*\/\s*DI\s*LUAR\s*JADWAL\]/i.test(notes);
}

export function parseComplaintModeFromNotes(notes?: string | null): VisitComplaintMode | null {
  if (!notes) return null;
  if (/\[KELUHAN_BARU\]/i.test(notes)) return 'keluhan_baru';
  if (/\[LANJUTAN\]/i.test(notes)) return 'lanjutan';
  return null;
}

export function stripUrgentAndComplaintModeTags(notes?: string | null): string {
  if (!notes) return '';
  return notes
    .replace(URGENT_TAG_REGEX, '')
    .replace(COMPLAINT_MODE_TAG_REGEX, '')
    .trim();
}

export function encodeUrgentAndComplaintModeNotes(
  baseNotes: string,
  options: {
    isUrgentOverride?: boolean;
    complaintMode?: VisitComplaintMode | null;
  }
): string {
  const cleaned = stripUrgentAndComplaintModeTags(baseNotes);
  const prefixes: string[] = [];

  if (options.isUrgentOverride) {
    prefixes.push(URGENT_NOTE_TAG);
  }
  if (options.complaintMode === 'keluhan_baru') {
    prefixes.push(COMPLAINT_MODE_NEW_TAG);
  } else if (options.complaintMode === 'lanjutan') {
    prefixes.push(COMPLAINT_MODE_FOLLOWUP_TAG);
  }

  if (prefixes.length === 0) return cleaned;
  return cleaned ? `${prefixes.join(' ')} ${cleaned}` : prefixes.join(' ');
}

/**
 * Validates and constructs an exact WITA (+08:00) timestamp for Urgent / Out-of-Schedule bookings.
 * Allows any valid YYYY-MM-DD date (today, backdate past, or future) and any valid HH:mm time (00:00–23:59).
 */
export function resolveUrgentWitaTimestamp(params: {
  customDateWita?: string | null;
  customTimeWita?: string | null;
  fallbackSlotStart?: string | null;
}): { ok: true; slotStartIso: string; slotStartDate: Date } | { ok: false; error: string } {
  const rawTime = (params.customTimeWita || '').trim();
  const timeMatch = rawTime.match(/^(\d{2}):(\d{2})$/);
  if (!timeMatch) {
    return {
      ok: false,
      error: 'Format jam WITA tidak valid. Gunakan format HH:mm (contoh: 07:15 atau 20:45).',
    };
  }

  const hour = parseInt(timeMatch[1], 10);
  const minute = parseInt(timeMatch[2], 10);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return {
      ok: false,
      error: 'Jam WITA harus berada di rentang 00:00 hingga 23:59.',
    };
  }

  let dateYmd = (params.customDateWita || '').trim();
  if (!dateYmd && params.fallbackSlotStart) {
    const fallbackMatch = params.fallbackSlotStart.trim().match(/^(\d{4}-\d{2}-\d{2})/);
    if (fallbackMatch) {
      dateYmd = fallbackMatch[1];
    } else {
      const parsed = new Date(params.fallbackSlotStart);
      if (!isNaN(parsed.getTime())) {
        const wita = getWITAParts(parsed);
        dateYmd = `${wita.year}-${String(wita.month).padStart(2, '0')}-${String(wita.day).padStart(2, '0')}`;
      }
    }
  }

  if (!dateYmd) {
    const nowWita = getWITAParts(new Date());
    dateYmd = `${nowWita.year}-${String(nowWita.month).padStart(2, '0')}-${String(nowWita.day).padStart(2, '0')}`;
  }

  const dateMatch = dateYmd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!dateMatch) {
    return {
      ok: false,
      error: 'Format tanggal WITA tidak valid. Gunakan format YYYY-MM-DD.',
    };
  }

  const year = parseInt(dateMatch[1], 10);
  const month = parseInt(dateMatch[2], 10);
  const day = parseInt(dateMatch[3], 10);

  // Verify calendar date validity (e.g., reject 2026-02-31)
  const checkUtc = new Date(Date.UTC(year, month - 1, day));
  if (
    checkUtc.getUTCFullYear() !== year ||
    checkUtc.getUTCMonth() + 1 !== month ||
    checkUtc.getUTCDate() !== day
  ) {
    return {
      ok: false,
      error: 'Tanggal kalender tidak valid.',
    };
  }

  const slotStartIso = createWITAISOString(year, month, day, hour, minute, 0);
  const slotStartDate = new Date(slotStartIso);
  if (isNaN(slotStartDate.getTime())) {
    return {
      ok: false,
      error: 'Gagal membentuk timestamp WITA yang valid.',
    };
  }

  return { ok: true, slotStartIso, slotStartDate };
}

/**
 * Returns current WITA date (`YYYY-MM-DD`) and time (`HH:mm`) for 1-click "Sekarang (WITA)" button.
 */
export function getCurrentWitaDateAndTime(now: Date = new Date()): {
  dateYmd: string;
  timeHm: string;
} {
  const parts = getWITAParts(now);
  return {
    dateYmd: `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`,
    timeHm: `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`,
  };
}
