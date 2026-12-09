/**
 * Ruang Pulih OS V3 — Fase B: Dual-Clinic Longitudinal Encounters & Master Profile Auto-Sync
 *
 * Isolates clinical SOAP encounters strictly between:
 * - Klinik Totok Saraf & Metabolik (`totok_saraf` -> `ts_patients` + `ts_encounters`)
 * - Klinik Hipnoterapi Klinis (`hipnoterapi` -> `hp_patients` + `hp_encounters`)
 *
 * Guarantees:
 * - SIGNED_LOCKED encounters reject clinical overwrites (HTTP 409) unless explicitly unlocked with a reason.
 * - Permanent master profile fields auto-sync on save so Sesi ke-2/3+ are automatically prefilled.
 * - Pure SVG chart data calculations (delta VAS & delta SUDS) are deterministic and library-free.
 */

import {
  ensureDomainPatient,
  getDomainEncounterTable,
  getDomainPatientTable,
  isDualClinicTableMissingError,
  type ClinicDomain,
} from '@/lib/clinic/dual-clinic';
import type { ClinicEncounterStatus, HypnoValuePreference, VakogDominant } from '@/types/database';

export type MovementTestResult = 'Normal' | 'Terbatas' | 'Nyeri';
export type ComplaintModeType = 'keluhan_baru' | 'lanjutan';

export interface TotokSubjectiveData {
  visit_chief_complaint?: string;
  complaint_mode?: ComplaintModeType;
  locations: string[];
  side: 'Kiri' | 'Kanan' | 'Keduanya';
  sensations: string[];
  triggers: string[];
  relievers: string[];
  vas_score: number;
  duration: string;
  chief_complaint?: string;
}

export interface TotokObjectiveData {
  systolic_bp: number | null;
  diastolic_bp: number | null;
  blood_sugar_mgdl: number | null;
  movement_tests: {
    neck_shoulder: MovementTestResult;
    forward_bend: MovementTestResult;
    leg_raise_squat: MovementTestResult;
  };
  palpation_findings: string[];
  palpation_note: string;
}

export interface TotokSafetyData {
  regular_medications: string[];
  medication_details: string;
  allergies_note: string;
  medical_history_note: string;
  all_clear_confirmed: boolean;
  red_flags: string[];
  has_red_flag: boolean;
}

export interface TotokLifestyleData {
  dominant_activity: string;
  avg_sleep_hours: string;
  practitioner_note: string;
}

export interface HypnoClientIntakeData {
  visit_chief_complaint?: string;
  complaint_mode?: ComplaintModeType;
  verbatim_complaint: string;
  categories: string[];
  suds_pre: number;
  concrete_target: string;
  four_p_precipitating: string;
  four_p_perpetuating: string;
  somatic_signals: string[];
  four_p_protective: string;
}

export interface HypnoMindProfileData {
  vakog_dominant: VakogDominant;
  safe_place_description: string;
  value_preference: HypnoValuePreference;
  hypnosis_concerns: string[];
  hypnosis_experience_note: string;
}

export interface HypnoSafetyData {
  psychiatric_meds_notes: string;
  safe_for_cht_confirmed: boolean;
  contraindications: string[];
  contraindicated: boolean;
}

export interface ProgressDataPoint {
  encounterId: string;
  visitNumber: number;
  encounterDate: string;
  dateLabel: string;
  status: ClinicEncounterStatus;
  preScore: number | null;
  postScore: number | null;
  delta: number | null;
  systolicBp?: number | null;
  diastolicBp?: number | null;
  bloodSugarMgdl?: number | null;
  anchorCue?: string | null;
}

export interface LongitudinalProgressSummary {
  domain: ClinicDomain;
  metricName: 'VAS' | 'SUDS';
  points: ProgressDataPoint[];
  totalVisits: number;
  firstBaselineScore: number | null;
  latestScore: number | null;
  totalDropPoints: number | null;
  percentImprovement: number | null;
  latestBp: string | null;
  latestBloodSugar: number | null;
  latestAnchorCue: string | null;
}

export const TOTOK_RED_FLAG_OPTIONS = [
  'Nyeri dada / sesak napas',
  'Lemah separuh badan / bicara pelo',
  'Hilang kontrol BAK / BAB',
  'Demam tinggi + nyeri punggung hebat',
  'Pasca jatuh keras / operasi baru',
] as const;

