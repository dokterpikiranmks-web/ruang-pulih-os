/**
 * Ruang Pulih OS V3 — Fase D: Print Document Privacy Isolation Helper
 *
 * Guarantees strict separation between:
 * - `mode = 'patient'` (Peta Harta Karun untuk Pasien — 100% free of internal clinical formulations,
 *   raw differential hypotheses, sensitive palpation notes, WHO acupoint cockpit, or internal CHt scripts)
 * - `mode = 'practitioner_script'` (Internal Praktisi CHt ONLY — clearly watermarked & never given to patients)
 */

import type { ClinicDomain } from '@/types/database';
import type {
  HypnoStage1Output,
  HypnoStage2Output,
  TotokStage1Output,
  TotokStage2Output,
} from '@/lib/ai/v3/staged-engine';

export type PrintDocumentMode = 'patient' | 'practitioner_script';

export interface SafePatientPrintModel {
  mode: 'patient';
  domain: ClinicDomain;
  clinicSubtitle: string;
  patientName: string;
  mrn: string;
  visitNumber: number;
  encounterDate: string;
  scoreTrendText: string | null;
  isSafetyReferralOnly: boolean;
  safetyReferralSummary: {
    notice: string;
    steps: string[];
    guidance: string;
  } | null;
  totokTreasureMap: TotokStage2Output['patient_treasure_map'] | null;
  hypnoTreasureMap: HypnoStage2Output['patient_treasure_map'] | null;
}

export interface InternalPractitionerPrintModel {
  mode: 'practitioner_script';
  domain: 'hipnoterapi';
  patientName: string;
  mrn: string;
  visitNumber: number;
  encounterDate: string;
  sudsPre: number | null;
  vakog: string | null;
  safePlace: string | null;
  stage1: HypnoStage1Output | null;
  cockpit: HypnoStage2Output['practitioner_cockpit'] | null;
}

/**
 * Extracts ONLY patient-safe Treasure Map fields for A4 PDF printing.
 * Explicitly omits `practitioner_cockpit`, `ai_reasoning_json`, `ai_formulation_json`,
 * `palpation_note`, `points_who_travell`, `formulation_4p`, and `full_cht_script`.
 */
