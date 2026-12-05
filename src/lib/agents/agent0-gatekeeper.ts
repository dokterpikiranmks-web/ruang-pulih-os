import type { GatekeeperResult, RootCauseMatrix } from './types';
import {
  type ClinicAssessmentData,
  evaluateClinicalRedFlags,
  parseBloodPressureString,
} from '@/lib/ai/clinical-knowledge';

export interface PatientContext {
  full_name: string;
  age?: number | null;
  complaint_category?: string | null;
  duration?: string | null;
  disrupted_activity?: string | null;
  red_flag_checklist?: string[];
  has_red_flag?: boolean;
  medications_json?: unknown[];
  lab_results_json?: unknown[];
  atm_timeline_json?: Record<string, unknown>;
  lifestyle_json?: Record<string, unknown>;
  autonomic_mindbody_json?: Record<string, unknown>;
  somatic_pain_map?: Record<string, unknown>;
  voice_transcript?: string | null;
  practitioner_vitals_json?: Record<string, unknown>;
  practitioner_notes?: string | null;
  clinic_assessment?: ClinicAssessmentData;
  clinical_intake?: {
    sifat_rasa_waktu?: string[];
    lama_keluhan?: string;
    pemicu_keluhan?: string[];
    tidur_pencernaan?: string[];
    kondisi_pikiran?: string[];
    kebiasaan_harian?: string[];
    obat_rutin_kondisi_khusus?: string[];
    tingkat_gangguan?: string;
    catatan_tambahan?: string;
  };
}

const EMERGENCY_KEYWORDS = [
  'nyeri dada menjalar',
  'lumpuh mendadak',
  'kelumpuhan mendadak',
  'tidak bisa kontrol bab',
  'tidak bisa kontrol bak',
  'sesak napas berat mendadak',
  'stroke mendadak',
  'serangan jantung',
];

/**
 * Agent 0: Gatekeeper & Triage Matrix Mapper
 * Performs mandatory Red-Flag safety short-circuit. If dangerous symptoms are present,
 * halts immediately without executing Agents 1-6.
 * Runs instantly in 0ms without external API latency.
 */