export const HYPNO_CONTRAINDICATION_OPTIONS = [
  'Riwayat halusinasi / psikosis',
  'Epilepsi tidak terkontrol',
  'Pikiran aktif menyakiti diri',
] as const;

/**
 * Guards clinical edits on encounters: SIGNED_LOCKED encounters cannot be overwritten
 * unless an explicit unlock action with a valid revision reason is supplied.
 */
export function checkEncounterMutationGuard(params: {
  currentStatus: string | null | undefined;
  action?: 'update' | 'unlock';
  unlockReason?: string | null;
}): { allowed: true } | { allowed: false; statusCode: number; code: string; error: string } {
  if (params.currentStatus === 'SIGNED_LOCKED') {
    if (params.action === 'unlock') {
      const cleanReason = (params.unlockReason || '').trim();
      if (cleanReason.length < 5) {
        return {
          allowed: false,
          statusCode: 400,
          code: 'UNLOCK_REASON_REQUIRED',
          error: 'Alasan revisi minimal 5 karakter wajib diisi untuk membuka kunci catatan.',
        };
      }
      return { allowed: true };
    }

    return {
      allowed: false,
      statusCode: 409,
      code: 'ENCOUNTER_SIGNED_LOCKED',
      error:
        'Catatan kunjungan ini sudah berstatus SIGNED_LOCKED dan tidak dapat ditimpa. Buat kunjungan baru atau gunakan opsi buka kunci dengan alasan revisi.',
    };
  }

  return { allowed: true };
}

/**
 * Extracts permanent master-profile fields from a Totok Saraf encounter payload
 * so Sesi ke-2 / ke-3 automatically prefill medications, allergies, medical history, and posture.
 */
export function buildTotokMasterProfileSyncPatch(input: {
  safety?: Partial<TotokSafetyData> | null;
  lifestyle?: Partial<TotokLifestyleData> | null;
}): Record<string, unknown> {
  const patch: Record<string, unknown> = {};

  if (input.lifestyle?.dominant_activity && input.lifestyle.dominant_activity.trim()) {
    patch.occupation_posture = input.lifestyle.dominant_activity.trim();
  }

  if (input.safety) {
    const meds: string[] = [];
    if (Array.isArray(input.safety.regular_medications)) {
      for (const m of input.safety.regular_medications) {
        if (typeof m === 'string' && m.trim()) meds.push(m.trim());
      }
    }
    if (typeof input.safety.medication_details === 'string' && input.safety.medication_details.trim()) {
      meds.push(`Detail: ${input.safety.medication_details.trim()}`);
    }
    if (meds.length > 0 || Array.isArray(input.safety.regular_medications)) {
      patch.active_medications_json = meds;
    }

    if (typeof input.safety.allergies_note === 'string') {
      const cleanAllergy = input.safety.allergies_note.trim();
      patch.allergies_json = cleanAllergy
        ? cleanAllergy
            .split(/[,;\n]+/)
            .map((s) => s.trim())
            .filter(Boolean)
        : [];
    }

    if (typeof input.safety.medical_history_note === 'string') {
      patch.medical_history_json = {
        summary: input.safety.medical_history_note.trim(),
      };
    }
  }

  return patch;
}

/**
 * Extracts permanent master-profile fields from a Hipnoterapi encounter payload
 * so Sesi ke-2 / ke-3 automatically prefill VAKOG, Safe Place, value preference, and psychiatric meds.
 */
export function buildHypnoMasterProfileSyncPatch(input: {
  mindProfile?: Partial<HypnoMindProfileData> | null;
  safety?: Partial<HypnoSafetyData> | null;
}): Record<string, unknown> {
  const patch: Record<string, unknown> = {};

  if (input.mindProfile) {
    const validVakog = ['VISUAL', 'AUDITORI', 'KINESTETIK', 'CAMPURAN'];
    if (
      typeof input.mindProfile.vakog_dominant === 'string' &&
      validVakog.includes(input.mindProfile.vakog_dominant)
    ) {
      patch.vakog_dominant = input.mindProfile.vakog_dominant;
    }

    if (typeof input.mindProfile.safe_place_description === 'string') {
      const cleanSafe = input.mindProfile.safe_place_description.trim();
      if (cleanSafe) patch.safe_place_description = cleanSafe;
    }

    const validValues = ['ISLAMI_DOA', 'NETRAL_UNIVERSAL'];
    if (
      typeof input.mindProfile.value_preference === 'string' &&
      validValues.includes(input.mindProfile.value_preference)
    ) {
      patch.value_preference = input.mindProfile.value_preference;
    }
  }

  if (input.safety && typeof input.safety.psychiatric_meds_notes === 'string') {
    patch.psychiatric_meds_notes = input.safety.psychiatric_meds_notes.trim() || null;
  }

  return patch;
}