export function buildSafePatientPrintModel(params: {
  domain: ClinicDomain;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  patient: Record<string, any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  encounter: Record<string, any>;
  firstBaselineScore?: number | null;
}): SafePatientPrintModel {
  const { domain, patient, encounter, firstBaselineScore } = params;
  const isHipno = domain === 'hipnoterapi';
  const visitNumber = Number(encounter.visit_number || 1);
  const encounterDate = String(encounter.encounter_date || encounter.created_at || new Date().toISOString());

  let scoreTrendText: string | null = null;
  if (isHipno) {
    const sudsPre = encounter.client_intake_json?.suds_pre;
    const sudsPost = encounter.suds_post;
    if (visitNumber >= 2 && typeof firstBaselineScore === 'number') {
      const latest = typeof sudsPost === 'number' ? sudsPost : sudsPre;
      if (typeof latest === 'number') {
        scoreTrendText = `Tren Beban Emosi (SUDS): Sesi 1 (${firstBaselineScore}/10) → Sesi ${visitNumber} (${latest}/10)`;
      }
    } else if (typeof sudsPre === 'number' && typeof sudsPost === 'number') {
      scoreTrendText = `Perubahan Beban Emosi (SUDS): ${sudsPre}/10 → ${sudsPost}/10`;
    } else if (typeof sudsPre === 'number') {
      scoreTrendText = `Baseline Beban Emosi (SUDS): ${sudsPre}/10`;
    }
  } else {
    const vasPre = encounter.subjective_json?.vas_score;
    const vasPost = encounter.post_session_vas;
    if (visitNumber >= 2 && typeof firstBaselineScore === 'number') {
      const latest = typeof vasPost === 'number' ? vasPost : vasPre;
      if (typeof latest === 'number') {
        scoreTrendText = `Progres Skala Nyeri (VAS): Sesi 1 (${firstBaselineScore}/10) → Sesi ${visitNumber} (${latest}/10)`;
      }
    } else if (typeof vasPre === 'number' && typeof vasPost === 'number') {
      scoreTrendText = `Perubahan Skala Nyeri (VAS): ${vasPre}/10 → ${vasPost}/10`;
    } else if (typeof vasPre === 'number') {
      scoreTrendText = `Baseline Skala Nyeri (VAS): ${vasPre}/10`;
    }
  }

  if (isHipno) {
    const stage1 = (encounter.ai_formulation_json || null) as HypnoStage1Output | null;
    const stage2 = (encounter.ai_script_protocol_json || null) as HypnoStage2Output | null;
    const isContra =
      stage1?.safety_verdict === 'KONTRAINDIKASI_RUJUK' ||
      Boolean(encounter.safety_screening_json?.contraindicated) ||
      Boolean(stage2?.practitioner_cockpit?.stabilization_grounding_only);

    const grounding = stage2?.practitioner_cockpit?.stabilization_grounding_only;

    return {
      mode: 'patient',
      domain: 'hipnoterapi',
      clinicSubtitle: 'Layanan Hipnoterapi Klinis',
      patientName: String(patient.full_name || 'Klien Ruang Pulih'),
      mrn: String(patient.mrn || 'RM-HP'),
      visitNumber,
      encounterDate,
      scoreTrendText,
      isSafetyReferralOnly: isContra,
      safetyReferralSummary: isContra
        ? {
            notice:
              'Demi keselamatan dan kenyamanan terbaik Anda, kami menyarankan evaluasi medis / psikiater terlebih dahulu sebelum melanjutkan sesi hipnoterapi mendalam.',
            steps: grounding?.conscious_grounding_steps || [
              'Duduk nyaman dengan mata terbuka penuh dan kedua telapak kaki menapak lantai.',
              'Lakukan Grounding Sadar 5-4-3-2-1: kenali 5 benda terlihat, 4 permukaan tersentuh, 3 suara di sekitar, 2 aroma, dan 1 napas lega.',
              'Tarik napas pelan 4 detik lewat hidung, hembuskan lembut 6 detik lewat mulut.',
            ],
            guidance:
              grounding?.referral_guidance ||
              'Mohon didampingi keluarga untuk berkonsultasi dengan psikiater atau fasilitas kesehatan jiwa terdekat.',
          }
        : null,
      totokTreasureMap: null,
      hypnoTreasureMap: isContra ? null : stage2?.patient_treasure_map || null,
    };
  }

  const stage1 = (encounter.ai_reasoning_json || null) as TotokStage1Output | null;
  const stage2 = (encounter.ai_protocol_json || null) as TotokStage2Output | null;
  const isRedFlag =
    stage1?.safety_verdict === 'RUJUK_MEDIS' || Boolean(encounter.safety_screening_json?.has_red_flag);

  return {
    mode: 'patient',
    domain: 'totok_saraf',
    clinicSubtitle: 'Layanan Totok Saraf & Pemulihan Fungsional',
    patientName: String(patient.full_name || 'Pasien Ruang Pulih'),
    mrn: String(patient.mrn || 'RM-TS'),
    visitNumber,
    encounterDate,
    scoreTrendText,
    isSafetyReferralOnly: isRedFlag,
    safetyReferralSummary: isRedFlag
      ? {
          notice:
            'Dari hasil skrining hari ini ditemukan tanda kewaspadaan medis. Demi keselamatan Anda, penekanan terapi fisik ditunda sementara dan disarankan segera melakukan evaluasi ke fasilitas medis terdekat.',
          steps: [
            'Istirahat dalam posisi paling nyaman tanpa memaksakan gerakan berat.',
            'Jangan melakukan pijatan keras atau kerokan pada area keluhan sebelum pemeriksaan medis.',
            'Bawa daftar obat rutin Anda saat berkunjung ke fasilitas kesehatan terdekat.',
          ],
          guidance:
            'Setelah tenaga medis menyatakan kondisi aman, Ruang Pulih Makassar siap mendampingi ikhtiar pemulihan terarah Anda.',
        }
      : null,
    totokTreasureMap: stage2?.patient_treasure_map || null,
    hypnoTreasureMap: null,
  };
}

/**
 * Extracts internal practitioner CHt script & 4P formulation ONLY for `mode = 'practitioner_script'`.
 */
export function buildInternalPractitionerPrintModel(params: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  patient: Record<string, any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  encounter: Record<string, any>;
}): InternalPractitionerPrintModel {
  const { patient, encounter } = params;
  return {
    mode: 'practitioner_script',
    domain: 'hipnoterapi',
    patientName: String(patient.full_name || 'Klien Ruang Pulih'),
    mrn: String(patient.mrn || 'RM-HP'),
    visitNumber: Number(encounter.visit_number || 1),
    encounterDate: String(encounter.encounter_date || encounter.created_at || new Date().toISOString()),
    sudsPre:
      typeof encounter.client_intake_json?.suds_pre === 'number'
        ? encounter.client_intake_json.suds_pre
        : null,
    vakog: encounter.mind_profile_json?.vakog_dominant || patient.vakog_dominant || null,
    safePlace:
      encounter.mind_profile_json?.safe_place_description || patient.safe_place_description || null,
    stage1: (encounter.ai_formulation_json || null) as HypnoStage1Output | null,
    cockpit: ((encounter.ai_script_protocol_json || null) as HypnoStage2Output | null)
      ?.practitioner_cockpit || null,
  };
}
