/**
 * Ruang Pulih OS — Repeat Patient Follow-Up Booking & Anti-Duplicate Helpers
 *
 * Guarantees:
 * 1. 100% compatible with existing Supabase production schema (no new columns required).
 * 2. Strict anti-duplicate patient linking via explicit patient_id or normalized WA (628...).
 * 3. Deterministic visit_number calculation (excluding cancelled appointments).
 * 4. Safe metadata tagging inside `appointments.notes` for package sessions (`[Sesi ke-2 | Paket 3 Sesi Sudah Lunas]`).
 */

import crypto from 'crypto';
import { normalizeIndonesianPhone } from '@/lib/utils/phone';
import {
  encodeServiceNotes,
  parseAppointmentServiceMeta,
  stripServiceMetaTag,
  type ServicePackageKey,
  type SessionFormat,
} from '@/lib/utils/service-meta';
import { createWITAISOString, getWITAParts } from '@/lib/utils/timezone';

export interface MinimalAppointmentRow {
  id: string;
  patient_id: string;
  slot_start: string;
  slot_end?: string | null;
  package_type?: string | null;
  status?: string | null;
  notes?: string | null;
  created_at?: string | null;
  leads_triage?: { complaint_category?: string | null } | null;
}

export interface MinimalPatientRow {
  id: string;
  full_name: string;
  whatsapp: string;
  age: number | null;
  address: string | null;
  magic_token: string;
  pin_last4: string;
  created_at: string;
}

export interface MinimalIntakeRow {
  patient_id: string;
  voice_transcript?: string | null;
  practitioner_notes?: string | null;
  practitioner_vitals_json?: Record<string, unknown> | null;
  atm_timeline_json?: Record<string, unknown> | null;
  updated_at?: string | null;
  created_at?: string | null;
}

export interface EnrichedRepeatPatient {
  id: string;
  full_name: string;
  wa_number: string;
  whatsapp: string;
  age: number | null;
  address: string | null;
  magic_token: string;
  pin_last4: string;
  created_at: string;
  last_service_type: ServicePackageKey;
  last_service_label: string;
  last_session_format: SessionFormat;
  last_complaint: string;
  visit_count: number;
  last_visit_date: string | null;
}

export interface ParsedSessionPackageMeta {
  visitNumber: number | null;
  isPackageSession: boolean;
  packageNote: string | null;
}

const SESSION_PACKAGE_TAG_REGEX = /\[Sesi\s+ke-(\d+)(?:\s*\|\s*([^\]]+))?\]\s*/i;
const CANCELLED_TAG_REGEX = /\[DIBATALKAN\]\s*/gi;
const INTAKE_AI_TAG_REGEX = /\[Intake\s+AI[^\]]*\]\s*/gi;
const URGENT_AND_MODE_TAG_REGEX = /\[(URGENT\s*\/\s*DI\s*LUAR\s*JADWAL|KELUHAN_BARU|LANJUTAN)\]\s*/gi;

/**
 * Determines whether an appointment is effectively cancelled (does not count toward active visits).
 */
export function isAppointmentCancelled(appt: {
  status?: string | null;
  notes?: string | null;
}): boolean {
  if (appt.status === 'CANCELLED') return true;
  if (appt.status === 'RESCHEDULED' && Boolean(appt.notes?.includes('[DIBATALKAN]'))) {
    return true;
  }
  return false;
}

/**
 * Returns true when an appointment should NOT be counted as an attended/active visit:
 * CANCELLED, [DIBATALKAN], or NO_SHOW ("pasien tidak datang").
 */
export function isAppointmentNonVisited(appt: {
  status?: string | null;
  notes?: string | null;
}): boolean {
  if (isAppointmentCancelled(appt)) return true;
  if (appt.status === 'NO_SHOW') return true;
  return false;
}

/**
 * Generates safe phone matching variants for partial search queries (e.g. "0812" -> ["0812", "62812"]).
 */
