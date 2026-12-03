/**
 * Ruang Pulih OS — Shared Public Clinic WhatsApp & Contact Configuration
 * Separates public clinic receptionist/bot number (default: 081929775939)
 * from internal practitioner escalation number (PRACTITIONER_WA_NUMBER, server-only).
 */

import { normalizeIndonesianPhone } from '@/lib/utils/phone';

const DEFAULT_CLINIC_WA = '6281929775939';

function resolveClinicWaNumber(): string {
  const raw = process.env.NEXT_PUBLIC_CLINIC_WA_NUMBER;
  if (!raw || raw.trim() === '') return DEFAULT_CLINIC_WA;
  const normalized = normalizeIndonesianPhone(raw);
  return normalized.isValid ? normalized.normalized : DEFAULT_CLINIC_WA;
}

export const CLINIC_WA_NUMBER = resolveClinicWaNumber();

/**
 * Format 6281929775939 -> "0819-2977-5939" for clean UI display
 */
export function formatLocalWaDisplay(waNumber: string = CLINIC_WA_NUMBER): string {
  const local = waNumber.startsWith('62') ? `0${waNumber.slice(2)}` : waNumber;
  if (local.length === 12) {
    return `${local.slice(0, 4)}-${local.slice(4, 8)}-${local.slice(8)}`;
  }
  if (local.length === 11) {
    return `${local.slice(0, 4)}-${local.slice(4, 8)}-${local.slice(8)}`;
  }
  if (local.length === 10) {
    return `${local.slice(0, 4)}-${local.slice(4, 7)}-${local.slice(7)}`;
  }
  return local;
}

export function formatLocalWaCompact(waNumber: string = CLINIC_WA_NUMBER): string {
  return waNumber.startsWith('62') ? `0${waNumber.slice(2)}` : waNumber;
}

export const CLINIC_WA_DISPLAY = formatLocalWaDisplay(CLINIC_WA_NUMBER);
export const CLINIC_WA_DISPLAY_COMPACT = formatLocalWaCompact(CLINIC_WA_NUMBER);

export function buildClinicWaUrl(message?: string): string {
  const base = `https://wa.me/${CLINIC_WA_NUMBER}`;
  if (!message) return base;
  return `${base}?text=${encodeURIComponent(message)}`;
}
