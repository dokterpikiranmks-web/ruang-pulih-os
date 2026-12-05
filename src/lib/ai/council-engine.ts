/**
 * RUANG PULIH OS — UPGRADED AI COUNCIL ENGINE (DEWAN PAKAR AI V2)
 * Context-Matched Clinical Reference Injection + Anti-Generic Dual Output + Post-Generation Guard.
 *
 * Uses existing auto model detection & fallback routing in `@/lib/gemini/client.ts`
 * without hardcoding deprecated models.
 */

import { z } from 'zod';
import { callGeminiJSON } from '@/lib/gemini/client';
import type { PatientContext } from '@/lib/agents/agent0-gatekeeper';
import type { DomainScores, PatientGuide, ProtocolPhase } from '@/lib/agents/types';
import {
  type ClinicAssessmentData,
  type MatchedClinicalKnowledge,
  PRACTITIONER_OFFICIAL_IDENTITY,
  PRACTITIONER_SHORT_NAME,
  parseBloodPressureString,
  selectClinicalKnowledgeContext,
} from './clinical-knowledge';

// ============================================================================
// STRICT DUAL-OUTPUT ZOD SCHEMAS (PRACTITIONER PROTOCOL + PATIENT RECOVERY GUIDE)
// ============================================================================

export const RedFlagAlertSchema = z.object({
  has_red_flag: z.boolean().default(false),
  urgency_level: z.enum(['AMAN', 'PERHATIAN', 'RUJUK_MEDIS']).default('AMAN'),
  findings: z.array(z.string()).default([]),
  action: z.string().default(''),
});
export type RedFlagAlert = z.infer<typeof RedFlagAlertSchema>;

export const RootCauseSynthesisSchema = z.object({
  biomechanical_nerve: z.string().default(''),
  metabolic_functional: z.string().default(''),
  autonomic_mind_body: z.string().default(''),
  integrated_summary: z.string().default(''),
});
export type RootCauseSynthesis = z.infer<typeof RootCauseSynthesisSchema>;

export const SessionExecutionStepSchema = z.object({
  step_order: z.coerce.number().int().positive().default(1),
  phase: z.string().default(''),
  target_area_and_points: z.string().default(''),
  technique_and_pressure: z.string().default(''),
  duration_minutes: z.coerce.number().positive().default(10),
  clinical_goal: z.string().default(''),
  precautions: z.string().default(''),
});
export type SessionExecutionStep = z.infer<typeof SessionExecutionStepSchema>;

export const DrugInteractionItemSchema = z.object({
  medication: z.string().default(''),
  risk_level: z.enum(['AMAN', 'PERHATIAN', 'KONTRAINDIKASI']).default('PERHATIAN'),
  herbal_guidance: z.string().default(''),
  therapy_precaution: z.string().default(''),
});
export type DrugInteractionItem = z.infer<typeof DrugInteractionItemSchema>;

export const DrugInteractionCheckSchema = z.object({
  has_interactions: z.boolean().default(false),
  summary: z.string().default(''),
  alerts: z.array(DrugInteractionItemSchema).default([]),
});
export type DrugInteractionCheck = z.infer<typeof DrugInteractionCheckSchema>;

export const FollowUpRoadmapSchema = z.object({
  session_1_today: z
    .object({
      focus: z.string().default(''),
      target_metrics: z.string().default(''),
    })
    .default({ focus: '', target_metrics: '' }),
  session_2_day_4_to_7: z
    .object({
      focus: z.string().default(''),
      target_metrics: z.string().default(''),
    })
    .default({ focus: '', target_metrics: '' }),
  session_3_consolidation: z
    .object({
      focus: z.string().default(''),
      target_metrics: z.string().default(''),
    })
    .default({ focus: '', target_metrics: '' }),
});
export type FollowUpRoadmap = z.infer<typeof FollowUpRoadmapSchema>;

export const PractitionerProtocolSchema = z.object({
  red_flag_alert: RedFlagAlertSchema,
  root_cause_synthesis: RootCauseSynthesisSchema,
  session_execution_plan: z.array(SessionExecutionStepSchema).default([]),
  drug_interaction_check: DrugInteractionCheckSchema,
  follow_up_roadmap: FollowUpRoadmapSchema,
});
export type PractitionerProtocol = z.infer<typeof PractitionerProtocolSchema>;

export const SevenDayHomeProtocolSchema = z.object({
  pagi: z.array(z.string()).default([]),
  siang: z.array(z.string()).default([]),
  sore_malam: z.array(z.string()).default([]),
});
export type SevenDayHomeProtocol = z.infer<typeof SevenDayHomeProtocolSchema>;

export const HerbalAndNutritionRecipeSchema = z.object({
  recipe_title: z.string().default(''),
  ingredients_with_dosage: z.array(z.string()).default([]),
  preparation_and_timing: z.string().default(''),
  duration_days: z.string().default(''),
  medication_spacing_note: z.string().default(''),
  makassar_meal_tips: z.array(z.string()).default([]),
});
export type HerbalAndNutritionRecipe = z.infer<typeof HerbalAndNutritionRecipeSchema>;

export const MindBodyPracticeSchema = z.object({
  technique_name: z.string().default(''),
  duration_and_timing: z.string().default(''),
  step_by_step: z.array(z.string()).default([]),
  personal_cht_affirmations: z.array(z.string()).default([]),
});
export type MindBodyPractice = z.infer<typeof MindBodyPracticeSchema>;

export const PostTherapyExpectationsSchema = z.object({
  normal_24_48h_reactions: z.array(z.string()).default([]),
  when_to_chat_clinic_immediately: z.array(z.string()).default([]),
});
export type PostTherapyExpectations = z.infer<typeof PostTherapyExpectationsSchema>;

export const PatientRecoveryGuideSchema = z.object({
  personal_opening_letter: z.string().default(''),
  why_your_body_feels_this_way: z.string().default(''),
  seven_day_home_protocol: SevenDayHomeProtocolSchema,
  herbal_and_nutrition_recipe: HerbalAndNutritionRecipeSchema,
  mind_body_practice: MindBodyPracticeSchema,
  post_therapy_expectations: PostTherapyExpectationsSchema,
  wa_summary_text: z.string().default(''),
});
export type PatientRecoveryGuide = z.infer<typeof PatientRecoveryGuideSchema>;

export const CouncilV2LLMOutputSchema = z.object({
  domain_scores: z
    .object({
      nervous_autonomic: z.coerce.number().min(0).max(100).default(55),
      metabolic_gut: z.coerce.number().min(0).max(100).default(55),
      recovery_sleep: z.coerce.number().min(0).max(100).default(55),
      emotional_stress: z.coerce.number().min(0).max(100).default(55),
    })
    .default({
      nervous_autonomic: 55,
      metabolic_gut: 55,
      recovery_sleep: 55,
      emotional_stress: 55,
    }),
  practitioner_protocol: PractitionerProtocolSchema,
  patient_recovery_guide: PatientRecoveryGuideSchema,
});
export type CouncilV2LLMOutput = z.infer<typeof CouncilV2LLMOutputSchema>;

export interface CouncilComplianceAudit {
  passed: boolean;
  sanitized_count: number;
  sanitized_notes: string[];
  cliche_warnings: string[];
}

export interface CouncilV2Payload {
  version: '2.0';
  practitioner_protocol: PractitionerProtocol;
  patient_recovery_guide: PatientRecoveryGuide;
  matched_knowledge_pillars: MatchedClinicalKnowledge['matched_pillars'];
  compliance_audit: CouncilComplianceAudit;
}

export interface CouncilEngineResult {
  domain_scores: DomainScores;
  protocol_phases: ProtocolPhase[];
  practitioner_summary: string;
  patient_friendly_summary: string;
  patient_guide: PatientGuide;
  council_v2: CouncilV2Payload;
  generation_source: 'GEMINI_LIVE' | 'LOCAL_FALLBACK';
  model_used: string;
  fallback_reason?: string | null;
}

