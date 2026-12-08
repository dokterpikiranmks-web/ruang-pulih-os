/**
 * Ruang Pulih OS V3 — Dual-Clinic Domain Isolation Service
 *
 * Isolates:
 * - Klinik Totok Saraf & Metabolik (`totok_saraf` -> `ts_patients` / `ts_encounters`, MRN `RM-TS-YYYY-NNNN`)
 * - Klinik Hipnoterapi Klinis (`hipnoterapi` -> `hp_patients` / `hp_encounters`, MRN `RM-HP-YYYY-NNNN`)
 *
 * GUARANTEES:
 * 1. Zero Data Loss & 100% Backward Compatible: gracefully degrades if migration 008 is not yet applied.
 * 2. Strict Cross-Domain Isolation: crossReferPatient ONLY copies { full_name, wa_number, age, gender }.
 *    Clinical notes, medical history, VAKOG, safe place, trauma, and AI outputs are NEVER copied across domains.
 */

import { normalizeIndonesianPhone } from '@/lib/utils/phone';
import {
  isHipnoterapiSlotTime,
  parseAppointmentServiceMeta,
} from '@/lib/utils/service-meta';
import { buildExactPhoneCandidates } from '@/lib/appointments/repeat-booking';
import { getWITAParts } from '@/lib/utils/timezone';
import type { ClinicDomain } from '@/types/database';

export type { ClinicDomain };

export interface DomainResolutionInput {
  clinicDomain?: string | null;
  serviceType?: string | null;
  serviceKey?: string | null;
  packageType?: string | null;
  notes?: string | null;
  slotStart?: string | Date | null;
}