function readNum(obj: Record<string, unknown> | null | undefined, keys: string[]): number | null {
  if (!obj || typeof obj !== 'object') return null;
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string' && v.trim() !== '') {
      const n = Number(v);
      if (Number.isFinite(n)) return n;
    }
  }
  return null;
}

function formatShortIndoDate(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Makassar',
  });
}

/**
 * Pure calculator for Longitudinal Progress Chart (SVG).
 * Computes visit-by-visit pre/post VAS (Totok Saraf) or pre/post SUDS (Hipnoterapi),
 * percentage drop, and latest objective/anchor indicators.
 */
export function computeLongitudinalProgress(
  domain: ClinicDomain,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  encounters: Array<Record<string, any>>
): LongitudinalProgressSummary {
  const sorted = [...(encounters || [])].sort((a, b) => {
    const vA = Number(a.visit_number || 0);
    const vB = Number(b.visit_number || 0);
    if (vA !== vB) return vA - vB;
    return (
      new Date(a.encounter_date || a.created_at || 0).getTime() -
      new Date(b.encounter_date || b.created_at || 0).getTime()
    );
  });

  const points: ProgressDataPoint[] = [];
  let latestBp: string | null = null;
  let latestBloodSugar: number | null = null;
  let latestAnchorCue: string | null = null;

  for (const enc of sorted) {
    const encounterDate = String(enc.encounter_date || enc.created_at || '');
    const visitNumber = Number(enc.visit_number || points.length + 1);
    const status: ClinicEncounterStatus =
      enc.status === 'SIGNED_LOCKED' ? 'SIGNED_LOCKED' : 'DRAFT';

    if (domain === 'totok_saraf') {
      const subj = (enc.subjective_json || {}) as Record<string, unknown>;
      const obj = (enc.objective_json || {}) as Record<string, unknown>;
      const pre = readNum(subj, ['vas_score', 'vas', 'pain_score']);
      const post =
        typeof enc.post_session_vas === 'number' && Number.isFinite(enc.post_session_vas)
          ? enc.post_session_vas
          : null;
      const sys = readNum(obj, ['systolic_bp', 'sistolik']);
      const dia = readNum(obj, ['diastolic_bp', 'diastolik']);
      const gds = readNum(obj, ['blood_sugar_mgdl', 'gula_darah']);

      if (sys !== null && dia !== null) {
        latestBp = `${sys}/${dia} mmHg`;
      }
      if (gds !== null) {
        latestBloodSugar = gds;
      }

      points.push({
        encounterId: String(enc.id || `v-${visitNumber}`),
        visitNumber,
        encounterDate,
        dateLabel: formatShortIndoDate(encounterDate),
        status,
        preScore: pre,
        postScore: post,
        delta: pre !== null && post !== null ? post - pre : null,
        systolicBp: sys,
        diastolicBp: dia,
        bloodSugarMgdl: gds,
      });
    } else {
      const intake = (enc.client_intake_json || {}) as Record<string, unknown>;
      const pre = readNum(intake, ['suds_pre', 'suds']);
      const post =
        typeof enc.suds_post === 'number' && Number.isFinite(enc.suds_post)
          ? enc.suds_post
          : null;
      const anchor =
        typeof enc.anchor_cue_established === 'string' && enc.anchor_cue_established.trim()
          ? enc.anchor_cue_established.trim()
          : null;

      if (anchor) {
        latestAnchorCue = anchor;
      }

      points.push({
        encounterId: String(enc.id || `v-${visitNumber}`),
        visitNumber,
        encounterDate,
        dateLabel: formatShortIndoDate(encounterDate),
        status,
        preScore: pre,
        postScore: post,
        delta: pre !== null && post !== null ? post - pre : null,
        anchorCue: anchor,
      });
    }
  }

  const firstWithPre = points.find((p) => p.preScore !== null);
  const firstBaselineScore = firstWithPre?.preScore ?? null;

  let latestScore: number | null = null;
  for (let i = points.length - 1; i >= 0; i--) {
    if (points[i].postScore !== null) {
      latestScore = points[i].postScore;
      break;
    }
    if (points[i].preScore !== null) {
      latestScore = points[i].preScore;
      break;
    }
  }

  let totalDropPoints: number | null = null;
  let percentImprovement: number | null = null;

  if (firstBaselineScore !== null && latestScore !== null) {
    totalDropPoints = firstBaselineScore - latestScore;
    if (firstBaselineScore > 0) {
      percentImprovement = Math.round(((firstBaselineScore - latestScore) / firstBaselineScore) * 100);
    } else if (firstBaselineScore === 0 && latestScore === 0) {
      percentImprovement = 0;
    }
  }

  return {
    domain,
    metricName: domain === 'hipnoterapi' ? 'SUDS' : 'VAS',
    points,
    totalVisits: points.length,
    firstBaselineScore,
    latestScore,
    totalDropPoints,
    percentImprovement,
    latestBp,
    latestBloodSugar,
    latestAnchorCue,
  };
}