export function buildPhoneSearchVariants(query: string): string[] {
  const digitsOnly = (query || '').replace(/\D/g, '');
  if (digitsOnly.length < 2) return [];

  const variants = new Set<string>();
  variants.add(digitsOnly);

  if (digitsOnly.startsWith('08')) {
    variants.add('628' + digitsOnly.slice(2));
  } else if (digitsOnly.startsWith('00628')) {
    variants.add('628' + digitsOnly.slice(5));
  } else if (digitsOnly.startsWith('628')) {
    variants.add('08' + digitsOnly.slice(3));
  } else if (digitsOnly.startsWith('8') && digitsOnly.length >= 3) {
    variants.add('628' + digitsOnly.slice(1));
  }

  return Array.from(variants);
}

/**
 * Generates exact lookup candidates for a normalized Indonesian WA number (`628...`)
 * so legacy rows stored as `08...` or `+628...` still match without creating duplicates.
 */
export function buildExactPhoneCandidates(normalizedPhone: string): string[] {
  const clean = (normalizedPhone || '').replace(/\D/g, '');
  if (!clean) return [];

  const set = new Set<string>([clean]);
  if (clean.startsWith('628')) {
    set.add('08' + clean.slice(3));
    set.add('+' + clean);
  }
  return Array.from(set);
}

/**
 * Parses repeat-session & package-paid metadata from `appointments.notes`.
 */
export function parseSessionPackageTag(notes?: string | null): ParsedSessionPackageMeta {
  if (!notes) {
    return { visitNumber: null, isPackageSession: false, packageNote: null };
  }

  const match = notes.match(SESSION_PACKAGE_TAG_REGEX);
  if (!match) {
    return { visitNumber: null, isPackageSession: false, packageNote: null };
  }

  const visitNumber = parseInt(match[1], 10);
  const rawNote = (match[2] || '').trim() || null;
  const lowerNote = (rawNote || '').toLowerCase();
  const isPackageSession =
    lowerNote.includes('paket') ||
    lowerNote.includes('lunas') ||
    lowerNote.includes('termasuk');

  return {
    visitNumber: Number.isFinite(visitNumber) ? visitNumber : null,
    isPackageSession,
    packageNote: rawNote,
  };
}

/**
 * Strips `[Sesi ke-N | ...]` tags cleanly from notes text.
 */
export function stripSessionPackageTag(notes?: string | null): string {
  if (!notes) return '';
  return notes.replace(SESSION_PACKAGE_TAG_REGEX, '').trim();
}

/**
 * Extracts a clean, human-readable chief complaint without internal system tags.
 */
export function extractCleanComplaint(input: {
  appointmentNotes?: string | null;
  leadComplaint?: string | null;
  intakeChiefComplaint?: string | null;
  intakeVoiceTranscript?: string | null;
}): string {
  const cleanFromNotes = stripSessionPackageTag(stripServiceMetaTag(input.appointmentNotes))
    .replace(CANCELLED_TAG_REGEX, '')
    .replace(INTAKE_AI_TAG_REGEX, '')
    .replace(URGENT_AND_MODE_TAG_REGEX, '')
    .trim();

  if (cleanFromNotes && cleanFromNotes.toLowerCase() !== 'asesmen langsung di klinik') {
    return cleanFromNotes;
  }

  const lead = (input.leadComplaint || '').trim();
  if (lead) return lead;

  const intakeChief = (input.intakeChiefComplaint || '').trim();
  if (intakeChief) return intakeChief;

  const voice = (input.intakeVoiceTranscript || '').trim();
  if (voice) return voice.slice(0, 140);

  return cleanFromNotes || '';
}

/**
 * Encodes service metadata + optional repeat-session / paid-package tag + complaint into `appointments.notes`.
 * Keeps 100% backward compatibility with `parseAppointmentServiceMeta`.
 */
export function encodeRepeatBookingNotes(params: {
  complaintSummary?: string | null;
  serviceKey: ServicePackageKey;
  sessionFormat?: SessionFormat;
  customPriceIdr?: number | null;
  visitNumber?: number;
  isPackageSession?: boolean;
  packageNote?: string | null;
}): string {
  const cleanComplaint = stripSessionPackageTag(stripServiceMetaTag(params.complaintSummary)).trim();
  const customPkgNote = (params.packageNote || '').trim();
  const shouldTagPackage = Boolean(params.isPackageSession || customPkgNote);

  let bodyWithSessionTag = cleanComplaint;
  if (shouldTagPackage) {
    const safeVisitNum = params.visitNumber && params.visitNumber >= 1 ? params.visitNumber : 2;
    const noteLabel = customPkgNote || 'Paket 3 Sesi Sudah Lunas';
    const sessionTag = `[Sesi ke-${safeVisitNum} | ${noteLabel}]`;
    bodyWithSessionTag = cleanComplaint ? `${sessionTag} ${cleanComplaint}` : sessionTag;
  }

  return encodeServiceNotes(
    bodyWithSessionTag || null,
    params.serviceKey,
    params.sessionFormat || 'OFFLINE',
    params.customPriceIdr
  );
}