export interface DomainPatientBasicRecord {
  id: string;
  mrn: string;
  legacy_patient_id: string | null;
  full_name: string;
  wa_number: string;
  age: number | null;
  gender: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface EnsureDomainPatientParams {
  domain: ClinicDomain;
  legacyPatientId?: string | null;
  fullName: string;
  waNumber: string;
  age?: number | null;
  gender?: string | null;
}

export interface EnsureDomainPatientResult {
  ready: boolean;
  migrationRequired: boolean;
  created: boolean;
  domain: ClinicDomain;
  patient: DomainPatientBasicRecord | null;
  warning?: string;
}

export interface IsolatedReferralIdentityPayload {
  full_name: string;
  wa_number: string;
  age: number | null;
  gender: string | null;
  legacy_patient_id: string | null;
}

export interface CrossReferPatientParams {
  fromDomain: ClinicDomain;
  fromPatientId: string;
  toDomain: ClinicDomain;
  referralReason?: string | null;
}

export interface CrossReferPatientResult {
  success: boolean;
  migrationRequired?: boolean;
  fromDomain: ClinicDomain;
  toDomain: ClinicDomain;
  fromPatientId: string;
  targetPatient: DomainPatientBasicRecord | null;
  createdNewTargetProfile: boolean;
  referralId: string | null;
  copiedFields: ReadonlyArray<'full_name' | 'wa_number' | 'age' | 'gender'>;
  error?: string;
}

export const ISOLATED_REFERRAL_ALLOWED_FIELDS = [
  'full_name',
  'wa_number',
  'age',
  'gender',
] as const;

export function getClinicDomainLabel(domain: ClinicDomain): string {
  return domain === 'hipnoterapi'
    ? 'Klinik Hipnoterapi Klinis'
    : 'Klinik Totok Saraf & Metabolik';
}

export function getClinicDomainMrnPrefix(domain: ClinicDomain): 'RM-TS' | 'RM-HP' {
  return domain === 'hipnoterapi' ? 'RM-HP' : 'RM-TS';
}

export function getDomainPatientTable(domain: ClinicDomain): 'ts_patients' | 'hp_patients' {
  return domain === 'hipnoterapi' ? 'hp_patients' : 'ts_patients';
}

export function getDomainEncounterTable(domain: ClinicDomain): 'ts_encounters' | 'hp_encounters' {
  return domain === 'hipnoterapi' ? 'hp_encounters' : 'ts_encounters';
}

/**
 * Normalizes a WhatsApp number for storage in `ts_patients.wa_number` / `hp_patients.wa_number`.
 * Always uses E.164 `628...` when valid, or cleaned digits fallback.
 */
export function sanitizeWaForDomain(rawWa: string | null | undefined): string {
  const res = normalizeIndonesianPhone(rawWa || '');
  if (res.isValid) return res.normalized;
  return (rawWa || '').replace(/\D/g, '').trim();
}

/**
 * Formats a sequential Medical Record Number (MRN) strictly per clinic domain.
 * Example:
 *  - totok_saraf, 2026, 1  -> RM-TS-2026-0001
 *  - hipnoterapi, 2026, 12 -> RM-HP-2026-0012
 */
export function formatClinicMrn(
  domain: ClinicDomain,
  year: number,
  sequenceNumber: number
): string {
  const safeYear = Number.isFinite(year) && year >= 2020 ? Math.floor(year) : 2026;
  const safeSeq = Number.isFinite(sequenceNumber) && sequenceNumber >= 1 ? Math.floor(sequenceNumber) : 1;
  const prefix = getClinicDomainMrnPrefix(domain);
  return `${prefix}-${safeYear}-${String(safeSeq).padStart(4, '0')}`;
}

/**
 * Deterministically resolves which clinic domain (`totok_saraf` vs `hipnoterapi`) owns a service/appointment.
 */
export function resolveClinicDomain(
  input: string | DomainResolutionInput | null | undefined
): ClinicDomain {
  if (!input) return 'totok_saraf';

  if (typeof input === 'string') {
    const lower = input.trim().toLowerCase();
    if (
      lower === 'hipnoterapi' ||
      lower.includes('hipno') ||
      lower.includes('konseling') ||
      lower.includes('cht')
    ) {
      return 'hipnoterapi';
    }
    return 'totok_saraf';
  }

  if (input.clinicDomain === 'hipnoterapi' || input.clinicDomain === 'totok_saraf') {
    return input.clinicDomain;
  }

  const combinedServiceText = [
    input.serviceType || '',
    input.serviceKey || '',
    input.packageType || '',
  ]
    .join(' ')
    .toLowerCase();

  if (
    combinedServiceText.includes('hipno') ||
    combinedServiceText.includes('konseling')
  ) {
    return 'hipnoterapi';
  }

  // Reuse existing service-meta parser for backward-compatible notes + slot detection
  const slotStartStr =
    input.slotStart instanceof Date
      ? input.slotStart.toISOString()
      : input.slotStart || null;

  if (input.notes || input.packageType || slotStartStr) {
    const parsed = parseAppointmentServiceMeta({
      package_type: input.packageType || input.serviceType || null,
      notes: input.notes || null,
      slot_start: slotStartStr,
    });
    if (parsed.category === 'HIPNOTERAPI') {
      return 'hipnoterapi';
    }
  }

  if (slotStartStr && isHipnoterapiSlotTime(slotStartStr)) {
    return 'hipnoterapi';
  }

  return 'totok_saraf';
}

/**
 * Detects PostgreSQL / PostgREST errors indicating that V3 migration `008_dual_clinic_v3.sql`
 * has not been executed on the connected Supabase instance yet.
 */
export function isDualClinicTableMissingError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const errObj = error as { code?: string; message?: string; details?: string; hint?: string };
  const code = String(errObj.code || '').toUpperCase();
  const msg = `${errObj.message || ''} ${errObj.details || ''} ${errObj.hint || ''}`.toLowerCase();

  if (code === '42P01' || code === '42703' || code === 'PGRST204' || code === 'PGRST205') {
    return true;
  }

  return (
    msg.includes('does not exist') ||
    msg.includes('could not find the table') ||
    msg.includes('could not find the column') ||
    msg.includes('schema cache') ||
    msg.includes('relation "ts_patients"') ||
    msg.includes('relation "hp_patients"') ||
    msg.includes('relation "clinic_cross_referrals"')
  );
}

/**
 * Pure isolation boundary for cross-clinic referrals.
 * Guarantees ONLY basic demographic identity (Nama, WA, Usia, Gender) + optional legacy link
 * can ever leave a source domain when creating a profile in the target domain.
 */