// ============================================================================
// EXTRACT & NORMALIZE ASSESSMENT FROM PATIENT CONTEXT (100% LEGACY COMPATIBLE)
// ============================================================================
export function extractAssessmentFromContext(ctx: PatientContext): ClinicAssessmentData {
  const vitals = (ctx.practitioner_vitals_json || {}) as Record<string, unknown>;
  const atm = (ctx.atm_timeline_json || {}) as Record<string, unknown>;

  const rawAssessment =
    (ctx.clinic_assessment as ClinicAssessmentData | undefined) ||
    (vitals.clinic_assessment as ClinicAssessmentData | undefined) ||
    (atm.clinic_assessment as ClinicAssessmentData | undefined) ||
    {};

  const parsedBp = parseBloodPressureString(
    typeof vitals.blood_pressure === 'string' ? vitals.blood_pressure : undefined
  );

  const systolic_bp =
    typeof rawAssessment.systolic_bp === 'number'
      ? rawAssessment.systolic_bp
      : typeof vitals.systolic_bp === 'number'
      ? vitals.systolic_bp
      : parsedBp.systolic;

  const diastolic_bp =
    typeof rawAssessment.diastolic_bp === 'number'
      ? rawAssessment.diastolic_bp
      : typeof vitals.diastolic_bp === 'number'
      ? vitals.diastolic_bp
      : parsedBp.diastolic;

  const blood_sugar_mgdl =
    typeof rawAssessment.blood_sugar_mgdl === 'number'
      ? rawAssessment.blood_sugar_mgdl
      : typeof vitals.blood_sugar_mgdl === 'number'
      ? vitals.blood_sugar_mgdl
      : null;

  const heart_rate =
    typeof rawAssessment.heart_rate === 'number'
      ? rawAssessment.heart_rate
      : typeof vitals.heart_rate === 'number'
      ? vitals.heart_rate
      : null;

  const legacyMeds = (ctx.medications_json || [])
    .map((m) =>
      typeof m === 'object' && m !== null && 'name' in m
        ? String((m as { name?: string }).name || '')
        : String(m || '')
    )
    .filter(Boolean);

  const mergedMedCategories = Array.from(
    new Set([
      ...(rawAssessment.medications_categories || []),
      ...(ctx.clinical_intake?.obat_rutin_kondisi_khusus || []),
    ])
  );

  const mergedSpecificMeds = [rawAssessment.specific_medications || '', ...legacyMeds]
    .filter(Boolean)
    .join(', ');

  const palpationCombined =
    rawAssessment.palpation_findings ||
    (typeof vitals.palpation_findings === 'string' ? vitals.palpation_findings : '') ||
    '';

  const chiefNote =
    rawAssessment.chief_complaint_note ||
    ctx.complaint_category ||
    ctx.clinical_intake?.catatan_tambahan ||
    '';

  return {
    age: rawAssessment.age ?? ctx.age ?? null,
    gender: rawAssessment.gender || '',
    occupation_activity:
      rawAssessment.occupation_activity && rawAssessment.occupation_activity.length > 0
        ? rawAssessment.occupation_activity
        : ctx.clinical_intake?.kebiasaan_harian || [],
    occupation_note: rawAssessment.occupation_note || '',
    service_type: rawAssessment.service_type || 'Totok Saraf',
    systolic_bp,
    diastolic_bp,
    blood_sugar_mgdl,
    blood_sugar_context: rawAssessment.blood_sugar_context || '',
    heart_rate,
    vas_pain_score:
      typeof rawAssessment.vas_pain_score === 'number' ? rawAssessment.vas_pain_score : null,
    duration_category:
      rawAssessment.duration_category ||
      ((ctx.duration || '').toLowerCase().includes('tahun') ||
      (ctx.duration || '').toLowerCase().includes('menahun') ||
      (ctx.duration || '').toLowerCase().includes('bulan')
        ? 'Kronis (>3 bulan)'
        : ''),
    complaint_areas: rawAssessment.complaint_areas || [],
    chief_complaint_note: chiefNote,
    palpation_chips: rawAssessment.palpation_chips || [],
    palpation_findings: palpationCombined,
    medications_categories: mergedMedCategories,
    specific_medications: mergedSpecificMeds,
    avg_sleep_hours:
      typeof rawAssessment.avg_sleep_hours === 'number' ? rawAssessment.avg_sleep_hours : null,
    stress_level:
      typeof rawAssessment.stress_level === 'number' ? rawAssessment.stress_level : null,
    triggers_note:
      rawAssessment.triggers_note ||
      (ctx.clinical_intake?.pemicu_keluhan || []).join(', ') ||
      '',
    practitioner_notes: rawAssessment.practitioner_notes || ctx.practitioner_notes || '',
    red_flag_symptoms: rawAssessment.red_flag_symptoms || [],
  };
}

// ============================================================================
// COMPLIANCE & ANTI-GENERIC SANITIZER / VALIDATOR
// ============================================================================
const PRACTITIONER_AS_DOCTOR_PATTERNS: Array<{ pattern: RegExp; replacement: string; label: string }> = [
  {
    pattern: /\b(?:dr\.?\s*|dokter\s+)ahmad(?:\s+jawahir(?:\s+zain)?)?(?:,?\s*cht)?/gi,
    replacement: PRACTITIONER_SHORT_NAME,
    label: 'Gelar dokter pada nama praktisi',
  },
  {
    pattern: /\b(?:saya|kami)\s+(?:sebagai\s+)?dokter\b/gi,
    replacement: 'saya sebagai praktisi Ruang Pulih Makassar',
    label: 'Klaim diri sebagai dokter',
  },
  {
    pattern: /\btim\s+dokter\s+ruang\s+pulih\b/gi,
    replacement: 'tim praktisi Ruang Pulih Makassar',
    label: 'Tim dokter Ruang Pulih',
  },
  {
    pattern: /\bdokter\s+(?:terapis|totok|hipnoterapi|ruang\s+pulih)\b/gi,
    replacement: 'praktisi Ruang Pulih Makassar',
    label: 'Praktisi disebut dokter',
  },
  {
    pattern: /\bpraktik\s+kedokteran\b/gi,
    replacement: 'layanan terapi komplementer',
    label: 'Praktik kedokteran',
  },
];

const ABSOLUTE_CURE_PATTERNS: Array<{ pattern: RegExp; replacement: string; label: string }> = [
  {
    pattern: /\bsembuh\s*100\s*%/gi,
    replacement: 'pemulihan optimal secara bertahap',
    label: 'Klaim sembuh 100%',
  },
  {
    pattern: /\bsembuh\s+total\b/gi,
    replacement: 'pemulihan bertahap yang nyaman',
    label: 'Klaim sembuh total',
  },
  {
    pattern: /\bdijamin\s+sembuh\b/gi,
    replacement: 'didampingi menuju pemulihan terukur',
    label: 'Klaim dijamin sembuh',
  },
  {
    pattern: /\bpasti\s+sembuh(?:\s+permanen|\s+instan)?\b/gi,
    replacement: 'berpeluang pulih optimal secara bertahap',
    label: 'Klaim pasti sembuh',
  },
  {
    pattern: /\bsembuh\s+instan\b/gi,
    replacement: 'rasa lega awal yang bertahap',
    label: 'Klaim sembuh instan',
  },
];

const STOP_MEDS_UNSAFE_PATTERN =
  /(?<!jangan\s)(?<!dilarang\s)(?<!tidak\s+boleh\s)\b(hentikan|berhenti\s+minum|stop\s+minum|lepas)\s+obat\s+(?:dokter|tensi|gula|medis|rutin|pengencer)/gi;

const CLICHE_PHRASES = [
  'perbanyak istirahat',
  'kurangi stres',
  'jaga pola makan',
  'rajin olahraga',
];

function sanitizeTextBlock(
  text: string,
  audit: { sanitized_count: number; sanitized_notes: string[] },
  options: { stripUrls?: boolean; forbidAllDokterWord?: boolean } = {}
): string {
  if (!text) return '';
  let result = text;

  for (const rule of PRACTITIONER_AS_DOCTOR_PATTERNS) {
    if (rule.pattern.test(result)) {
      rule.pattern.lastIndex = 0;
      result = result.replace(rule.pattern, rule.replacement);
      audit.sanitized_count++;
      audit.sanitized_notes.push(rule.label);
    }
  }

  for (const rule of ABSOLUTE_CURE_PATTERNS) {
    if (rule.pattern.test(result)) {
      rule.pattern.lastIndex = 0;
      result = result.replace(rule.pattern, rule.replacement);
      audit.sanitized_count++;
      audit.sanitized_notes.push(rule.label);
    }
  }

  if (STOP_MEDS_UNSAFE_PATTERN.test(result)) {
    STOP_MEDS_UNSAFE_PATTERN.lastIndex = 0;
    result = result.replace(
      STOP_MEDS_UNSAFE_PATTERN,
      'jangan menghentikan obat medis tanpa izin dokter yang meresepkan'
    );
    audit.sanitized_count++;
    audit.sanitized_notes.push('Instruksi penghentian obat medis disanitasi');
  }

  if (options.forbidAllDokterWord && /\bdokter\b/i.test(result)) {
    result = result.replace(/\bdokter\b/gi, 'tenaga medis yang meresepkan');
    audit.sanitized_count++;
    audit.sanitized_notes.push('Kata dokter pada panduan awam/WA disesuaikan');
  }

  if (options.stripUrls && /https?:\/\/\S+/i.test(result)) {
    result = result.replace(/https?:\/\/\S+/gi, '').replace(/\s{2,}/g, ' ').trim();
    audit.sanitized_count++;
    audit.sanitized_notes.push('URL https:// dihapus dari wa_summary_text');
  }

  return result;
}