export async function runAgent0Gatekeeper(ctx: PatientContext): Promise<GatekeeperResult> {
  // Check red flag conditions (combine legacy keywords + structured clinical red flag rules)
  const vitals = (ctx.practitioner_vitals_json || {}) as Record<string, unknown>;
  const assessment =
    ctx.clinic_assessment ||
    (vitals.clinic_assessment as ClinicAssessmentData | undefined) ||
    ((ctx.atm_timeline_json as Record<string, unknown> | undefined)?.clinic_assessment as
      | ClinicAssessmentData
      | undefined);

  const parsedBp = parseBloodPressureString(
    typeof vitals.blood_pressure === 'string' ? vitals.blood_pressure : undefined
  );
  const systolic =
    typeof assessment?.systolic_bp === 'number'
      ? assessment.systolic_bp
      : typeof vitals.systolic_bp === 'number'
      ? vitals.systolic_bp
      : parsedBp.systolic;
  const diastolic =
    typeof assessment?.diastolic_bp === 'number'
      ? assessment.diastolic_bp
      : typeof vitals.diastolic_bp === 'number'
      ? vitals.diastolic_bp
      : parsedBp.diastolic;
  const bloodSugar =
    typeof assessment?.blood_sugar_mgdl === 'number'
      ? assessment.blood_sugar_mgdl
      : typeof vitals.blood_sugar_mgdl === 'number'
      ? vitals.blood_sugar_mgdl
      : null;

  const textToCheck = [
    ctx.complaint_category || '',
    assessment?.chief_complaint_note || '',
    (assessment?.complaint_areas || []).join(' '),
    ctx.voice_transcript || '',
    ctx.practitioner_notes || '',
    assessment?.practitioner_notes || '',
    (ctx.red_flag_checklist || []).join(' '),
    (assessment?.red_flag_symptoms || []).join(' '),
  ]
    .join(' ')
    .toLowerCase();

  const clinicalRF = evaluateClinicalRedFlags({
    systolic_bp: systolic,
    diastolic_bp: diastolic,
    blood_sugar_mgdl: bloodSugar,
    complaint_text: `${ctx.complaint_category || ''} ${assessment?.chief_complaint_note || ''} ${(assessment?.complaint_areas || []).join(' ')} ${ctx.voice_transcript || ''}`,
    palpation_text: `${(assessment?.palpation_chips || []).join(' ')} ${assessment?.palpation_findings || ''}`,
    practitioner_notes: `${ctx.practitioner_notes || ''} ${assessment?.practitioner_notes || ''}`,
    red_flag_checklist: [...(ctx.red_flag_checklist || []), ...(assessment?.red_flag_symptoms || [])],
    has_red_flag_flag: ctx.has_red_flag,
    medications_categories: assessment?.medications_categories,
    specific_medications: assessment?.specific_medications,
  });

  const isRedFlagDetected =
    clinicalRF.urgency_level === 'RUJUK_MEDIS' ||
    ctx.has_red_flag ||
    (ctx.red_flag_checklist && ctx.red_flag_checklist.length > 0 && !ctx.red_flag_checklist.every((i) => {
      const l = i.toLowerCase();
      return l.includes('pengencer darah') || l.includes('hamil') || l.includes('operasi tulang belakang') || l.includes('pasang pen');
    })) ||
    EMERGENCY_KEYWORDS.some((kw) => textToCheck.includes(kw));

  if (isRedFlagDetected) {
    let emergencyAction =
      clinicalRF.findings.length > 0
        ? `PERINGATAN GAWAT DARURAT (RUJUK MEDIS / IGD): ${clinicalRF.findings.join(' ')} ${clinicalRF.action}`
        : 'PERINGATAN GAWAT DARURAT: Pasien menunjukkan tanda bahaya (red flag). Terapi totok saraf DILARANG DILAKUKAN. Segera rujuk ke IGD / Rumah Sakit terdekat.';

    if (textToCheck.includes('nyeri dada') || textToCheck.includes('serangan jantung')) {
      emergencyAction =
        'RED FLAG: Indikasi kegawatdaruratan kardiovaskular / sindrom koroner akut. Harap segera antar pasien ke IGD rumah sakit terdekat dan jangan lakukan manipulasi fisik.';
    } else if (textToCheck.includes('lumpuh') || textToCheck.includes('stroke') || textToCheck.includes('bicara pelo')) {
      emergencyAction =
        'RED FLAG: Indikasi defisit neurologis akut / stroke. Rujuk segera ke IGD rumah sakit dalam golden period.';
    } else if (
      textToCheck.includes('tidak bisa kontrol bab') ||
      textToCheck.includes('tidak bisa kontrol bak') ||
      textToCheck.includes('baal area sadel') ||
      textToCheck.includes('cauda equina')
    ) {
      emergencyAction =
        'RED FLAG: Kecurigaan sindrom cauda equina. Rujuk IGD / bedah saraf darurat untuk evaluasi medis cito.';
    }

    return {
      red_flag: true,
      emergency_action: emergencyAction,
      atm_timeline: { antecedents: [], triggers: [], mediators: [] },
      functional_matrix: {},
    };
  }

  // Map Antecedents, Triggers, Mediators (ATM Timeline)
  const atm_timeline: RootCauseMatrix = {
    antecedents: [
      ctx.duration ? `Riwayat keluhan berlangsung ${ctx.duration}` : 'Riwayat kelelahan fisik/stres berkepanjangan',
      'Pola aktivitas berulang / posisi statis dalam waktu lama',
    ],
    triggers: [
      ctx.disrupted_activity ? `Aktivitas pemicu: ${ctx.disrupted_activity}` : 'Kelelahan mendadak atau beban fisik/mental berlebih',
      'Perubahan cuaca dingin atau stres emosional akut',
    ],
    mediators: [
      'Ketegangan otot dan penurunan mikrosirkulasi lokal',
      'Dominasi saraf simpatis yang menghambat relaksasi jaringan',
    ],
  };

  const cat = (ctx.complaint_category || '').toLowerCase();
  const isDigestive = cat.includes('gerd') || cat.includes('lambung') || cat.includes('begah') || cat.includes('cemas');

  const functional_matrix: Record<string, unknown> = {
    pencernaan: isDigestive
      ? 'Motilitas lambung terhambat akibat spasme diafragma dan stres'
      : 'Normoaktif dengan kecenderungan melambat saat kelelahan',
    imun_inflamasi: 'Inflamasi tingkat rendah di area ketegangan jaringan',
    energi_mitokondria: 'Penurunan ambang lelah seluler akibat ketidaknyamanan kronis',
    detoksifikasi: 'Sirkulasi cairan limfatik terhambat di area kaku',
    kardiovaskular: 'Mikrosirkulasi perifer melambat di area spasme otot',
    hormon_saraf: 'Dominasi saraf simpatis (fight-or-flight) & penurunan tonus penenang',
    struktural_biomekanik: isDigestive
      ? 'Spasme otot diafragma dan sangkar dada tengah'
      : `Ketegangan otot pada area ${ctx.complaint_category || 'tubuh utama'}`,
  };

  return {
    red_flag: false,
    emergency_action: null,
    atm_timeline,
    functional_matrix,
  };
}