export function buildIsolatedReferralIdentityPayload(
  sourceRecord: Record<string, unknown>
): IsolatedReferralIdentityPayload {
  const rawName = typeof sourceRecord.full_name === 'string' ? sourceRecord.full_name.trim() : '';
  const rawWa =
    typeof sourceRecord.wa_number === 'string'
      ? sourceRecord.wa_number
      : typeof sourceRecord.whatsapp === 'string'
      ? sourceRecord.whatsapp
      : '';
  const ageVal =
    typeof sourceRecord.age === 'number' && Number.isFinite(sourceRecord.age)
      ? Math.round(sourceRecord.age)
      : null;
  const genderVal =
    typeof sourceRecord.gender === 'string' && sourceRecord.gender.trim()
      ? sourceRecord.gender.trim()
      : null;
  const legacyId =
    typeof sourceRecord.legacy_patient_id === 'string' && sourceRecord.legacy_patient_id.trim()
      ? sourceRecord.legacy_patient_id.trim()
      : null;

  return {
    full_name: rawName || 'Pasien Rujukan',
    wa_number: sanitizeWaForDomain(rawWa),
    age: ageVal,
    gender: genderVal,
    legacy_patient_id: legacyId,
  };
}

/**
 * Generates the next sequential MRN via atomic SQL RPC `generate_clinic_mrn`,
 * with safe fallback scan if the RPC is unavailable in a mock or custom environment.
 */
export async function generateNextClinicMrn(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  domain: ClinicDomain,
  yearOverride?: number
): Promise<string> {
  const year = yearOverride ?? getWITAParts(new Date()).year;

  if (typeof admin?.rpc === 'function') {
    try {
      const { data, error } = await admin.rpc('generate_clinic_mrn', {
        p_domain: domain,
        p_year: year,
      });
      if (!error && typeof data === 'string' && data.startsWith(getClinicDomainMrnPrefix(domain))) {
        return data;
      }
    } catch {
      // Fall through to table-scan fallback
    }
  }

  const table = getDomainPatientTable(domain);
  const prefix = `${getClinicDomainMrnPrefix(domain)}-${year}-`;
  const { data: rows } = await admin
    .from(table)
    .select('mrn')
    .like('mrn', `${prefix}%`);

  let maxSeq = 0;
  for (const row of (rows || []) as Array<{ mrn?: string | null }>) {
    const rawMrn = String(row.mrn || '');
    if (!rawMrn.startsWith(prefix)) continue;
    const seqNum = parseInt(rawMrn.slice(prefix.length), 10);
    if (Number.isFinite(seqNum) && seqNum > maxSeq) {
      maxSeq = seqNum;
    }
  }

  return formatClinicMrn(domain, year, maxSeq + 1);
}

/**
 * Finds or creates a domain-specific patient profile (`ts_patients` or `hp_patients`)
 * with sequential MRN (`RM-TS-YYYY-NNNN` or `RM-HP-YYYY-NNNN`).
 *
 * Fail-safe: if migration `008_dual_clinic_v3.sql` has not been run yet, returns
 * `{ ready: false, migrationRequired: true }` instead of throwing 500.
 */