/**
 * Resolves a domain patient profile by either its native `ts_patients.id` / `hp_patients.id`
 * OR via `legacy_patient_id` (lazily provisioning the domain profile from `patients` if needed).
 */
export async function resolveDomainPatientRecord(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  domain: ClinicDomain,
  idOrLegacyId: string
): Promise<{
  found: boolean;
  migrationRequired: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  patient: Record<string, any> | null;
  error?: string;
}> {
  const table = getDomainPatientTable(domain);

  // 1. Direct lookup by domain patient UUID
  const { data: byId, error: idErr } = await admin
    .from(table)
    .select('*')
    .eq('id', idOrLegacyId)
    .maybeSingle();

  if (idErr) {
    if (isDualClinicTableMissingError(idErr)) {
      return { found: false, migrationRequired: true, patient: null };
    }
    return { found: false, migrationRequired: false, patient: null, error: idErr.message };
  }

  if (byId) {
    return { found: true, migrationRequired: false, patient: byId };
  }

  // 2. Fallback lookup by legacy_patient_id
  const { data: byLegacy, error: legacyErr } = await admin
    .from(table)
    .select('*')
    .eq('legacy_patient_id', idOrLegacyId)
    .maybeSingle();

  if (legacyErr && !isDualClinicTableMissingError(legacyErr)) {
    return { found: false, migrationRequired: false, patient: null, error: legacyErr.message };
  }

  if (byLegacy) {
    return { found: true, migrationRequired: false, patient: byLegacy };
  }

  // 3. Lazy bridge from legacy `patients` table so old links never 404
  const { data: legacyPatient } = await admin
    .from('patients')
    .select('id, full_name, whatsapp, age')
    .eq('id', idOrLegacyId)
    .maybeSingle();

  if (!legacyPatient) {
    return { found: false, migrationRequired: false, patient: null };
  }

  const ensured = await ensureDomainPatient(admin, {
    domain,
    legacyPatientId: legacyPatient.id,
    fullName: legacyPatient.full_name,
    waNumber: legacyPatient.whatsapp,
    age: legacyPatient.age ?? null,
  });

  if (ensured.migrationRequired) {
    return { found: false, migrationRequired: true, patient: null };
  }

  if (!ensured.ready || !ensured.patient) {
    return {
      found: false,
      migrationRequired: false,
      patient: null,
      error: ensured.warning || 'Gagal menautkan profil pasien domain.',
    };
  }

  // Re-fetch full master profile row
  const { data: fullRow } = await admin
    .from(table)
    .select('*')
    .eq('id', ensured.patient.id)
    .maybeSingle();

  return {
    found: Boolean(fullRow || ensured.patient),
    migrationRequired: false,
    patient: fullRow || ensured.patient,
  };
}

/**
 * Computes next sequential visit_number (+1) for a patient within a single domain.
 */
export async function getNextDomainVisitNumber(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  domain: ClinicDomain,
  domainPatientId: string
): Promise<number> {
  const encounterTable = getDomainEncounterTable(domain);
  const fkCol = domain === 'hipnoterapi' ? 'hp_patient_id' : 'ts_patient_id';

  const { data: rows } = await admin
    .from(encounterTable)
    .select('visit_number')
    .eq(fkCol, domainPatientId)
    .order('visit_number', { ascending: false })
    .limit(1);

  const highest = Array.isArray(rows) && rows[0] ? Number(rows[0].visit_number || 0) : 0;
  return highest + 1;
}

/**
 * Backward-compatible complaint summary extractor for any encounter (new V3 revision OR legacy encounters).
 */