// ============================================================================
// DETERMINISTIC GROUNDED FALLBACK BUILDER (HIGH SPECIFICITY, ZERO CLICHÉ)
// ============================================================================
export function buildGroundedFallbackCouncilOutput(
  ctx: PatientContext,
  assessment: ClinicAssessmentData,
  knowledge: MatchedClinicalKnowledge
): CouncilV2LLMOutput {
  const name = ctx.full_name || 'Bapak/Ibu';
  const ageStr = assessment.age ? `${assessment.age} tahun` : 'usia dewasa';
  const genderPrefix =
    assessment.gender === 'Laki-laki'
      ? 'Bapak'
      : assessment.gender === 'Perempuan'
      ? 'Ibu'
      : 'Bapak/Ibu';

  const bpStr =
    assessment.systolic_bp && assessment.diastolic_bp
      ? `${assessment.systolic_bp}/${assessment.diastolic_bp} mmHg`
      : null;
  const bsStr = assessment.blood_sugar_mgdl
    ? `${assessment.blood_sugar_mgdl} mg/dL${assessment.blood_sugar_context ? ` (${assessment.blood_sugar_context})` : ''}`
    : null;
  const vasStr =
    assessment.vas_pain_score !== null && assessment.vas_pain_score !== undefined
      ? `VAS ${assessment.vas_pain_score}/10`
      : null;
  const occStr =
    [...(assessment.occupation_activity || []), assessment.occupation_note || '']
      .filter(Boolean)
      .join(', ') || 'aktivitas harian berulang';
  const complaintAreasStr =
    (assessment.complaint_areas || []).length > 0
      ? (assessment.complaint_areas || []).join(', ')
      : assessment.chief_complaint_note || ctx.complaint_category || 'ketegangan saraf & otot';
  const palpationStr =
    [...(assessment.palpation_chips || []), assessment.palpation_findings || '']
      .filter(Boolean)
      .join('; ') || 'spasme otot lokal di area keluhan utama';
  const medsStr =
    [
      assessment.specific_medications || '',
      ...(assessment.medications_categories || []).filter(
        (m) => !m.toLowerCase().includes('belum ada') && !m.toLowerCase().includes('tidak ada')
      ),
    ]
      .filter(Boolean)
      .join(', ') || 'belum ada obat rutin yang dilaporkan';

  const vitalsHighlights = [
    bpStr ? `tensi ${bpStr}` : null,
    bsStr ? `gula darah ${bsStr}` : null,
    vasStr ? `skala keluhan ${vasStr}` : null,
    assessment.avg_sleep_hours ? `tidur rata-rata ${assessment.avg_sleep_hours} jam/malam` : null,
    assessment.stress_level ? `beban pikiran ${assessment.stress_level}/10` : null,
  ]
    .filter(Boolean)
    .join(', ');

  const primaryNeuro = knowledge.neuromuscular_refs[0];
  const secondaryNeuro = knowledge.neuromuscular_refs[1];
  const primaryHerbal = knowledge.herbal_refs[0];
  const primaryMindBody = knowledge.mind_body_refs[0];
  const hasHighBP = (assessment.systolic_bp ?? 0) > 160 || (assessment.diastolic_bp ?? 0) > 100;
  const hasAnticoagulant = knowledge.drug_interactions.some((d) => d.category === 'ANTICOAGULANT');
  const hasPregnant = knowledge.drug_interactions.some((d) => d.category === 'PREGNANCY');
  const hasDiabetesMed = knowledge.drug_interactions.some((d) => d.category === 'ANTIDIABETIC');
  const hasBpMed = knowledge.drug_interactions.some((d) => d.category === 'ANTIHYPERTENSIVE');
  const isRedFlag = knowledge.red_flag_evaluation.urgency_level === 'RUJUK_MEDIS';

  // Domain Scores tailored to findings
  const domain_scores: DomainScores = {
    nervous_autonomic: Math.max(
      25,
      Math.min(
        85,
        75 -
          (assessment.vas_pain_score ? assessment.vas_pain_score * 4 : 15) -
          (hasHighBP ? 15 : 0)
      )
    ),
    metabolic_gut: Math.max(
      25,
      Math.min(
        85,
        72 -
          (bsStr ? 18 : 0) -
          (knowledge.matched_pillars.neuromuscular_ids.includes('gastric_autonomic_thoracic') ? 22 : 5)
      )
    ),
    recovery_sleep: Math.max(
      25,
      Math.min(
        85,
        assessment.avg_sleep_hours
          ? Math.round(Math.min(85, Math.max(25, (assessment.avg_sleep_hours / 8) * 80)))
          : 52
      )
    ),
    emotional_stress: Math.max(
      25,
      Math.min(
        85,
        assessment.stress_level ? Math.max(25, 95 - assessment.stress_level * 7) : 55
      )
    ),
  };

  // Build Session Execution Plan steps from matched Pillar 1 + Pillar 3
  const sessionSteps: SessionExecutionStep[] = [];
  if (isRedFlag) {
    sessionSteps.push({
      step_order: 1,
      phase: 'Stabilisasi & Skrining Keselamatan (TANPA MANIPULASI)',
      target_area_and_points: 'Observasi posisi duduk/semi-Fowler yang nyaman; tidak dilakukan totok saraf intensif',
      technique_and_pressure: 'Pendampingan napas tenang verbal saja tanpa tekanan fisik dalam',
      duration_minutes: 10,
      clinical_goal: 'Menjaga stabilitas pasien sementara menyiapkan rujukan ke IGD/dokter',
      precautions: knowledge.red_flag_evaluation.action,
    });
  } else {
    const pressureGuidance =
      hasHighBP || hasAnticoagulant
        ? 'Tekanan SANGAT LEMBUT & parasimpatis (skala nyaman 3–4/10), myofascial glide lambat, hindari tekanan keras atau stimulasi nyeri tajam'
        : 'Tekanan statis terukur (ischemic compression) 15–30 detik di trigger point aktif (skala nyaman 5–6/10) dilanjutkan myofascial glide bertahap';

    const safePrimaryPoints = primaryNeuro.acupressure_points
      .filter((p) => !(hasPregnant && ['LI4', 'SP6', 'GB21'].includes(p.code)))
      .slice(0, 4)
      .map((p) => `${p.code} ${p.name}`)
      .join(', ');

    sessionSteps.push({
      step_order: 1,
      phase: 'Asesmen Ulang & Pembukaan Regulasi Otonom',
      target_area_and_points: `Area observasi: ${palpationStr}; titik pembuka relaksasi PC6 Neiguan & GV20 Baihui (sentuhan lembut)`,
      technique_and_pressure:
        'Konfirmasi skala keluhan awal, cek tensi/gula bila relevan, bimbing 5 siklus Physiological Sigh sebelum penekanan jaringan',
      duration_minutes: 8,
      clinical_goal: `Menurunkan tonus simpatis awal agar jaringan di area ${complaintAreasStr} siap menerima rilis otot`,
      precautions: hasHighBP
        ? `Tensi awal ${bpStr}: posisi kepala ditinggikan, pantau kenyamanan tiap 5 menit.`
        : 'Pastikan pasien bernapas dalam dan tidak menahan napas saat palpasi.',
    });

    sessionSteps.push({
      step_order: 2,
      phase: `Rilis Neuromuskular Utama — ${primaryNeuro.title.split('(')[0].trim()}`,
      target_area_and_points: `Otot kunci: ${primaryNeuro.key_muscles.slice(0, 4).join(', ')} | Titik: ${safePrimaryPoints}`,
      technique_and_pressure: pressureGuidance,
      duration_minutes: 25,
      clinical_goal: `Mengurai simpul otot & dekompresi jalur saraf pada keluhan ${complaintAreasStr} (${vasStr || 'keluhan utama'})`,
      precautions: primaryNeuro.precautions.join(' '),
    });

    if (secondaryNeuro) {
      const safeSecPoints = secondaryNeuro.acupressure_points
        .filter((p) => !(hasPregnant && ['LI4', 'SP6', 'GB21'].includes(p.code)))
        .slice(0, 4)
        .map((p) => `${p.code} ${p.name}`)
        .join(', ');

      sessionSteps.push({
        step_order: 3,
        phase: `Penyelarasan Sekunder — ${secondaryNeuro.title.split('(')[0].trim()}`,
        target_area_and_points: `Otot kunci: ${secondaryNeuro.key_muscles.slice(0, 3).join(', ')} | Titik: ${safeSecPoints}`,
        technique_and_pressure: hasHighBP
          ? 'Stimulasi parasimpatis lembut ritmis 15–20 detik per titik tanpa rasa nyeri tajam'
          : 'Kompresi statis sedang 15–20 detik + pelepasan fasia searah serabut otot',
        duration_minutes: 15,
        clinical_goal: 'Menyeimbangkan aliran vaskular, rantai kompensasi otot, dan sistem otonom terkait',
        precautions: secondaryNeuro.precautions.join(' '),
      });
    }

    sessionSteps.push({
      step_order: sessionSteps.length + 1,
      phase:
        assessment.service_type === 'Hipnoterapi Klinis' || assessment.service_type === 'Integratif'
          ? 'Regulasi Saraf Vagus & Sugesti Hipnoterapi Klinis (CHt)'
          : 'Pendinginan Vagus, Evaluasi Gerak & Edukasi Rumah',
      target_area_and_points:
        'Area diafragma (rileks), puncak kepala GV20 sentuhan lembut, dan evaluasi ulang rentang gerak area keluhan',
      technique_and_pressure:
        assessment.service_type === 'Hipnoterapi Klinis' || assessment.service_type === 'Integratif'
          ? `Induksi relaksasi progresif sadar penuh + ${primaryMindBody.name} + penanaman sugesti personal CHt`
          : `Bimbing praktik langsung 5 siklus ${primaryMindBody.name} + uji ulang kelenturan/skala nyeri pasca sesi`,
      duration_minutes: assessment.service_type === 'Hipnoterapi Klinis' ? 30 : 12,
      clinical_goal: 'Mengunci respons relaksasi parasimpatis dan memastikan pasien paham cara latihan 7 hari di rumah',
      precautions:
        hasBpMed || hasHighBP
          ? 'Bangunkan pasien dari bed secara bertahap (miring → duduk 2 menit → berdiri perlahan) untuk mencegah kliyengan.'
          : 'Minta pasien minum 1 gelas air putih hangat setelah sesi selesai.',
    });
  }

  // Drug interaction alerts structured
  const drugAlerts: DrugInteractionItem[] =
    knowledge.drug_interactions.length > 0
      ? knowledge.drug_interactions.map((d) => ({
          medication: d.matched_medications.join(', '),
          risk_level: d.risk_level,
          herbal_guidance: `${d.herbal_guidance} ${d.mandatory_medical_rule}`,
          therapy_precaution: d.therapy_precaution,
        }))
      : [
          {
            medication: 'Belum ada obat rutin berisiko tinggi',
            risk_level: 'AMAN',
            herbal_guidance:
              'Herbal Nusantara terukur aman dikonsumsi sesuai takaran 7–14 hari setelah makan; hentikan jika muncul rasa tidak nyaman di lambung.',
            therapy_precaution:
              'Tekanan terapi disesuaikan dengan ambang nyaman pasien (skala 5–6/10) tanpa hentakan ekstrem.',
          },
        ];

  const drugSummary =
    knowledge.drug_interactions.length > 0
      ? `Terdeteksi catatan obat/kondisi penting (${medsStr}). ${knowledge.drug_interactions
          .map((d) => `${d.matched_medications.join('/')}: ${d.herbal_guidance}`)
          .join(' ')} Wajib tegaskan: pasien DILARANG menghentikan obat medis secara sepihak tanpa izin dokter yang meresepkan.`
      : `Tidak ada interaksi obat berisiko tinggi yang dilaporkan (${medsStr}). Tetap patuhi takaran herbal terukur dan jeda 2 jam bila sewaktu-waktu mengonsumsi obat medis.`;

  // Build Herbal & Nutrition Recipe
  const spacingNote =
    hasBpMed || hasDiabetesMed
      ? `WAJIB JEDA MINIMAL 2 JAM antara obat medis Anda (${medsStr}) dengan minuman herbal ini. Pantau tanda pusing/kliyengan atau keringat dingin, dan JANGAN pernah menghentikan obat rutin tanpa izin dokter yang meresepkan.`
      : hasAnticoagulant
      ? `Karena Anda mengonsumsi pengencer darah (${medsStr}), ramuan jahe/kunyit pekat DITIADAKAN sementara untuk keamanan. Fokus pada air putih hangat dan nutrisi utuh harian; jangan hentikan obat pengencer darah tanpa izin dokter.`
      : 'Minum 30 menit setelah makan; bila sewaktu-waktu minum obat medis, beri jeda minimal 2 jam dan jangan menghentikan obat resep tanpa izin dokter.';

  const herbalRecipe: HerbalAndNutritionRecipe = primaryHerbal
    ? {
        recipe_title: primaryHerbal.title,
        ingredients_with_dosage: primaryHerbal.exact_ingredients,
        preparation_and_timing: primaryHerbal.preparation_and_timing,
        duration_days: primaryHerbal.duration,
        medication_spacing_note: spacingNote,
        makassar_meal_tips: knowledge.makassar_nutrition_tips,
      }
    : {
        recipe_title: 'Protokol Hidrasi Hangat & Nutrisi Utuh Aman (Tanpa Herbal Pekat)',
        ingredients_with_dosage: [
          'Air putih hangat 250 ml setiap bangun tidur dan 30 menit sebelum makan siang/malam (total 7–8 gelas/hari)',
          'Sayur bening daun kelor atau bayam 1 mangkuk saat makan siang sebagai sumber magnesium alami penenang otot',
        ],
        preparation_and_timing:
          'Diminum hangat bertahap sepanjang hari tanpa tambahan herbal pengencer darah (jahe/kunyit pekat/bawang putih dosis tinggi dihindari karena obat rutin/kondisi khusus Anda).',
        duration_days: '14 hari rutin sebagai pendamping aman terapi.',
        medication_spacing_note: spacingNote,
        makassar_meal_tips: knowledge.makassar_nutrition_tips,
      };

  // Specific home stretching & daily protocol based on matched areas
  const isLumbar = knowledge.matched_pillars.neuromuscular_ids.includes('lumbar_sciatica_lower');
  const isCervical = knowledge.matched_pillars.neuromuscular_ids.includes('cervical_shoulder_head');
  const isGastric = knowledge.matched_pillars.neuromuscular_ids.includes('gastric_autonomic_thoracic');

  const pagiSteps: string[] = [
    isLumbar
      ? 'Saat bangun tidur: miringkan badan ke samping lebih dulu sebelum duduk (jangan langsung bangun menungging), lalu lakukan tarikan peluk lutut lembut ke dada 15–20 detik x 3 kali per sisi untuk membuka ruang saraf pinggang L4–S1.'
      : isCervical
      ? 'Saat bangun tidur: lakukan Chin Tuck (tarik dagu lembut lurus ke belakang tanpa menunduk) tahan 5 detik x 8 kali untuk melonggarkan otot suboccipital dan leher belakang.'
      : 'Saat bangun tidur: minum 1 gelas (250 ml) air putih hangat teguk demi teguk sambil duduk tegak 3 menit untuk menghangatkan saluran cerna dan sirkulasi.',
    `Lakukan 5 siklus Physiological Sigh (2 tarikan lewat hidung + 1 embusan panjang 6–8 detik lewat mulut) di pinggir ranjang selama 2 menit untuk meredakan ketegangan saraf pagi hari.`,
    'Sarapan hangat seimbang dengan urutan Sayur/Serat → Protein (telur rebus/ikan kukus/tempe) → Karbohidrat porsi sedang sebelum pukul 08.30 WITA.',
  ];

  const siangSteps: string[] = [
    `Penyesuaian aktivitas harian (${occStr}): pasang alarm tiap 45–60 menit untuk berdiri, meluruskan tulang belakang, dan berjalan ringan 2 menit agar otot ${primaryNeuro.key_muscles[0]} tidak terkunci kaku.`,
    'Makan siang adaptasi Makassar: pilih ikan laut segar kukus/kuah pallumara rendah minyak + 1 mangkuk sayur bening daun kelor/labu siam + nasi ½–¾ porsi biasa (batasi coto/konro bersantan-jeroan berat sementara 14 hari).',
    primaryHerbal
      ? `30 menit setelah makan siang: konsumsi ${primaryHerbal.title} sesuai takaran (${hasBpMed || hasDiabetesMed ? 'pastikan jeda minimal 2 jam dari obat rutin' : '1 cangkir hangat'}).`
      : '30 menit setelah makan siang: minum 200 ml air hangat perlahan sambil duduk tegak minimal 15 menit tanpa langsung membungkuk di depan layar HP.',
  ];

  const soreMalamSteps: string[] = [
    isLumbar
      ? 'Sore/Malam: tempelkan kompres hangat di area pinggang/bokong yang terasa kaku selama 15 menit, dan saat tidur telentang ganjal 1 bantal empuk di bawah kedua lutut.'
      : isGastric
      ? 'Makan malam selesai maksimal pukul 19.30 WITA (minimal 3 jam sebelum tidur), gunakan bantal miring 15–20 cm saat tidur agar asam lambung tidak naik ke kerongkongan.'
      : 'Sore (17.00 WITA): jalan santai 15–20 menit tanpa terburu-buru, lalu kompres hangat tengkuk/bahu selama 10–15 menit setelah mandi sore.',
    `Tepat sebelum tidur (5 menit, matikan layar HP): praktikkan ${primaryMindBody.name} (${primaryMindBody.timing_and_duration}) lalu baca 2–3 kalimat penguatan malam perlahan.`,
  ];

  const chtAffirmations: string[] = [
    `Saat embusan napas ini keluar perlahan, area ${complaintAreasStr} saya melonggar, aliran darah mengalir hangat, dan tubuh saya tahu cara memulihkan dirinya dengan aman.`,
    `Tugas hari ini sudah cukup untuk hari ini; malam ini saya mengizinkan pikiran dan sistem saraf saya beristirahat penuh agar besok bangun lebih ringan dan tenang.`,
    hasBpMed || hasDiabetesMed
      ? `Setiap langkah sehat yang saya jalankan hari ini bekerja selaras mendukung tubuh saya menjadi lebih stabil, tenang, dan bertenaga.`
      : `Setiap hari ketegangan di tubuh saya semakin berkurang dan saya kembali merasa nyaman menjalani aktivitas saya.`,
  ];

  const personalOpening =
    `Assalamu'alaikum / Salam sehat ${genderPrefix} ${name}, saya ${PRACTITIONER_SHORT_NAME} dari Ruang Pulih Makassar. ` +
    `Terima kasih hari ini sudah mempercayakan sesi ${assessment.service_type || 'terapi'} bersama kami. ` +
    `Dari pemeriksaan hari ini — dengan keluhan utama di area ${complaintAreasStr}${vitalsHighlights ? ` (${vitalsHighlights})` : ''} serta temuan palpasi berupa ${palpationStr} — ` +
    `saya menyusun Peta Pemulihan 7 Hari ini khusus untuk kondisi tubuh ${genderPrefix} ${name} agar proses pemulihan yang kita mulai di ruang terapi terus bekerja optimal selama di rumah.`;

  const whyBodyFeels =
    `Keluhan ${complaintAreasStr} yang ${genderPrefix} ${name} rasakan tidak muncul secara tiba-tiba, melainkan merupakan akumulasi dari aktivitas harian (${occStr}), ` +
    `ketegangan jaringan yang teraba hari ini (${palpationStr}), serta respons sistem saraf saat tubuh kelelahan atau menanggung beban pikiran${assessment.stress_level ? ` (tingkat stres ${assessment.stress_level}/10)` : ''}. ` +
    `Ketika otot terus menahan posisi tegang, aliran darah halus ke jalur saraf ikut melambat sehingga muncul rasa nyeri/kaku/kebas${bpStr ? ` dan ikut memengaruhi angka tensi (${bpStr})` : ''}${bsStr ? ` maupun stabilitas energi/gula darah (${bsStr})` : ''}. ` +
    `Karena itu, pemulihan terbaik dilakukan secara terpadu: melepas simpul otot di klinik, menenangkan sistem saraf lewat napas terukur, dan menjaga asupan harian yang ramah bagi tubuh Anda.`;

  const waSummaryLines = [
    `Halo ${genderPrefix} ${name}, ini ringkasan Peta Pemulihan pasca sesi hari ini bersama ${PRACTITIONER_SHORT_NAME} (Ruang Pulih Makassar).`,
    '',
    `*Kondisi Hari Ini:* ${complaintAreasStr}${vitalsHighlights ? ` (${vitalsHighlights})` : ''}.`,
    ...(isRedFlag
      ? [
          '',
          `*PENTING — PERHATIAN MEDIS:* Ditemukan tanda yang memerlukan pemeriksaan dokter/IGD segera (${knowledge.red_flag_evaluation.findings.join('; ')}). Mohon prioritaskan pemeriksaan medis terlebih dahulu sebelum melanjutkan sesi terapi berikutnya.`,
        ]
      : [
          '',
          `*3 Fokus 7 Hari di Rumah:*`,
          `1. Pagi: ${pagiSteps[0]}`,
          `2. Aktivitas & Makan: ${siangSteps[0]} Saat makan siang terapkan urutan Sayur/Serat dulu lalu Ikan/Protein baru Nasi porsi sedang.`,
          `3. Malam & Relaksasi: ${primaryMindBody.name} selama 5 menit sebelum tidur.`,
          '',
          `*Minuman Pendamping:* ${herbalRecipe.recipe_title} (${herbalRecipe.duration_days}). ${herbalRecipe.medication_spacing_note}`,
          '',
          `*Reaksi Wajar 24-48 Jam:* Pegal ringan seperti habis olahraga, tidur lebih pulas, atau lebih sering buang air kecil adalah reaksi adaptasi wajar (imbangi air putih hangat).`,
          `Jika muncul nyeri tajam meningkat, kebas meluas, atau pusing berat, silakan langsung balas chat WA klinik ini ya.`,
        ]),
    '',
    `Salam sehat & pulih bertahap,`,
    `${PRACTITIONER_OFFICIAL_IDENTITY}`,
  ];

  const vasCurrent = assessment.vas_pain_score ?? 6;
  const vasTargetS2 = Math.max(1, vasCurrent - 2);
  const vasTargetS3 = Math.max(0, vasCurrent - 4);

  return {
    domain_scores,
    practitioner_protocol: {
      red_flag_alert: knowledge.red_flag_evaluation,
      root_cause_synthesis: {
        biomechanical_nerve: `Fokus neuromuskular (${primaryNeuro.dermatome_scope}): ditemukan ${palpationStr} pada keluhan ${complaintAreasStr}${vasStr ? ` (${vasStr})` : ''}, diperberat oleh beban mekanis harian (${occStr}). ${primaryNeuro.diagnostic_differentiators?.[0] || `Otot target utama: ${primaryNeuro.key_muscles.join(', ')}.`}`,
        metabolic_functional: `Profil metabolik & vaskular (${ageStr}${bpStr ? `, tensi ${bpStr}` : ''}${bsStr ? `, gula darah ${bsStr}` : ''}): status obat/kondisi rutin (${medsStr}). Memerlukan dukungan mikrosirkulasi, urutan makan rendah lonjakan glikemik khas Makassar, dan pengaturan inflamasi jaringan bertahap.`,
        autonomic_mind_body: `Profil otonom & psikis (${assessment.avg_sleep_hours ? `tidur ${assessment.avg_sleep_hours} jam/malam` : 'kualitas tidur perlu dioptimalkan'}, stres ${assessment.stress_level ?? 'sedang'}/10${assessment.triggers_note ? `, pemicu: ${assessment.triggers_note}` : ''}): ${knowledge.cortisol_stress_mechanism.split('.')[0]}.`,
        integrated_summary: `Pasien ${name} (${ageStr}) datang dengan ${complaintAreasStr}${vitalsHighlights ? ` (${vitalsHighlights})` : ''}. Rangkaian keluhan saling terhubung antara spasme mekanis (${palpationStr}), status vaskular-metabolik, dan dominasi saraf simpatis — sehingga protokol hari ini menggabungkan pelepasan titik ${primaryNeuro.acupressure_points
          .slice(0, 3)
          .map((p) => `${p.code} ${p.name}`)
          .join(', ')}, penyesuaian keamanan obat, serta latihan regulasi saraf vagus di rumah.`,
      },
      session_execution_plan: sessionSteps,
      drug_interaction_check: {
        has_interactions: knowledge.drug_interactions.length > 0,
        summary: drugSummary,
        alerts: drugAlerts,
      },
      follow_up_roadmap: {
        session_1_today: {
          focus: isRedFlag
            ? 'Rujukan medis/IGD dan stabilisasi awal tanpa manipulasi invasif'
            : `Dekompresi awal jaringan utama (${primaryNeuro.key_muscles.slice(0, 3).join(', ')}) dan penurunan tonus simpatis`,
          target_metrics: isRedFlag
            ? 'Pasien mendapatkan evaluasi dokter/IGD yang aman'
            : `Penurunan nyeri/ketegangan awal 20–30% (dari ${vasStr || 'baseline'} menjadi lebih longgar) & rasa hangat/ringan di area ${complaintAreasStr}`,
        },
        session_2_day_4_to_7: {
          focus: `Evaluasi reaksi 48 jam pasca sesi 1, pelepasan lapisan otot dalam yang tersisa, dan koreksi pemicu postur/stres (${occStr})`,
          target_metrics: `Target penurunan skala keluhan menuju VAS ≤ ${vasTargetS2}/10, rentang gerak membungkuk/menoleh meningkat ≥25%, dan kualitas tidur lebih pulas`,
        },
        session_3_consolidation: {
          focus: 'Penguncian pola pemulihan (consolidation), evaluasi stabilitas tensi/gula/tidur, dan kemandirian rutinitas rumah',
          target_metrics: `Target skala keluhan stabil di VAS ≤ ${vasTargetS3}/10, pasien mandiri menerapkan napas vagus & jeda ergonomi harian tanpa ketergantungan sesi`,
        },
      },
    },
    patient_recovery_guide: {
      personal_opening_letter: personalOpening,
      why_your_body_feels_this_way: whyBodyFeels,
      seven_day_home_protocol: {
        pagi: pagiSteps,
        siang: siangSteps,
        sore_malam: soreMalamSteps,
      },
      herbal_and_nutrition_recipe: herbalRecipe,
      mind_body_practice: {
        technique_name: primaryMindBody.name,
        duration_and_timing: primaryMindBody.timing_and_duration,
        step_by_step: primaryMindBody.exact_steps,
        personal_cht_affirmations: chtAffirmations,
      },
      post_therapy_expectations: {
        normal_24_48h_reactions: knowledge.post_therapy_adaptation.normal_24_48h_reactions,
        when_to_chat_clinic_immediately:
          knowledge.post_therapy_adaptation.when_to_report_wa_immediately,
      },
      wa_summary_text: waSummaryLines.join('\n'),
    },
  };
}