export async function ensureDomainPatient(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  params: EnsureDomainPatientParams
): Promise<EnsureDomainPatientResult> {
  const table = getDomainPatientTable(params.domain);
  const normalizedWa = sanitizeWaForDomain(params.waNumber);
  const cleanName = (params.fullName || '').trim() || 'Pasien Klinik';

  if (!normalizedWa) {
    return {
      ready: false,
      migrationRequired: false,
      created: false,
      domain: params.domain,
      patient: null,
      warning: 'Nomor WhatsApp kosong/tidak valid untuk sinkronisasi domain.',
    };
  }

  try {
    // 1. Lookup by legacy_patient_id first (if provided)
    if (params.legacyPatientId) {
      const { data: byLegacy, error: legacyErr } = await admin
        .from(table)
        .select('id, mrn, legacy_patient_id, full_name, wa_number, age, gender, created_at, updated_at')
        .eq('legacy_patient_id', params.legacyPatientId)
        .maybeSingle();

      if (legacyErr) {
        if (isDualClinicTableMissingError(legacyErr)) {
          return {
            ready: false,
            migrationRequired: true,
            created: false,
            domain: params.domain,
            patient: null,
          };
        }
        throw legacyErr;
      }

      if (byLegacy) {
        const patch: Record<string, unknown> = {};
        if (!byLegacy.full_name && cleanName) patch.full_name = cleanName;
        if (byLegacy.age === null && params.age !== undefined && params.age !== null) {
          patch.age = params.age;
        }
        if (!byLegacy.gender && params.gender) {
          patch.gender = params.gender;
        }
        if (Object.keys(patch).length > 0) {
          await admin.from(table).update(patch).eq('id', byLegacy.id);
        }
        return {
          ready: true,
          migrationRequired: false,
          created: false,
          domain: params.domain,
          patient: { ...byLegacy, ...patch } as DomainPatientBasicRecord,
        };
      }
    }

    // 2. Lookup by normalized WA (and legacy 08/+62 variants)
    const waCandidates = buildExactPhoneCandidates(normalizedWa);
    const { data: waMatches, error: waErr } = await admin
      .from(table)
      .select('id, mrn, legacy_patient_id, full_name, wa_number, age, gender, created_at, updated_at')
      .in('wa_number', waCandidates.length > 0 ? waCandidates : [normalizedWa])
      .order('created_at', { ascending: true })
      .limit(1);

    if (waErr) {
      if (isDualClinicTableMissingError(waErr)) {
        return {
          ready: false,
          migrationRequired: true,
          created: false,
          domain: params.domain,
          patient: null,
        };
      }
      throw waErr;
    }

    const existingByWa = Array.isArray(waMatches) ? waMatches[0] : waMatches;
    if (existingByWa) {
      const patch: Record<string, unknown> = {};
      if (!existingByWa.legacy_patient_id && params.legacyPatientId) {
        patch.legacy_patient_id = params.legacyPatientId;
      }
      if (existingByWa.wa_number !== normalizedWa) {
        patch.wa_number = normalizedWa;
      }
      if (existingByWa.age === null && params.age !== undefined && params.age !== null) {
        patch.age = params.age;
      }
      if (!existingByWa.gender && params.gender) {
        patch.gender = params.gender;
      }
      if (Object.keys(patch).length > 0) {
        await admin.from(table).update(patch).eq('id', existingByWa.id);
      }

      return {
        ready: true,
        migrationRequired: false,
        created: false,
        domain: params.domain,
        patient: { ...existingByWa, ...patch } as DomainPatientBasicRecord,
      };
    }

    // 3. Create new domain patient with collision-safe sequential MRN
    for (let attempt = 0; attempt < 3; attempt++) {
      const mrn = await generateNextClinicMrn(admin, params.domain);
      const insertPayload = {
        mrn,
        legacy_patient_id: params.legacyPatientId || null,
        full_name: cleanName,
        wa_number: normalizedWa,
        age: params.age ?? null,
        gender: params.gender ?? null,
      };

      const { data: inserted, error: insertErr } = await admin
        .from(table)
        .insert(insertPayload)
        .select('id, mrn, legacy_patient_id, full_name, wa_number, age, gender, created_at, updated_at')
        .single();

      if (!insertErr && inserted) {
        return {
          ready: true,
          migrationRequired: false,
          created: true,
          domain: params.domain,
          patient: inserted as DomainPatientBasicRecord,
        };
      }

      if (isDualClinicTableMissingError(insertErr)) {
        return {
          ready: false,
          migrationRequired: true,
          created: false,
          domain: params.domain,
          patient: null,
        };
      }

      // Unique violation retry (either WA race or MRN race)
      if (insertErr?.code === '23505') {
        const { data: raced } = await admin
          .from(table)
          .select('id, mrn, legacy_patient_id, full_name, wa_number, age, gender, created_at, updated_at')
          .eq('wa_number', normalizedWa)
          .maybeSingle();
        if (raced) {
          return {
            ready: true,
            migrationRequired: false,
            created: false,
            domain: params.domain,
            patient: raced as DomainPatientBasicRecord,
          };
        }
        continue;
      }

      throw insertErr;
    }

    return {
      ready: false,
      migrationRequired: false,
      created: false,
      domain: params.domain,
      patient: null,
      warning: 'Gagal menghasilkan MRN unik setelah beberapa percobaan.',
    };
  } catch (err) {
    if (isDualClinicTableMissingError(err)) {
      return {
        ready: false,
        migrationRequired: true,
        created: false,
        domain: params.domain,
        patient: null,
      };
    }
    console.warn('[DualClinic] ensureDomainPatient non-blocking warning:', (err as Error)?.message);
    return {
      ready: false,
      migrationRequired: false,
      created: false,
      domain: params.domain,
      patient: null,
      warning: (err as Error)?.message || 'Sinkronisasi pasien domain tertunda.',
    };
  }
}