export function getEncounterComplaintSummary(
  domain: ClinicDomain,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  encounter: Record<string, any> | null | undefined
): string {
  if (!encounter) return 'Asesmen kunjungan klinik';

  if (domain === 'hipnoterapi') {
    const intake = (encounter.client_intake_json || {}) as Record<string, unknown>;
    const visitTitle =
      typeof intake.visit_chief_complaint === 'string' && intake.visit_chief_complaint.trim()
        ? intake.visit_chief_complaint.trim()
        : null;
    if (visitTitle) return visitTitle;

    const verbatim =
      typeof intake.verbatim_complaint === 'string' && intake.verbatim_complaint.trim()
        ? intake.verbatim_complaint.trim()
        : null;
    if (verbatim) return verbatim.length > 95 ? `${verbatim.slice(0, 92)}...` : verbatim;

    if (Array.isArray(intake.categories) && intake.categories.length > 0) {
      return intake.categories.join(', ');
    }
    return 'Asesmen Hipnoterapi Klinis';
  }

  const subj = (encounter.subjective_json || {}) as Record<string, unknown>;
  const visitTitle =
    typeof subj.visit_chief_complaint === 'string' && subj.visit_chief_complaint.trim()
      ? subj.visit_chief_complaint.trim()
      : null;
  if (visitTitle) return visitTitle;

  const chief =
    typeof subj.chief_complaint === 'string' && subj.chief_complaint.trim()
      ? subj.chief_complaint.trim()
      : null;
  if (chief) return chief;

  if (Array.isArray(subj.locations) && subj.locations.length > 0) {
    const side = typeof subj.side === 'string' ? ` (${subj.side})` : '';
    return `${subj.locations.join(', ')}${side}`;
  }

  return 'Asesmen Totok Saraf';
}

export function getEncounterComplaintMode(
  domain: ClinicDomain,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  encounter: Record<string, any> | null | undefined
): ComplaintModeType {
  if (!encounter) return 'keluhan_baru';
  const rawObj =
    domain === 'hipnoterapi'
      ? (encounter.client_intake_json || {})
      : (encounter.subjective_json || {});
  if (rawObj?.complaint_mode === 'lanjutan') return 'lanjutan';
  if (rawObj?.complaint_mode === 'keluhan_baru') return 'keluhan_baru';
  return Number(encounter.visit_number || 1) >= 2 ? 'lanjutan' : 'keluhan_baru';
}

export function getEncounterCompletionBadges(
  domain: ClinicDomain,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  encounter: Record<string, any> | null | undefined
): {
  hasAssessment: boolean;
  hasAiStage1: boolean;
  hasAiStage2: boolean;
  hasPostSession: boolean;
} {
  if (!encounter) {
    return { hasAssessment: false, hasAiStage1: false, hasAiStage2: false, hasPostSession: false };
  }

  if (domain === 'hipnoterapi') {
    const intake = encounter.client_intake_json || {};
    const hasAssessment = Boolean(
      intake.visit_chief_complaint ||
        intake.verbatim_complaint ||
        (Array.isArray(intake.categories) && intake.categories.length > 0) ||
        typeof intake.suds_pre === 'number'
    );
    const hasAiStage1 = Boolean(encounter.ai_formulation_json?.formulation_4p);
    const hasAiStage2 = Boolean(encounter.ai_script_protocol_json?.practitioner_cockpit);
    const hasPostSession =
      typeof encounter.suds_post === 'number' ||
      Boolean(encounter.session_response_notes && String(encounter.session_response_notes).trim()) ||
      Boolean(encounter.anchor_cue_established && String(encounter.anchor_cue_established).trim());
    return { hasAssessment, hasAiStage1, hasAiStage2, hasPostSession };
  }

  const subj = encounter.subjective_json || {};
  const hasAssessment = Boolean(
    subj.visit_chief_complaint ||
      subj.chief_complaint ||
      (Array.isArray(subj.locations) && subj.locations.length > 0) ||
      typeof subj.vas_score === 'number'
  );
  const hasAiStage1 = Boolean(encounter.ai_reasoning_json?.primary_hypothesis);
  const hasAiStage2 = Boolean(encounter.ai_protocol_json?.practitioner_cockpit);
  const hasPostSession =
    typeof encounter.post_session_vas === 'number' ||
    Boolean(
      encounter.practitioner_execution_notes &&
        String(encounter.practitioner_execution_notes).trim()
    );
  return { hasAssessment, hasAiStage1, hasAiStage2, hasPostSession };
}