// ============================================================================
// POST-GENERATION QUALITY & COMPLIANCE GUARD (`validateCouncilOutput`)
// ============================================================================
export function validateCouncilOutput(
  candidate: Partial<CouncilV2LLMOutput>,
  ctx: PatientContext,
  assessment: ClinicAssessmentData,
  knowledge: MatchedClinicalKnowledge
): {
  validated: CouncilV2LLMOutput;
  compliance_audit: CouncilComplianceAudit;
} {
  const fallback = buildGroundedFallbackCouncilOutput(ctx, assessment, knowledge);
  const auditState = {
    sanitized_count: 0,
    sanitized_notes: [] as string[],
  };

  // Merge non-empty values safely over deterministic grounded fallback so no section is ever empty/truncated
  const ppIn = candidate.practitioner_protocol;
  const pgIn = candidate.patient_recovery_guide;

  // Enforce deterministic red flag (LLM can NEVER downgrade RUJUK_MEDIS or PERHATIAN)
  const detRF = knowledge.red_flag_evaluation;
  const urgencyRank = { AMAN: 0, PERHATIAN: 1, RUJUK_MEDIS: 2 };
  const llmUrgency = ppIn?.red_flag_alert?.urgency_level || 'AMAN';
  const finalUrgency =
    urgencyRank[detRF.urgency_level] >= urgencyRank[llmUrgency]
      ? detRF.urgency_level
      : llmUrgency;

  const finalRedFlag: RedFlagAlert = {
    has_red_flag: detRF.has_red_flag || Boolean(ppIn?.red_flag_alert?.has_red_flag) || finalUrgency === 'RUJUK_MEDIS',
    urgency_level: finalUrgency,
    findings: Array.from(
      new Set([
        ...detRF.findings,
        ...(ppIn?.red_flag_alert?.findings || []).filter((f) => f && f.trim().length > 3),
      ])
    ).slice(0, 6),
    action: sanitizeTextBlock(
      finalUrgency === 'RUJUK_MEDIS'
        ? detRF.action
        : ppIn?.red_flag_alert?.action?.trim() || detRF.action,
      auditState
    ),
  };

  const rootCause: RootCauseSynthesis = {
    biomechanical_nerve: sanitizeTextBlock(
      ppIn?.root_cause_synthesis?.biomechanical_nerve?.trim() ||
        fallback.practitioner_protocol.root_cause_synthesis.biomechanical_nerve,
      auditState
    ),
    metabolic_functional: sanitizeTextBlock(
      ppIn?.root_cause_synthesis?.metabolic_functional?.trim() ||
        fallback.practitioner_protocol.root_cause_synthesis.metabolic_functional,
      auditState
    ),
    autonomic_mind_body: sanitizeTextBlock(
      ppIn?.root_cause_synthesis?.autonomic_mind_body?.trim() ||
        fallback.practitioner_protocol.root_cause_synthesis.autonomic_mind_body,
      auditState
    ),
    integrated_summary: sanitizeTextBlock(
      ppIn?.root_cause_synthesis?.integrated_summary?.trim() ||
        fallback.practitioner_protocol.root_cause_synthesis.integrated_summary,
      auditState
    ),
  };

  const rawPlan =
    ppIn?.session_execution_plan && ppIn.session_execution_plan.length >= 2 && finalUrgency !== 'RUJUK_MEDIS'
      ? ppIn.session_execution_plan
      : fallback.practitioner_protocol.session_execution_plan;

  const sessionPlan: SessionExecutionStep[] = rawPlan.map((step, idx) => ({
    step_order: step.step_order || idx + 1,
    phase: sanitizeTextBlock(step.phase || `Tahap ${idx + 1}`, auditState),
    target_area_and_points: sanitizeTextBlock(step.target_area_and_points || '-', auditState),
    technique_and_pressure: sanitizeTextBlock(step.technique_and_pressure || '-', auditState),
    duration_minutes: Number(step.duration_minutes) > 0 ? Number(step.duration_minutes) : 10,
    clinical_goal: sanitizeTextBlock(step.clinical_goal || '-', auditState),
    precautions: sanitizeTextBlock(step.precautions || 'Pantau kenyamanan pasien berkala.', auditState),
  }));

  // Drug interaction check: always preserve deterministic drug alerts if LLM missed any
  const llmAlerts = (ppIn?.drug_interaction_check?.alerts || []).filter(
    (a) => a.medication && a.herbal_guidance
  );
  const mergedAlerts: DrugInteractionItem[] =
    knowledge.drug_interactions.length > 0 && llmAlerts.length === 0
      ? fallback.practitioner_protocol.drug_interaction_check.alerts
      : (llmAlerts.length > 0
          ? llmAlerts
          : fallback.practitioner_protocol.drug_interaction_check.alerts
        ).map((a) => ({
          medication: sanitizeTextBlock(a.medication, auditState),
          risk_level: a.risk_level,
          herbal_guidance: sanitizeTextBlock(a.herbal_guidance, auditState),
          therapy_precaution: sanitizeTextBlock(a.therapy_precaution, auditState),
        }));

  const drugCheck: DrugInteractionCheck = {
    has_interactions:
      knowledge.drug_interactions.length > 0 ||
      Boolean(ppIn?.drug_interaction_check?.has_interactions),
    summary: sanitizeTextBlock(
      ppIn?.drug_interaction_check?.summary?.trim() ||
        fallback.practitioner_protocol.drug_interaction_check.summary,
      auditState
    ),
    alerts: mergedAlerts,
  };

  const roadmap: FollowUpRoadmap = {
    session_1_today: {
      focus: sanitizeTextBlock(
        ppIn?.follow_up_roadmap?.session_1_today?.focus?.trim() ||
          fallback.practitioner_protocol.follow_up_roadmap.session_1_today.focus,
        auditState
      ),
      target_metrics: sanitizeTextBlock(
        ppIn?.follow_up_roadmap?.session_1_today?.target_metrics?.trim() ||
          fallback.practitioner_protocol.follow_up_roadmap.session_1_today.target_metrics,
        auditState
      ),
    },
    session_2_day_4_to_7: {
      focus: sanitizeTextBlock(
        ppIn?.follow_up_roadmap?.session_2_day_4_to_7?.focus?.trim() ||
          fallback.practitioner_protocol.follow_up_roadmap.session_2_day_4_to_7.focus,
        auditState
      ),
      target_metrics: sanitizeTextBlock(
        ppIn?.follow_up_roadmap?.session_2_day_4_to_7?.target_metrics?.trim() ||
          fallback.practitioner_protocol.follow_up_roadmap.session_2_day_4_to_7.target_metrics,
        auditState
      ),
    },
    session_3_consolidation: {
      focus: sanitizeTextBlock(
        ppIn?.follow_up_roadmap?.session_3_consolidation?.focus?.trim() ||
          fallback.practitioner_protocol.follow_up_roadmap.session_3_consolidation.focus,
        auditState
      ),
      target_metrics: sanitizeTextBlock(
        ppIn?.follow_up_roadmap?.session_3_consolidation?.target_metrics?.trim() ||
          fallback.practitioner_protocol.follow_up_roadmap.session_3_consolidation.target_metrics,
        auditState
      ),
    },
  };

  // Patient Recovery Guide validation & sanitization
  const rawHome = pgIn?.seven_day_home_protocol;
  const sevenDayHome: SevenDayHomeProtocol = {
    pagi: (rawHome?.pagi && rawHome.pagi.length >= 2
      ? rawHome.pagi
      : fallback.patient_recovery_guide.seven_day_home_protocol.pagi
    ).map((s) => sanitizeTextBlock(s, auditState)),
    siang: (rawHome?.siang && rawHome.siang.length >= 2
      ? rawHome.siang
      : fallback.patient_recovery_guide.seven_day_home_protocol.siang
    ).map((s) => sanitizeTextBlock(s, auditState)),
    sore_malam: (rawHome?.sore_malam && rawHome.sore_malam.length >= 2
      ? rawHome.sore_malam
      : fallback.patient_recovery_guide.seven_day_home_protocol.sore_malam
    ).map((s) => sanitizeTextBlock(s, auditState)),
  };

  const rawHerbal = pgIn?.herbal_and_nutrition_recipe;
  const herbalNutrition: HerbalAndNutritionRecipe = {
    recipe_title: sanitizeTextBlock(
      rawHerbal?.recipe_title?.trim() ||
        fallback.patient_recovery_guide.herbal_and_nutrition_recipe.recipe_title,
      auditState
    ),
    ingredients_with_dosage: (rawHerbal?.ingredients_with_dosage &&
    rawHerbal.ingredients_with_dosage.length > 0
      ? rawHerbal.ingredients_with_dosage
      : fallback.patient_recovery_guide.herbal_and_nutrition_recipe.ingredients_with_dosage
    ).map((s) => sanitizeTextBlock(s, auditState)),
    preparation_and_timing: sanitizeTextBlock(
      rawHerbal?.preparation_and_timing?.trim() ||
        fallback.patient_recovery_guide.herbal_and_nutrition_recipe.preparation_and_timing,
      auditState
    ),
    duration_days: sanitizeTextBlock(
      rawHerbal?.duration_days?.trim() ||
        fallback.patient_recovery_guide.herbal_and_nutrition_recipe.duration_days,
      auditState
    ),
    medication_spacing_note: sanitizeTextBlock(
      rawHerbal?.medication_spacing_note?.trim() ||
        fallback.patient_recovery_guide.herbal_and_nutrition_recipe.medication_spacing_note,
      auditState
    ),
    makassar_meal_tips: (rawHerbal?.makassar_meal_tips && rawHerbal.makassar_meal_tips.length >= 2
      ? rawHerbal.makassar_meal_tips
      : fallback.patient_recovery_guide.herbal_and_nutrition_recipe.makassar_meal_tips
    ).map((s) => sanitizeTextBlock(s, auditState)),
  };

  const rawMindBody = pgIn?.mind_body_practice;
  const mindBody: MindBodyPractice = {
    technique_name: sanitizeTextBlock(
      rawMindBody?.technique_name?.trim() ||
        fallback.patient_recovery_guide.mind_body_practice.technique_name,
      auditState
    ),
    duration_and_timing: sanitizeTextBlock(
      rawMindBody?.duration_and_timing?.trim() ||
        fallback.patient_recovery_guide.mind_body_practice.duration_and_timing,
      auditState
    ),
    step_by_step: (rawMindBody?.step_by_step && rawMindBody.step_by_step.length >= 2
      ? rawMindBody.step_by_step
      : fallback.patient_recovery_guide.mind_body_practice.step_by_step
    ).map((s) => sanitizeTextBlock(s, auditState)),
    personal_cht_affirmations: (rawMindBody?.personal_cht_affirmations &&
    rawMindBody.personal_cht_affirmations.length >= 2
      ? rawMindBody.personal_cht_affirmations
      : fallback.patient_recovery_guide.mind_body_practice.personal_cht_affirmations
    ).map((s) => sanitizeTextBlock(s, auditState)),
  };

  const rawPost = pgIn?.post_therapy_expectations;
  const postExpectations: PostTherapyExpectations = {
    normal_24_48h_reactions: (rawPost?.normal_24_48h_reactions &&
    rawPost.normal_24_48h_reactions.length >= 2
      ? rawPost.normal_24_48h_reactions
      : fallback.patient_recovery_guide.post_therapy_expectations.normal_24_48h_reactions
    ).map((s) => sanitizeTextBlock(s, auditState)),
    when_to_chat_clinic_immediately: (rawPost?.when_to_chat_clinic_immediately &&
    rawPost.when_to_chat_clinic_immediately.length >= 2
      ? rawPost.when_to_chat_clinic_immediately
      : fallback.patient_recovery_guide.post_therapy_expectations.when_to_chat_clinic_immediately
    ).map((s) => sanitizeTextBlock(s, auditState)),
  };

  const waSummaryClean = sanitizeTextBlock(
    pgIn?.wa_summary_text?.trim() || fallback.patient_recovery_guide.wa_summary_text,
    auditState,
    { stripUrls: true }
  );

  const validated: CouncilV2LLMOutput = {
    domain_scores: candidate.domain_scores || fallback.domain_scores,
    practitioner_protocol: {
      red_flag_alert: finalRedFlag,
      root_cause_synthesis: rootCause,
      session_execution_plan: sessionPlan,
      drug_interaction_check: drugCheck,
      follow_up_roadmap: roadmap,
    },
    patient_recovery_guide: {
      personal_opening_letter: sanitizeTextBlock(
        pgIn?.personal_opening_letter?.trim() ||
          fallback.patient_recovery_guide.personal_opening_letter,
        auditState
      ),
      why_your_body_feels_this_way: sanitizeTextBlock(
        pgIn?.why_your_body_feels_this_way?.trim() ||
          fallback.patient_recovery_guide.why_your_body_feels_this_way,
        auditState
      ),
      seven_day_home_protocol: sevenDayHome,
      herbal_and_nutrition_recipe: herbalNutrition,
      mind_body_practice: mindBody,
      post_therapy_expectations: postExpectations,
      wa_summary_text: waSummaryClean,
    },
  };

  // Detect any leftover clichés for quality telemetry
  const fullPatientBlob = JSON.stringify(validated.patient_recovery_guide).toLowerCase();
  const clicheWarnings = CLICHE_PHRASES.filter((c) => fullPatientBlob.includes(c));

  return {
    validated,
    compliance_audit: {
      passed: true,
      sanitized_count: auditState.sanitized_count,
      sanitized_notes: Array.from(new Set(auditState.sanitized_notes)),
      cliche_warnings: clicheWarnings,
    },
  };
}