/**
 * Cross-refers a patient from one clinic domain to the other with 100% clinical isolation.
 * STRICT RULE: Copies ONLY { full_name, wa_number, age, gender } (+ legacy_patient_id reference).
 * NEVER copies medical history, allergies, medications, trauma, VAKOG, safe place, or encounter notes.
 */
export async function crossReferPatient(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  params: CrossReferPatientParams
): Promise<CrossReferPatientResult> {
  if (params.fromDomain === params.toDomain) {
    return {
      success: false,
      fromDomain: params.fromDomain,
      toDomain: params.toDomain,
      fromPatientId: params.fromPatientId,
      targetPatient: null,
      createdNewTargetProfile: false,
      referralId: null,
      copiedFields: ISOLATED_REFERRAL_ALLOWED_FIELDS,
      error: 'Klinik asal dan klinik tujuan rujukan tidak boleh sama.',
    };
  }

  const sourceTable = getDomainPatientTable(params.fromDomain);

  // Select ONLY allowed non-clinical demographic columns from source table
  const { data: sourcePatient, error: sourceErr } = await admin
    .from(sourceTable)
    .select('id, legacy_patient_id, full_name, wa_number, age, gender')
    .eq('id', params.fromPatientId)
    .maybeSingle();

  if (sourceErr) {
    if (isDualClinicTableMissingError(sourceErr)) {
      return {
        success: false,
        migrationRequired: true,
        fromDomain: params.fromDomain,
        toDomain: params.toDomain,
        fromPatientId: params.fromPatientId,
        targetPatient: null,
        createdNewTargetProfile: false,
        referralId: null,
        copiedFields: ISOLATED_REFERRAL_ALLOWED_FIELDS,
        error:
          'Jalankan migrasi SQL 008_dual_clinic_v3.sql di Supabase SQL Editor untuk mengaktifkan rujukan lintas klinik V3.',
      };
    }
    return {
      success: false,
      fromDomain: params.fromDomain,
      toDomain: params.toDomain,
      fromPatientId: params.fromPatientId,
      targetPatient: null,
      createdNewTargetProfile: false,
      referralId: null,
      copiedFields: ISOLATED_REFERRAL_ALLOWED_FIELDS,
      error: 'Gagal membaca identitas dasar pasien asal.',
    };
  }

  if (!sourcePatient) {
    return {
      success: false,
      fromDomain: params.fromDomain,
      toDomain: params.toDomain,
      fromPatientId: params.fromPatientId,
      targetPatient: null,
      createdNewTargetProfile: false,
      referralId: null,
      copiedFields: ISOLATED_REFERRAL_ALLOWED_FIELDS,
      error: 'Profil pasien asal tidak ditemukan di klinik tersebut.',
    };
  }

  // Strictly filter to allowed basic demographic identity ONLY
  const safeIdentity = buildIsolatedReferralIdentityPayload(sourcePatient as Record<string, unknown>);

  const targetRes = await ensureDomainPatient(admin, {
    domain: params.toDomain,
    legacyPatientId: safeIdentity.legacy_patient_id,
    fullName: safeIdentity.full_name,
    waNumber: safeIdentity.wa_number,
    age: safeIdentity.age,
    gender: safeIdentity.gender,
  });

  if (targetRes.migrationRequired) {
    return {
      success: false,
      migrationRequired: true,
      fromDomain: params.fromDomain,
      toDomain: params.toDomain,
      fromPatientId: params.fromPatientId,
      targetPatient: null,
      createdNewTargetProfile: false,
      referralId: null,
      copiedFields: ISOLATED_REFERRAL_ALLOWED_FIELDS,
      error:
        'Jalankan migrasi SQL 008_dual_clinic_v3.sql di Supabase SQL Editor untuk mengaktifkan rujukan lintas klinik V3.',
    };
  }

  if (!targetRes.ready || !targetRes.patient) {
    return {
      success: false,
      fromDomain: params.fromDomain,
      toDomain: params.toDomain,
      fromPatientId: params.fromPatientId,
      targetPatient: null,
      createdNewTargetProfile: false,
      referralId: null,
      copiedFields: ISOLATED_REFERRAL_ALLOWED_FIELDS,
      error: targetRes.warning || 'Gagal membuat profil pasien di klinik tujuan.',
    };
  }

  // Log audit trail in clinic_cross_referrals (non-clinical reason only)
  const cleanReason = (params.referralReason || '').trim().slice(0, 500) || null;
  const { data: referralLog, error: refLogErr } = await admin
    .from('clinic_cross_referrals')
    .insert({
      from_domain: params.fromDomain,
      from_patient_id: params.fromPatientId,
      to_domain: params.toDomain,
      to_patient_id: targetRes.patient.id,
      referral_reason: cleanReason,
    })
    .select('id')
    .single();

  if (refLogErr && !isDualClinicTableMissingError(refLogErr)) {
    console.warn('[DualClinic] Referral audit insert warning:', refLogErr.message);
  }

  return {
    success: true,
    fromDomain: params.fromDomain,
    toDomain: params.toDomain,
    fromPatientId: params.fromPatientId,
    targetPatient: targetRes.patient,
    createdNewTargetProfile: targetRes.created,
    referralId: referralLog?.id || null,
    copiedFields: ISOLATED_REFERRAL_ALLOWED_FIELDS,
  };
}