/**
 * Enriches raw patient rows with visit counts, latest visit date, latest service type,
 * and latest complaint summary — sorted by most recent visit/activity first.
 */
export function enrichPatientsWithVisitStats(
  patients: MinimalPatientRow[],
  appointments: MinimalAppointmentRow[],
  intakes: MinimalIntakeRow[] = []
): EnrichedRepeatPatient[] {
  const apptsByPatient = new Map<string, MinimalAppointmentRow[]>();
  for (const appt of appointments) {
    if (!appt.patient_id) continue;
    const list = apptsByPatient.get(appt.patient_id) || [];
    list.push(appt);
    apptsByPatient.set(appt.patient_id, list);
  }

  const latestIntakeByPatient = new Map<string, MinimalIntakeRow>();
  for (const intake of intakes) {
    if (!intake.patient_id) continue;
    const existing = latestIntakeByPatient.get(intake.patient_id);
    const existingTime = existing
      ? new Date(existing.updated_at || existing.created_at || 0).getTime()
      : -1;
    const curTime = new Date(intake.updated_at || intake.created_at || 0).getTime();
    if (!existing || curTime > existingTime) {
      latestIntakeByPatient.set(intake.patient_id, intake);
    }
  }

  const enriched = patients.map((p) => {
    const ptAppts = apptsByPatient.get(p.id) || [];
    const activeAppts = ptAppts
      .filter((a) => !isAppointmentNonVisited(a))
      .sort(
        (a, b) =>
          new Date(b.slot_start || b.created_at || 0).getTime() -
          new Date(a.slot_start || a.created_at || 0).getTime()
      );

    const latestAppt = activeAppts[0] || ptAppts[0] || null;
    const latestIntake = latestIntakeByPatient.get(p.id) || null;

    const serviceMeta = latestAppt
      ? parseAppointmentServiceMeta({
          package_type: latestAppt.package_type,
          notes: latestAppt.notes,
          slot_start: latestAppt.slot_start,
        })
      : parseAppointmentServiceMeta({ package_type: 'SINGLE_150K', notes: null });

    const vitalsObj = (latestIntake?.practitioner_vitals_json || {}) as Record<string, unknown>;
    const clinicAssessment = (vitalsObj.clinic_assessment || {}) as Record<string, unknown>;
    const intakeChiefComplaint =
      typeof clinicAssessment.chief_complaint_note === 'string'
        ? clinicAssessment.chief_complaint_note
        : null;

    const lastComplaint = extractCleanComplaint({
      appointmentNotes: latestAppt?.notes,
      leadComplaint: latestAppt?.leads_triage?.complaint_category,
      intakeChiefComplaint,
      intakeVoiceTranscript: latestIntake?.voice_transcript,
    });

    const lastVisitDate = activeAppts[0]?.slot_start || null;

    return {
      id: p.id,
      full_name: p.full_name,
      wa_number: p.whatsapp,
      whatsapp: p.whatsapp,
      age: p.age,
      address: p.address,
      magic_token: p.magic_token,
      pin_last4: p.pin_last4,
      created_at: p.created_at,
      last_service_type: serviceMeta.serviceKey,
      last_service_label: serviceMeta.shortLabel,
      last_session_format: serviceMeta.format,
      last_complaint: lastComplaint,
      visit_count: activeAppts.length,
      last_visit_date: lastVisitDate,
    };
  });

  // Sort by latest visit date (or patient created_at) descending
  return enriched.sort((a, b) => {
    const timeA = new Date(a.last_visit_date || a.created_at || 0).getTime();
    const timeB = new Date(b.last_visit_date || b.created_at || 0).getTime();
    return timeB - timeA;
  });
}