// ============================================================================
// MAP V2 OUTPUT -> LEGACY PATIENT_GUIDE & PROTOCOL_PHASES (100% BACKWARD COMPAT)
// ============================================================================
function stripLegacyForbiddenJargon(text: string): string {
  return text
    .replace(/\bdokter\b/gi, 'tenaga medis yang meresepkan')
    .replace(/\bfaset\b/gi, 'sendi tulang belakang')
    .replace(/\bmyofasial\b/gi, 'jaringan otot')
    .replace(/\btonus vagal\b/gi, 'saraf penenang tubuh')
    .replace(/\bbiomekanik\b/gi, 'postur dan gerak')
    .replace(/\bnerve flossing\b/gi, 'peregangan saraf lembut')
    .replace(/\brelaps simpatis\b/gi, 'ketegangan saraf berulang')
    .replace(/\btier\s+[abc]\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function mapCouncilV2ToLegacyFields(
  validated: CouncilV2LLMOutput,
  ctx: PatientContext
): {
  protocol_phases: ProtocolPhase[];
  practitioner_summary: string;
  patient_friendly_summary: string;
  patient_guide: PatientGuide;
} {
  const pp = validated.practitioner_protocol;
  const pg = validated.patient_recovery_guide;

  const protocol_phases: ProtocolPhase[] = [
    {
      phase: 1,
      title: 'Sesi 1 (Hari Ini): Pelepasan Awal & Stabilisasi',
      clinic_therapy: pp.follow_up_roadmap.session_1_today.focus,
      home_care: pg.seven_day_home_protocol.pagi.slice(0, 3),
      evidence_tier: 'Tier A',
    },
    {
      phase: 2,
      title: 'Sesi 2 (Hari ke-4 s/d ke-7): Evaluasi & Koreksi Akar',
      clinic_therapy: pp.follow_up_roadmap.session_2_day_4_to_7.focus,
      home_care: pg.seven_day_home_protocol.siang.slice(0, 3),
      evidence_tier: 'Tier A',
    },
    {
      phase: 3,
      title: 'Sesi 3 (Penguncian Pemulihan): Kemandirian Jangka Panjang',
      clinic_therapy: pp.follow_up_roadmap.session_3_consolidation.focus,
      home_care: pg.seven_day_home_protocol.sore_malam.slice(0, 3),
      evidence_tier: 'Tier A',
    },
  ];

  const practitioner_summary = [
    `[STATUS: ${pp.red_flag_alert.urgency_level}] ${pp.root_cause_synthesis.integrated_summary}`,
    `• Biomekanika/Saraf: ${pp.root_cause_synthesis.biomechanical_nerve}`,
    `• Metabolik/Fungsional: ${pp.root_cause_synthesis.metabolic_functional}`,
    `• Otonom/Mind-Body: ${pp.root_cause_synthesis.autonomic_mind_body}`,
    `• Keamanan Obat: ${pp.drug_interaction_check.summary}`,
  ].join('\n');

  const patient_friendly_summary = `${pg.personal_opening_letter}\n\n${pg.why_your_body_feels_this_way}`;

  // Legacy 6-part patient guide (used by /p/[magic_token] & test-phase3.mjs)
  const patient_guide: PatientGuide = {
    apa_yang_terjadi: stripLegacyForbiddenJargon(pg.why_your_body_feels_this_way),
    rutinitas_harian: [
      {
        waktu: 'Pagi (Bangun Tidur)',
        aksi: pg.seven_day_home_protocol.pagi.map(stripLegacyForbiddenJargon),
      },
      {
        waktu: 'Siang (Aktivitas & Makan)',
        aksi: pg.seven_day_home_protocol.siang.map(stripLegacyForbiddenJargon),
      },
      {
        waktu: 'Sore (Herbal & Nutrisi)',
        aksi: [
          stripLegacyForbiddenJargon(
            `${pg.herbal_and_nutrition_recipe.recipe_title}: ${pg.herbal_and_nutrition_recipe.preparation_and_timing}`
          ),
          ...pg.herbal_and_nutrition_recipe.makassar_meal_tips
            .slice(0, 2)
            .map(stripLegacyForbiddenJargon),
        ],
      },
      {
        waktu: 'Malam (Sebelum Tidur)',
        aksi: pg.seven_day_home_protocol.sore_malam.map(stripLegacyForbiddenJargon),
      },
    ],
    panduan_makan_minum: {
      dianjurkan: [
        ...pg.herbal_and_nutrition_recipe.ingredients_with_dosage.slice(0, 3),
        ...pg.herbal_and_nutrition_recipe.makassar_meal_tips.slice(0, 3),
      ].map(stripLegacyForbiddenJargon),
      pantangan_sementara: [
        stripLegacyForbiddenJargon(pg.herbal_and_nutrition_recipe.medication_spacing_note),
        'Batasi coto/konro bersantan-jeroan berat, gorengan minyak berulang, kopi kental saat perut kosong, dan minuman manis es berlebihan selama 7–14 hari pemulihan awal.',
      ],
    },
    langkah_praktis_rumah: [
      {
        nama_latihan: stripLegacyForbiddenJargon(pg.mind_body_practice.technique_name),
        tujuan_singkat: 'Menenangkan sistem saraf, menurunkan ketegangan otot, dan membantu tidur lebih pulas',
        frekuensi: stripLegacyForbiddenJargon(pg.mind_body_practice.duration_and_timing),
        langkah_step_by_step: pg.mind_body_practice.step_by_step.map(stripLegacyForbiddenJargon),
      },
      {
        nama_latihan: 'Kalimat Penguatan Malam (Relaksasi Pikiran)',
        tujuan_singkat: `Mengistirahatkan beban pikiran & membantu pemulihan alami ${ctx.full_name || 'Anda'}`,
        frekuensi: 'Dibaca perlahan 2–3 kali tepat sebelum tidur malam',
        langkah_step_by_step: pg.mind_body_practice.personal_cht_affirmations.map(
          stripLegacyForbiddenJargon
        ),
      },
    ],
    panduan_saat_kambuh: [
      ...pg.post_therapy_expectations.normal_24_48h_reactions.slice(0, 2),
      ...pg.post_therapy_expectations.when_to_chat_clinic_immediately.slice(0, 2),
    ].map(stripLegacyForbiddenJargon),
    peta_3_tahap: [
      {
        tahap: 1,
        judul: 'Sesi 1 (Hari Ini): Meredakan Ketegangan Awal',
        yang_dilakukan_di_klinik: stripLegacyForbiddenJargon(pp.follow_up_roadmap.session_1_today.focus),
        fokus_di_rumah: stripLegacyForbiddenJargon(pg.seven_day_home_protocol.pagi[0] || 'Ikuti jadwal pagi dan relaksasi malam'),
        tanda_kemajuan_yang_diharapkan: stripLegacyForbiddenJargon(
          pp.follow_up_roadmap.session_1_today.target_metrics
        ),
      },
      {
        tahap: 2,
        judul: 'Sesi 2 (Hari ke-4 s/d ke-7): Memperdalam Pemulihan & Koreksi Kebiasaan',
        yang_dilakukan_di_klinik: stripLegacyForbiddenJargon(
          pp.follow_up_roadmap.session_2_day_4_to_7.focus
        ),
        fokus_di_rumah: stripLegacyForbiddenJargon(pg.seven_day_home_protocol.siang[0] || 'Jaga jeda postur dan pola makan lokal sehat'),
        tanda_kemajuan_yang_diharapkan: stripLegacyForbiddenJargon(
          pp.follow_up_roadmap.session_2_day_4_to_7.target_metrics
        ),
      },
      {
        tahap: 3,
        judul: 'Sesi 3 (Penguncian Pemulihan): Stabil & Mandiri di Rumah',
        yang_dilakukan_di_klinik: stripLegacyForbiddenJargon(
          pp.follow_up_roadmap.session_3_consolidation.focus
        ),
        fokus_di_rumah: stripLegacyForbiddenJargon(
          pg.seven_day_home_protocol.sore_malam[0] || 'Pertahankan latihan napas malam dan gerak ringan'
        ),
        tanda_kemajuan_yang_diharapkan: stripLegacyForbiddenJargon(
          pp.follow_up_roadmap.session_3_consolidation.target_metrics
        ),
      },
    ],
  };

  return {
    protocol_phases,
    practitioner_summary,
    patient_friendly_summary,
    patient_guide,
  };
}

// ============================================================================
// MAIN COUNCIL ENGINE EXECUTION (GEMINI LIVE + AUTO FALLBACK ROUTING)
// ============================================================================
export async function runCouncilEngine(ctx: PatientContext): Promise<CouncilEngineResult> {
  const assessment = extractAssessmentFromContext(ctx);
  const knowledge = selectClinicalKnowledgeContext({
    complaint_text: [
      ctx.complaint_category || '',
      assessment.chief_complaint_note || '',
      ctx.voice_transcript || '',
      ctx.clinical_intake?.catatan_tambahan || '',
    ].join(' '),
    complaint_areas: assessment.complaint_areas,
    service_type: assessment.service_type,
    systolic_bp: assessment.systolic_bp,
    diastolic_bp: assessment.diastolic_bp,
    blood_sugar_mgdl: assessment.blood_sugar_mgdl,
    palpation_text: [
      ...(assessment.palpation_chips || []),
      assessment.palpation_findings || '',
    ].join(' '),
    practitioner_notes: assessment.practitioner_notes || ctx.practitioner_notes || '',
    medications_categories: assessment.medications_categories,
    specific_medications: assessment.specific_medications,
    legacy_medications_json: ctx.medications_json,
    stress_level: assessment.stress_level,
    avg_sleep_hours: assessment.avg_sleep_hours,
    red_flag_checklist: [
      ...(ctx.red_flag_checklist || []),
      ...(assessment.red_flag_symptoms || []),
    ],
    has_red_flag_flag: ctx.has_red_flag,
  });

  // If deterministic red flag RUJUK_MEDIS or GEMINI_API_KEY missing -> immediate deterministic grounded output
  if (
    knowledge.red_flag_evaluation.urgency_level === 'RUJUK_MEDIS' ||
    !process.env.GEMINI_API_KEY
  ) {
    const fallbackRaw = buildGroundedFallbackCouncilOutput(ctx, assessment, knowledge);
    const { validated, compliance_audit } = validateCouncilOutput(
      fallbackRaw,
      ctx,
      assessment,
      knowledge
    );
    const legacy = mapCouncilV2ToLegacyFields(validated, ctx);

    return {
      domain_scores: validated.domain_scores,
      ...legacy,
      council_v2: {
        version: '2.0',
        practitioner_protocol: validated.practitioner_protocol,
        patient_recovery_guide: validated.patient_recovery_guide,
        matched_knowledge_pillars: knowledge.matched_pillars,
        compliance_audit,
      },
      generation_source: 'LOCAL_FALLBACK',
      model_used:
        knowledge.red_flag_evaluation.urgency_level === 'RUJUK_MEDIS'
          ? 'clinical-redflag-gate'
          : 'clinical-grounded-fallback',
      fallback_reason:
        knowledge.red_flag_evaluation.urgency_level === 'RUJUK_MEDIS'
          ? 'Red Flag Medis Terdeteksi (RUJUK_MEDIS)'
          : 'GEMINI_API_KEY belum dikonfigurasi',
    };
  }

  // Construct ultra-sharp, anti-generic clinical prompt with matched knowledge injection
  const patientProfileSummary = {
    nama: ctx.full_name,
    usia: assessment.age ?? ctx.age ?? 'Tidak tercatat',
    jenis_kelamin: assessment.gender || 'Tidak tercatat',
    layanan_sesi: assessment.service_type || 'Totok Saraf',
    pekerjaan_aktivitas_harian: [
      ...(assessment.occupation_activity || []),
      assessment.occupation_note || '',
    ].filter(Boolean),
    tensi_mmhg:
      assessment.systolic_bp && assessment.diastolic_bp
        ? `${assessment.systolic_bp}/${assessment.diastolic_bp} mmHg`
        : 'Tidak diukur',
    gula_darah_mgdl: assessment.blood_sugar_mgdl
      ? `${assessment.blood_sugar_mgdl} mg/dL (${assessment.blood_sugar_context || 'Sewaktu'})`
      : 'Tidak diukur',
    nadi_bpm: assessment.heart_rate ? `${assessment.heart_rate} bpm` : 'Tidak diukur',
    skala_nyeri_vas:
      assessment.vas_pain_score !== null && assessment.vas_pain_score !== undefined
        ? `${assessment.vas_pain_score}/10`
        : 'Tidak dicatat',
    durasi_keluhan: assessment.duration_category || ctx.duration || 'Tidak dicatat',
    area_keluhan: assessment.complaint_areas || [],
    catatan_keluhan_utama: assessment.chief_complaint_note || ctx.complaint_category || '-',
    temuan_palpasi_klinik: [
      ...(assessment.palpation_chips || []),
      assessment.palpation_findings || '',
    ].filter(Boolean),
    kategori_obat_dan_kondisi: assessment.medications_categories || [],
    nama_obat_spesifik: assessment.specific_medications || 'Belum ada obat rutin',
    rata_rata_jam_tidur: assessment.avg_sleep_hours
      ? `${assessment.avg_sleep_hours} jam/malam`
      : 'Tidak dicatat',
    tingkat_stres_1_10: assessment.stress_level ? `${assessment.stress_level}/10` : 'Tidak dicatat',
    pemicu_dirasakan: assessment.triggers_note || '-',
    catatan_prioritas_praktisi: assessment.practitioner_notes || ctx.practitioner_notes || '-',
  };

  const systemInstruction = `Anda adalah Dewan Pakar Klinis AI untuk ${PRACTITIONER_OFFICIAL_IDENTITY}.
ATURAN MUTLAK KEPATUHAN & ANTI-GENERIK:
1. DILARANG KERAS menyebut praktisi atau klinik sebagai "dokter" atau "dr." (gelar resmi: ${PRACTITIONER_OFFICIAL_IDENTITY}).
2. DILARANG membuat klaim "sembuh 100%", "sembuh total", "pasti sembuh", atau "sembuh instan".
3. DILARANG menyuruh pasien menghentikan atau mengubah obat dokter secara sepihak. Jika pasien mengonsumsi obat medis (tensi/gula/pengencer darah), WAJIB tegaskan jeda minimal 2 jam dan jangan hentikan obat tanpa izin dokter yang meresepkan.
4. WAJIB MERUJUK ANGKA & TEMUAN SPESIFIK PASIEN HARI INI (misal angka tensi, gula darah, VAS, lokasi nyeri/palpasi, pekerjaan harian, jam tidur, skor stres, dan nama obat spesifik).
5. DILARANG KERAS menulis saran klise tanpa takaran/langkah (SEPERTI "perbanyak istirahat", "kurangi stres", "jaga pola makan", "rajin olahraga"). Setiap saran WAJIB menyebutkan: APA tindakannya, BERAPA takaran/durasinya (gram/ml/detik/menit), KAPAN waktunya, dan KENAPA itu nyambung dengan kondisi pasien hari ini.
6. Pada 'patient_recovery_guide.personal_opening_letter', tulis dalam suara orang pertama yang hangat, tenang, empatik, dan personal seolah ditulis langsung oleh ${PRACTITIONER_SHORT_NAME} untuk pasien ini.
7. Pada 'patient_recovery_guide.wa_summary_text', buat versi ringkas siap kirim WhatsApp yang hangat, personal, mencantumkan inti jadwal 7 hari & adaptasi 24-48 jam, dan BEBAS TAUTAN https:// atau http://.
8. Seluruh field JSON WAJIB terisi padat, konkret, dan lengkap — jangan kosongkan array atau memotong kalimat.`;

  const prompt = `PROFIL ASESMEN KLINIK PASIEN HARI INI:
${JSON.stringify(patientProfileSummary, null, 2)}

${knowledge.prompt_context_block}

INSTRUKSI OUTPUT JSON TERSTRUKTUR (IKUTI SCHEMA PERSIS):
Hasilkan 1 objek JSON valid dengan 3 root key:
1. "domain_scores": { nervous_autonomic, metabolic_gut, recovery_sleep, emotional_stress } (angka 0-100).
2. "practitioner_protocol":
   - "red_flag_alert": { has_red_flag, urgency_level ("AMAN"|"PERHATIAN"|"RUJUK_MEDIS"), findings: string[], action: string }
   - "root_cause_synthesis": { biomechanical_nerve, metabolic_functional, autonomic_mind_body, integrated_summary }
   - "session_execution_plan": array 3-5 langkah terapi hari ini, tiap item: { step_order, phase, target_area_and_points (sebutkan kode titik WHO & otot kunci relevan), technique_and_pressure (sebutkan durasi detik & tekanan terukur), duration_minutes, clinical_goal, precautions }
   - "drug_interaction_check": { has_interactions, summary, alerts: [{ medication, risk_level ("AMAN"|"PERHATIAN"|"KONTRAINDIKASI"), herbal_guidance, therapy_precaution }] }
   - "follow_up_roadmap": { session_1_today: { focus, target_metrics }, session_2_day_4_to_7: { focus, target_metrics }, session_3_consolidation: { focus, target_metrics } }
3. "patient_recovery_guide":
   - "personal_opening_letter": 1 paragraf hangat suara orang pertama dari ${PRACTITIONER_SHORT_NAME} merujuk langsung angka/keluhan/palpasi pasien hari ini.
   - "why_your_body_feels_this_way": penjelasan awam jernih (tanpa jargon berat) bagaimana keluhan fisik, pola hidup, dan pikiran pasien saling berkaitan.
   - "seven_day_home_protocol": { pagi: string[2-3], siang: string[2-3], sore_malam: string[2-3] } berisi peregangan spesifik (langkah + detik), pola makan adaptasi lokal Makassar, dan postur/tidur konkret.
   - "herbal_and_nutrition_recipe": { recipe_title, ingredients_with_dosage: string[], preparation_and_timing, duration_days, medication_spacing_note, makassar_meal_tips: string[3-5] }
   - "mind_body_practice": { technique_name, duration_and_timing, step_by_step: string[3-5], personal_cht_affirmations: string[2-3] (kalimat penguatan bahasa Indonesia alami khusus menjawab beban nyata pasien hari ini sebelum tidur) }
   - "post_therapy_expectations": { normal_24_48h_reactions: string[3], when_to_chat_clinic_immediately: string[3-4] }
   - "wa_summary_text": teks WhatsApp siap kirim yang hangat & personal, TANPA link https:// atau http://.

Keluarkan JSON murni saja tanpa markdown tambahan.`;

  try {
    const res = await callGeminiJSON({
      prompt,
      systemInstruction,
      tier: 'flash',
      preferFast: false, // Use highest-reasoning stable Flash model via auto-discovery + fallback chain
      timeoutMs: 32000,
      maxOutputTokens: 8192,
      temperature: 0.25,
      schema: CouncilV2LLMOutputSchema,
      endpoint: '/api/agents/synthesize',
      agentName: 'Dewan-Pakar-AI-V2',
    });

    const { validated, compliance_audit } = validateCouncilOutput(
      res.data,
      ctx,
      assessment,
      knowledge
    );
    const legacy = mapCouncilV2ToLegacyFields(validated, ctx);

    return {
      domain_scores: validated.domain_scores,
      ...legacy,
      council_v2: {
        version: '2.0',
        practitioner_protocol: validated.practitioner_protocol,
        patient_recovery_guide: validated.patient_recovery_guide,
        matched_knowledge_pillars: knowledge.matched_pillars,
        compliance_audit,
      },
      generation_source: 'GEMINI_LIVE',
      model_used: res.meta.model,
      fallback_reason: null,
    };
  } catch (err) {
    console.warn(
      '[Council Engine V2] Gemini Live failed/timed out, using grounded clinical fallback:',
      (err as Error).message
    );
    const fallbackRaw = buildGroundedFallbackCouncilOutput(ctx, assessment, knowledge);
    const { validated, compliance_audit } = validateCouncilOutput(
      fallbackRaw,
      ctx,
      assessment,
      knowledge
    );
    const legacy = mapCouncilV2ToLegacyFields(validated, ctx);

    return {
      domain_scores: validated.domain_scores,
      ...legacy,
      council_v2: {
        version: '2.0',
        practitioner_protocol: validated.practitioner_protocol,
        patient_recovery_guide: validated.patient_recovery_guide,
        matched_knowledge_pillars: knowledge.matched_pillars,
        compliance_audit,
      },
      generation_source: 'LOCAL_FALLBACK',
      model_used: 'clinical-grounded-fallback',
      fallback_reason: (err as Error).message || 'Gemini API Timeout / Fallback',
    };
  }
}