/**
 * Safely syncs a newly booked appointment to its isolated V3 domain (`ts_patients` or `hp_patients`)
 * and stamps `appointments.clinic_domain` + `appointments.domain_patient_id`.
 *
 * Completely non-blocking & backward compatible: if migration 008 hasn't been executed yet,
 * it returns gracefully without ever failing the booking request.
 */
export async function syncAppointmentToDualClinic(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  params: {
    appointmentId: string;
    legacyPatientId: string;
    fullName: string;
    waNumber: string;
    age?: number | null;
    gender?: string | null;
    serviceKey?: string | null;
    packageType?: string | null;
    notes?: string | null;
    slotStart?: string | null;
  }
): Promise<{
  clinicDomain: ClinicDomain;
  domainPatientId: string | null;
  mrn: string | null;
  migrationRequired: boolean;
}> {
  const clinicDomain = resolveClinicDomain({
    serviceKey: params.serviceKey,
    packageType: params.packageType,
    notes: params.notes,
    slotStart: params.slotStart,
  });

  const ensured = await ensureDomainPatient(admin, {
    domain: clinicDomain,
    legacyPatientId: params.legacyPatientId,
    fullName: params.fullName,
    waNumber: params.waNumber,
    age: params.age ?? null,
    gender: params.gender ?? null,
  });

  if (ensured.migrationRequired || !ensured.ready || !ensured.patient) {
    return {
      clinicDomain,
      domainPatientId: null,
      mrn: null,
      migrationRequired: ensured.migrationRequired,
    };
  }

  try {
    const { error: updateErr } = await admin
      .from('appointments')
      .update({
        clinic_domain: clinicDomain,
        domain_patient_id: ensured.patient.id,
      })
      .eq('id', params.appointmentId);

    if (updateErr && !isDualClinicTableMissingError(updateErr)) {
      console.warn('[DualClinic] Failed to tag appointment clinic_domain:', updateErr.message);
    }
  } catch (err) {
    if (!isDualClinicTableMissingError(err)) {
      console.warn('[DualClinic] Appointment domain tag exception:', (err as Error)?.message);
    }
  }

  return {
    clinicDomain,
    domainPatientId: ensured.patient.id,
    mrn: ensured.patient.mrn,
    migrationRequired: false,
  };
}