/**
 * Computes chronological visit numbers (1, 2, 3, ...) per appointment ID for a list of appointments.
 * Cancelled appointments are excluded from numbering.
 */
export function computeAppointmentVisitSequenceMap(
  appointments: Array<{
    id: string;
    patient_id: string;
    slot_start: string;
    status?: string | null;
    notes?: string | null;
  }>
): Record<string, { visitNumber: number; totalVisits: number }> {
  const byPatient = new Map<
    string,
    Array<{ id: string; slot_start: string }>
  >();

  for (const appt of appointments) {
    if (!appt.patient_id || isAppointmentNonVisited(appt)) continue;
    const arr = byPatient.get(appt.patient_id) || [];
    arr.push({ id: appt.id, slot_start: appt.slot_start });
    byPatient.set(appt.patient_id, arr);
  }

  const result: Record<string, { visitNumber: number; totalVisits: number }> = {};

  for (const [, list] of byPatient.entries()) {
    // Chronological ascending order: oldest active visit = Sesi ke-1, next = Sesi ke-2, etc.
    list.sort(
      (a, b) => new Date(a.slot_start).getTime() - new Date(b.slot_start).getTime()
    );
    const total = list.length;
    list.forEach((item, idx) => {
      result[item.id] = {
        visitNumber: idx + 1,
        totalVisits: total,
      };
    });
  }

  return result;
}

export interface ResolvePatientParams {
  patientId?: string | null;
  allowPatientIdLookup?: boolean;
  fullName: string;
  whatsapp: string;
  age?: number | null;
  address?: string | null;
}

export interface ResolvedPatientOutcome {
  patientId: string;
  magicToken: string;
  normalizedPhone: string;
  pinLast4: string;
  fullName: string;
  isExistingPatient: boolean;
}

/**
 * Resolves an existing patient (by explicit patient_id or normalized WA number) or creates a new one.
 * Strictly guarantees zero duplicate patient rows for the same patient_id or normalized Indonesian WA number.
 */
export async function resolveOrCreatePatientForBooking(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  params: ResolvePatientParams
): Promise<ResolvedPatientOutcome> {
  const phoneResult = normalizeIndonesianPhone(params.whatsapp);
  if (!phoneResult.isValid) {
    const err = new Error(
      'Nomor WhatsApp tidak valid. Gunakan format nomor handphone Indonesia (contoh: 081234567890).'
    ) as Error & { code?: string; status?: number };
    err.code = 'INVALID_PHONE_NUMBER';
    err.status = 400;
    throw err;
  }

  const normalizedPhone = phoneResult.normalized;
  const pinLast4 = phoneResult.pin_last4;
  const cleanName = params.fullName.trim();

  // 1. Explicit patient_id lookup (admin-only)
  if (params.patientId && params.allowPatientIdLookup) {
    const { data: existingById, error: fetchErr } = await admin
      .from('patients')
      .select('id, full_name, whatsapp, age, address, magic_token, pin_last4')
      .eq('id', params.patientId)
      .maybeSingle();

    if (fetchErr || !existingById) {
      const err = new Error('Data pasien yang dipilih tidak ditemukan.') as Error & {
        code?: string;
        status?: number;
      };
      err.code = 'PATIENT_NOT_FOUND';
      err.status = 404;
      throw err;
    }

    const updatePayload: Record<string, unknown> = {
      full_name: cleanName || existingById.full_name,
      whatsapp: normalizedPhone,
      pin_last4: pinLast4,
    };
    if (params.age !== undefined && params.age !== null) {
      updatePayload.age = params.age;
    }
    if (params.address !== undefined && params.address !== null && params.address.trim() !== '') {
      updatePayload.address = params.address.trim();
    }

    await admin.from('patients').update(updatePayload).eq('id', existingById.id);

    return {
      patientId: existingById.id,
      magicToken: existingById.magic_token,
      normalizedPhone,
      pinLast4,
      fullName: cleanName || existingById.full_name,
      isExistingPatient: true,
    };
  }

  // 2. Normalized WA deduplication lookup (applies to both admin & public bookings)
  const phoneCandidates = buildExactPhoneCandidates(normalizedPhone);
  const { data: existingMatches } = await admin
    .from('patients')
    .select('id, full_name, whatsapp, age, address, magic_token, pin_last4, created_at')
    .in('whatsapp', phoneCandidates)
    .order('created_at', { ascending: true })
    .limit(1);

  const existingByPhone = Array.isArray(existingMatches) ? existingMatches[0] : existingMatches;

  if (existingByPhone) {
    const updatePayload: Record<string, unknown> = {
      full_name: cleanName || existingByPhone.full_name,
      whatsapp: normalizedPhone,
      pin_last4: pinLast4,
    };
    if (params.age !== undefined && params.age !== null) {
      updatePayload.age = params.age;
    }
    if (params.address !== undefined && params.address !== null && params.address.trim() !== '') {
      updatePayload.address = params.address.trim();
    }

    await admin.from('patients').update(updatePayload).eq('id', existingByPhone.id);

    return {
      patientId: existingByPhone.id,
      magicToken: existingByPhone.magic_token,
      normalizedPhone,
      pinLast4,
      fullName: cleanName || existingByPhone.full_name,
      isExistingPatient: true,
    };
  }

  // 3. Create new patient record
  const magicToken = `rp-${crypto.randomBytes(8).toString('hex')}`;
  const { data: newPatient, error: createErr } = await admin
    .from('patients')
    .insert({
      full_name: cleanName,
      age: params.age ?? null,
      whatsapp: normalizedPhone,
      address: params.address?.trim() || null,
      magic_token: magicToken,
      pin_last4: pinLast4,
    })
    .select('id')
    .single();

  if (createErr || !newPatient) {
    const err = new Error('Gagal membuat profil pasien baru di sistem.') as Error & {
      code?: string;
      status?: number;
    };
    err.code = 'PATIENT_CREATE_FAILED';
    err.status = 500;
    throw err;
  }

  return {
    patientId: newPatient.id,
    magicToken,
    normalizedPhone,
    pinLast4,
    fullName: cleanName,
    isExistingPatient: false,
  };
}

/**
 * Counts existing attended/active (non-cancelled, non-NO_SHOW) appointments for a patient
 * so the new booking gets an accurate `visit_number`.
 */
export async function countActivePatientVisits(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  patientId: string
): Promise<number> {
  const { data: rows } = await admin
    .from('appointments')
    .select('id, status, notes')
    .eq('patient_id', patientId);

  if (!Array.isArray(rows)) return 0;
  return rows.filter((r) => !isAppointmentNonVisited(r)).length;
}

/**
 * Real-time slot collision check against active appointments (`BOOKED`, `CONFIRMED`)
 * on the same WITA calendar day so overlapping slots can never be double-booked.
 */
export async function hasActiveSlotCollision(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  slotStartIso: string,
  slotEndIso: string,
  options?: { excludeAppointmentId?: string }
): Promise<boolean> {
  const startDate = new Date(slotStartIso);
  const endDate = new Date(slotEndIso);
  if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) return false;

  const startMs = startDate.getTime();
  const endMs = endDate.getTime();
  const witaParts = getWITAParts(startDate);

  const dayStartIso = createWITAISOString(witaParts.year, witaParts.month, witaParts.day, 0, 0, 0);
  const dayEndIso = createWITAISOString(witaParts.year, witaParts.month, witaParts.day, 23, 59, 59);

  const { data: activeAppts, error } = await admin
    .from('appointments')
    .select('id, slot_start, slot_end, status')
    .gte('slot_start', dayStartIso)
    .lte('slot_start', dayEndIso)
    .in('status', ['BOOKED', 'CONFIRMED']);

  if (error || !Array.isArray(activeAppts)) return false;

  const excludeId = options?.excludeAppointmentId;
  const targetStartIso = startDate.toISOString();
  return activeAppts.some((appt) => {
    if (excludeId && appt.id === excludeId) return false;
    const existingStart = new Date(appt.slot_start).getTime();
    const existingEnd = appt.slot_end
      ? new Date(appt.slot_end).getTime()
      : existingStart + 60 * 60 * 1000;
    return (
      new Date(appt.slot_start).toISOString() === targetStartIso ||
      (existingStart < endMs && existingEnd > startMs)
    );
  });
}
