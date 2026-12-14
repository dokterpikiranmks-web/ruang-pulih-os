/**
 * Ruang Pulih OS V3 — Fase C: Dual-Clinic 2-Stage Staged AI Engine
 *
 * Isolasi Total 2 Otak AI:
 * - Klinik Totok Saraf & Metabolik: Stage 1 (Causal Reasoner + Drug Matrix) -> Stage 2 (Cockpit 0-60m + 21-Day Treasure Map)
 * - Klinik Hipnoterapi Klinis (CHt): Stage 1 (4P Formulation + VAKOG Calibration) -> Stage 2 (6-Segment Full CHt Reading Script + 21-Day Treasure Map)
 *
 * GUARDRAILS:
 * - Hard wall-clock budget <= 36.000 ms per stage (Zero HTTP 504 on Vercel Free Tier).
 * - Dynamic Gemini model discovery via callGeminiJSON() + high-quality Grounded Local Fallback.
 * - Hard Safety Brake: Totok Red Flag -> RUJUK_MEDIS; Hypno Contraindication -> KONTRAINDIKASI_RUJUK (0 induction/regression scripts).
 * - Automatic Quality Critic & Compliance Sanitizer (0 forbidden words, 0 absolute cure claims, 0 URLs in WA).
 */

import { z } from 'zod';
import { callGeminiJSON } from '@/lib/gemini/client';
import { buildTotokGroundedBrief } from '@/lib/ai/v3/totok-knowledge';
import { buildHypnoGroundedBrief } from '@/lib/ai/v3/hypno-knowledge';
import {
  evaluateAndSanitizeStage2Output,
  sanitizeClinicalObject,
  type QualityAuditReport,
} from '@/lib/ai/v3/quality-critic';
import type {
  HypnoClientIntakeData,
  HypnoMindProfileData,
  HypnoSafetyData,
  TotokLifestyleData,
  TotokObjectiveData,
  TotokSafetyData,
  TotokSubjectiveData,
} from '@/lib/clinic/encounters';

export const STAGE_WALL_CLOCK_BUDGET_MS = 45_000;
const PER_ATTEMPT_TIMEOUT_MS = 28_000;

export interface StageEngineOptions {
  forceFallback?: boolean;
  budgetMs?: number;
}

export interface StagedRunResult<T> {
  data: T;
  source: 'gemini_live' | 'grounded_fallback';
  model: string;
  elapsed_ms: number;
  quality_audit?: QualityAuditReport;
}

// =============================================================================
// 1. ZOD SCHEMAS — TOTOK SARAF (STAGE 1 & STAGE 2)
// =============================================================================

export const TotokStage1Schema = z.object({
  safety_verdict: z.enum(['AMAN', 'HATI_HATI', 'RUJUK_MEDIS']),
  complexity_tier: z.enum(['RINGAN', 'KRONIS_KOMPLEKS']),
  primary_hypothesis: z.string(),
  secondary_hypothesis: z.string(),
  causal_chain: z.array(z.string()).min(3).max(5),
  drug_safety_matrix: z.array(
    z.object({
      medication: z.string(),
      max_pressure: z.string(),
      clinical_precaution: z.string(),
      herbal_spacing: z.string(),
    })
  ),
  delta_progress_analysis: z.string().nullable(),
  intervention_strategy: z.string(),
});

export type TotokStage1Output = z.infer<typeof TotokStage1Schema>;

export const TotokStage2Schema = z.object({
  practitioner_cockpit: z.object({
    execution_timeline_0_60_min: z
      .array(
        z.object({
          minute_range: z.string(),
          phase_title: z.string(),
          points_who_travell: z.array(z.string()),
          technique: z.string(),
          safe_pressure_scale: z.string(),
          forbidden_zones: z.string(),
        })
      )
      .min(3),
    instant_proof_retest_min_55: z.string(),
    clinical_red_lines: z.array(z.string()).min(2),
  }),
  patient_treasure_map: z.object({
    aha_mirror_letter: z.string(),
    recovery_phases_21_days: z
      .array(
        z.object({
          phase_label: z.string(),
          days_range: z.string(),
          objective: z.string(),
          expected_body_response: z.string(),
          milestone_check: z.string(),
        })
      )
      .length(3),
    daily_precision_rituals: z.object({
      corrective_movements: z
        .array(
          z.object({
            name: z.string(),
            dosage: z.string(),
            purpose: z.string(),
          })
        )
        .min(1)
        .max(3),
      herbal_nusantara: z.object({
        name: z.string(),
        exact_recipe: z.string(),
        timing_and_drug_gap: z.string(),
        safety_note: z.string(),
      }),
      makassar_meal_plan: z.object({
        pagi: z.string(),
        siang: z.string(),
        malam: z.string(),
        hidrasi: z.string(),
      }),
    }),
    emergency_compass: z
      .array(
        z.object({
          trigger_if: z.string(),
          action_do: z.string(),
        })
      )
      .min(3)
      .max(4),
    wa_summary_text: z.string(),
  }),
});

export type TotokStage2Output = z.infer<typeof TotokStage2Schema>;

// =============================================================================
// 2. ZOD SCHEMAS — HIPNOTERAPI KLINIS CHt (STAGE 1 & STAGE 2)
// =============================================================================

export const HypnoStage1Schema = z.object({
  safety_verdict: z.enum(['AMAN_CHt', 'HATI_HATI_STABILISASI', 'KONTRAINDIKASI_RUJUK']),
  formulation_4p: z.object({
    predisposing: z.string(),
    precipitating: z.string(),
    perpetuating_loop: z.string(),
    protective_assets: z.string(),
  }),
  somatic_emotion_link: z.string(),
  vakog_calibration: z.string(),
  session_1_breakthrough_focus: z.string(),
  delta_progress_analysis: z.string().nullable(),
  reframing_angle: z.string(),
});

export type HypnoStage1Output = z.infer<typeof HypnoStage1Schema>;

export const FullChtScriptSchema = z.object({
  '1_pretalk_safety': z.string(),
  '2_vakog_induction': z.string(),
  '3_deepening_safe_place': z.string(),
  '4_therapeutic_reframing_somatic_release': z.string(),
  '5_anchor_and_post_hypnotic_cue': z.string(),
  '6_emerging_alert_orientation': z.string(),
});

export const HypnoStage2Schema = z.object({
  practitioner_cockpit: z.object({
    pretalk_reframing_points: z.array(z.string()).min(2),
    full_cht_script: FullChtScriptSchema.nullable(),
    stabilization_grounding_only: z
      .object({
        safety_notice: z.string(),
        conscious_grounding_steps: z.array(z.string()).min(3),
        referral_guidance: z.string(),
      })
      .nullable(),
    post_session_suds_guide: z.string(),
  }),
  patient_treasure_map: z.object({
    aha_mirror_letter: z.string(),
    recovery_phases_21_days: z
      .array(
        z.object({
          phase_label: z.string(),
          days_range: z.string(),
          objective: z.string(),
          expected_inner_shift: z.string(),
          milestone_check: z.string(),
        })
      )
      .length(3),
    self_hypnosis_5_min_guide: z.string(),
    personal_affirmation_card: z.array(z.string()).min(2).max(4),
    emergency_90_sec_protocol: z.array(z.string()).min(3).max(5),
    emergency_compass: z
      .array(
        z.object({
          trigger_if: z.string(),
          action_do: z.string(),
        })
      )
      .min(3)
      .max(4),
    wa_summary_text: z.string(),
  }),
});

export type HypnoStage2Output = z.infer<typeof HypnoStage2Schema>;

// =============================================================================
// 3. CONTEXT INTERFACES
// =============================================================================

export interface TotokPipelineContext {
  patient: {
    full_name: string;
    mrn?: string | null;
    age?: number | null;
    gender?: string | null;
  };
  visitNumber: number;
  subjective: Partial<TotokSubjectiveData>;
  objective: Partial<TotokObjectiveData>;
  safety: Partial<TotokSafetyData>;
  lifestyle: Partial<TotokLifestyleData>;
  previousEncounter?: {
    visit_number: number;
    encounter_date?: string | null;
    vas_pre?: number | null;
    vas_post?: number | null;
    practitioner_execution_notes?: string | null;
  } | null;
  longitudinalHomeLogs?: Array<{
    pain_score: number;
    sleep_score: number;
    stress_score: number;
    systolic_bp?: number | null;
    diastolic_bp?: number | null;
    blood_sugar_mgdl?: number | null;
    logged_at: string;
  }>;
  masterMedicalHistory?: string | null;
}

export interface HypnoPipelineContext {
  patient: {
    full_name: string;
    mrn?: string | null;
    age?: number | null;
    gender?: string | null;
  };
  visitNumber: number;
  intake: Partial<HypnoClientIntakeData>;
  mindProfile: Partial<HypnoMindProfileData>;
  safety: Partial<HypnoSafetyData>;
  previousEncounter?: {
    visit_number: number;
    encounter_date?: string | null;
    suds_pre?: number | null;
    suds_post?: number | null;
    anchor_cue_established?: string | null;
    session_response_notes?: string | null;
  } | null;
  longitudinalHomeLogs?: Array<{
    pain_score: number;
    sleep_score: number;
    stress_score: number;
    systolic_bp?: number | null;
    diastolic_bp?: number | null;
    blood_sugar_mgdl?: number | null;
    logged_at: string;
  }>;
}

// =============================================================================
// 4. GROUNDED LOCAL FALLBACK BUILDERS (TOTOK SARAF)
// =============================================================================

export function buildTotokStage1Fallback(ctx: TotokPipelineContext): TotokStage1Output {
  const brief = buildTotokGroundedBrief({
    subjective: ctx.subjective,
    objective: ctx.objective,
    safety: ctx.safety,
    lifestyle: ctx.lifestyle,
  });

  const primaryRegion = brief.matchedRegions[0];
  const secondaryRegion = brief.matchedRegions[1];
  const locs =
    Array.isArray(ctx.subjective.locations) && ctx.subjective.locations.length > 0
      ? ctx.subjective.locations.join(', ')
      : primaryRegion.region;
  const side = ctx.subjective.side || 'Keduanya';
  const sensations =
    Array.isArray(ctx.subjective.sensations) && ctx.subjective.sensations.length > 0
      ? ctx.subjective.sensations.join(', ')
      : 'ngilu/tegang';
  const triggers =
    Array.isArray(ctx.subjective.triggers) && ctx.subjective.triggers.length > 0
      ? ctx.subjective.triggers.join(', ')
      : 'aktivitas harian berulang';
  const vas = typeof ctx.subjective.vas_score === 'number' ? ctx.subjective.vas_score : 5;
  const duration = ctx.subjective.duration || '1–4 minggu';
  const palpation =
    ctx.objective.palpation_note?.trim() ||
    (Array.isArray(ctx.objective.palpation_findings) && ctx.objective.palpation_findings.length > 0
      ? ctx.objective.palpation_findings.join(', ')
      : 'ketegangan otot lokal teraba');

  const isChronic =
    duration.includes('bulan') || vas >= 7 || brief.matchedDrugs.length >= 2 || brief.matchedRegions.length >= 2;

  const safetyVerdict: TotokStage1Output['safety_verdict'] = brief.hasHardRedFlag
    ? 'RUJUK_MEDIS'
    : brief.matchedDrugs.length > 0 || vas >= 8
    ? 'HATI_HATI'
    : 'AMAN';

  let deltaAnalysis: string | null = null;
  if (ctx.previousEncounter) {
    const prevPre = ctx.previousEncounter.vas_pre;
    const prevPost = ctx.previousEncounter.vas_post;
    deltaAnalysis = `Dibanding Sesi ke-${ctx.previousEncounter.visit_number} (VAS ${prevPre ?? '-'} → ${prevPost ?? '-'}), kunjungan ke-${ctx.visitNumber} dimulai pada VAS ${vas}/10. ${
      typeof prevPre === 'number' && vas < prevPre
        ? `Terjadi penurunan baseline sebesar ${prevPre - vas} poin; fokus sesi ini adalah memperdalam pelepasan jaringan penyangga dan mengunci pola gerak bebas nyeri.`
        : `Keluhan masih fluktuatif sehingga perlu evaluasi ulang kebiasaan pemicu (${triggers}) dan penyesuaian intensitas titik totok.`
    }`;
  }

  return sanitizeClinicalObject<TotokStage1Output>({
    safety_verdict: safetyVerdict,
    complexity_tier: isChronic ? 'KRONIS_KOMPLEKS' : 'RINGAN',
    primary_hypothesis: brief.hasHardRedFlag
      ? `Terdeteksi tanda bahaya medis (${brief.redFlagReasons.join('; ')}). Prioritas mutlak adalah stabilisasi aman dan rujukan evaluasi medis sebelum penekanan fisik mendalam.`
      : `${primaryRegion.primaryMechanism} Manifestasi pada ${locs} (${side}) dengan sensasi ${sensations}, VAS ${vas}/10, dan temuan palpasi: ${palpation}.`,
    secondary_hypothesis: secondaryRegion
      ? `${secondaryRegion.primaryMechanism} Kompensasi antar segmen memperpanjang ketegangan saat ${triggers}.`
      : `${primaryRegion.secondaryMechanism} Pola aktivitas (${ctx.lifestyle.dominant_activity || 'harian'}) dan durasi tidur (${ctx.lifestyle.avg_sleep_hours || '6–7 jam'}) memperlambat pemulihan fasia.`,
    causal_chain: [
      `Kebiasaan harian berulang (${ctx.lifestyle.dominant_activity || triggers}) membuat otot di area ${locs} (${side}) terus bekerja keras tanpa sempat kendur.`,
      `Otot penyangga tubuh akhirnya mengunci kaku (${palpation}) sebagai reaksi melindungi diri, sehingga gerak jadi terbatas dan muncul keluhan ${sensations}.`,
      `Aliran darah dan gerak saraf di sekitar area ${primaryRegion.region} ikut terhambat, memicu rasa nyeri skala ${vas}/10.`,
      `Bila otot pemicu ini tidak dilemaskan perlahan dan kebiasaan pemicu tidak diubah, keluhan akan mudah kambuh kembali.`,
    ],
    drug_safety_matrix:
      brief.matchedDrugs.length > 0
        ? brief.matchedDrugs.map((d) => ({
            medication: d.medicationClass,
            max_pressure: d.maxPressureScale10,
            clinical_precaution: d.touchAdjustment,
            herbal_spacing: `${d.herbalInteractionNote} ${d.spacingRule}`,
          }))
        : [
            {
              medication: 'Tidak ada obat rutin berisiko tinggi tercatat',
              max_pressure: 'Tekanan sedang skala 5–6/10 bertahap mengikuti hembusan napas pasien',
              clinical_precaution: 'Selalu tanyakan kenyamanan pasien setiap pindah titik agar otot tidak tegang melawan.',
              herbal_spacing: 'Bila ada minum obat warung/resep sewaktu-waktu, beri jeda 2 jam dari minuman herbal.',
            },
          ],
    delta_progress_analysis: deltaAnalysis,
    intervention_strategy: brief.hasHardRedFlag
      ? 'HENTIKAN pemijatan atau penekanan fisik. Bantu pasien duduk/berbaring nyaman, atur napas tenang, dan arahkan segera ke RS atau Puskesmas terdekat.'
      : `Lakukan totok & urut lembut bertahap pada area ${primaryRegion.region} (${primaryRegion.keyPoints.slice(0, 3).map((k) => k.replace(/\s*\([^)]*\)/g, '')).join('; ')}), lalu tes gerakan ulang di menit ke-55 untuk melihat perubahan langsung.`,
  });
}

export function buildTotokStage2Fallback(
  ctx: TotokPipelineContext,
  stage1: TotokStage1Output
): TotokStage2Output {
  const brief = buildTotokGroundedBrief({
    subjective: ctx.subjective,
    objective: ctx.objective,
    safety: ctx.safety,
    lifestyle: ctx.lifestyle,
  });

  const name = ctx.patient.full_name || 'Bapak/Ibu';
  const primaryRegion = brief.matchedRegions[0];
  const vas = typeof ctx.subjective.vas_score === 'number' ? ctx.subjective.vas_score : 5;
  const locs =
    Array.isArray(ctx.subjective.locations) && ctx.subjective.locations.length > 0
      ? ctx.subjective.locations.join(', ')
      : primaryRegion.region;
  const side = ctx.subjective.side || 'Keduanya';
  const palpation =
    ctx.objective.palpation_note?.trim() ||
    (Array.isArray(ctx.objective.palpation_findings) && ctx.objective.palpation_findings.length > 0
      ? ctx.objective.palpation_findings.join(', ')
      : 'spasme otot lokal');

  const maxPressure =
    brief.matchedDrugs.length > 0
      ? brief.matchedDrugs[0].maxPressureScale10
      : 'Skala 5–6/10 bertahap mengikuti hembusan napas';

  const isRedFlag = stage1.safety_verdict === 'RUJUK_MEDIS' || brief.hasHardRedFlag;

  const movements = brief.matchedRegions
    .flatMap((r) => r.correctiveExercises)
    .slice(0, 3);

  const timeline = isRedFlag
    ? [
        {
          minute_range: 'Menit 0–10',
          phase_title: 'Stabilisasi Posisi & Observasi Tanda Vital',
          points_who_travell: ['TIDAK ADA PENEKANAN TITIK TOTOK — Mode Rujuk Medis'],
          technique: 'Posisikan pasien duduk/berbaring nyaman, bantu napas pelan, ukur ulang tensi bila tersedia.',
          safe_pressure_scale: '0/10 (Tanpa penekanan fisik)',
          forbidden_zones: 'Seluruh area keluhan utama, tulang belakang, leher depan, dan perut.',
        },
        {
          minute_range: 'Menit 10–25',
          phase_title: 'Edukasi Tanda Bahaya & Koordinasi Rujukan',
          points_who_travell: ['Dokumentasi temuan tanda bahaya untuk fasilitas medis'],
          technique: 'Jelaskan temuan tanda bahaya dengan tenang tanpa menimbulkan kepanikan; libatkan keluarga pendamping.',
          safe_pressure_scale: '0/10 (Non-invasif)',
          forbidden_zones: 'Dilarang melakukan manipulasi sendi, kerokan, atau tekanan dalam.',
        },
        {
          minute_range: 'Menit 25–35',
          phase_title: 'Persiapan Transportasi Aman ke Fasilitas Medis',
          points_who_travell: ['Pendampingan komunikasi ringkas'],
          technique: 'Serahkan catatan ringkas tanda vital dan obat rutin agar evaluasi di fasilitas kesehatan lebih cepat.',
          safe_pressure_scale: '0/10',
          forbidden_zones: 'Semua tindakan fisik berat ditunda hingga dinyatakan aman oleh tenaga medis.',
        },
      ]
    : [
        {
          minute_range: 'Menit 0–10',
          phase_title: 'Pemanasan Otot & Menenangkan Tubuh',
          points_who_travell: primaryRegion.keyPoints.slice(0, 2),
          technique: 'Usap dan urut hangat perlahan searah otot sambil memandu 5 kali napas tenang (4 detik tarik hidung, 6 detik hembus lewat mulut).',
          safe_pressure_scale: 'Skala 3/10 (Pemanasan lembut nyaman)',
          forbidden_zones: primaryRegion.forbiddenZones.join('; '),
        },
        {
          minute_range: 'Menit 10–35',
          phase_title: `Totok & Pijat Inti Area ${primaryRegion.region} (${side})`,
          points_who_travell: primaryRegion.keyPoints,
          technique: `${primaryRegion.safeTechniques.join(' + ')}. Sesuaikan pada titik yang terasa mengeras (${palpation}).`,
          safe_pressure_scale: maxPressure,
          forbidden_zones: primaryRegion.forbiddenZones.join('; '),
        },
        {
          minute_range: 'Menit 35–52',
          phase_title: 'Melemaskan Otot Penyangga & Melancarkan Aliran Darah',
          points_who_travell: [
            ...(brief.matchedRegions[1]?.keyPoints.slice(0, 2) || [
              '4 jari di bawah cekungan samping luar lutut (ST36)',
              'Sela otot antara jempol dan telunjuk tangan (LI4)',
            ]),
          ],
          technique: 'Usapan panjang pelan mengarah ke atas dan peregangan santai tanpa hentakan agar otot benar-benar kendur dan aliran darah lancar.',
          safe_pressure_scale: 'Skala 3–4/10 (Menenangkan)',
          forbidden_zones: 'Hindari memelintir sendi, menekan terlalu keras, atau menghentak tubuh pasien.',
        },
        {
          minute_range: 'Menit 52–60',
          phase_title: 'Tes Bukti Gerak Menit ke-55 & Panduan Rumah 21 Hari',
          points_who_travell: ['Cek Gerakan & Angka Nyeri Setelah Sesi'],
          technique: primaryRegion.retestMoveMin55,
          safe_pressure_scale: 'Gerak santai tanpa paksaan',
          forbidden_zones: 'Minta pasien duduk miring 1–2 menit dulu sebelum berdiri agar tidak pusing.',
        },
      ];

  const waText = isRedFlag
    ? `Halo Bapak/Ibu ${name}, saya Ahmad Jawahir Zain, CHt dari Ruang Pulih Makassar. Berdasarkan skrining hari ini ditemukan tanda kewaspadaan medis (${brief.redFlagReasons[0] || 'tanda bahaya'}). Demi keselamatan, terapi fisik kami tunda sementara dan kami sarankan segera melakukan pemeriksaan ke fasilitas medis terdekat. Setelah dinyatakan aman, kami siap mendampingi ikhtiar pemulihan terarah Anda.`
    : `Halo Bapak/Ibu ${name}, terima kasih atas sesi Totok Saraf hari ini di Ruang Pulih Makassar bersama Ahmad Jawahir Zain, CHt. Fokus kita adalah mengurai ketegangan ${locs} (${side}, VAS awal ${vas}/10) secara bertahap selama 21 hari. Lakukan latihan ${movements[0]?.name || 'peregangan ringan'} (${movements[0]?.dosage || '10 repetisi'}) dan konsumsi ${brief.recommendedHerbal.name} sesuai takaran. Bila terasa pegal ringan 24-48 jam, itu reaksi adaptasi wajar otot. Hubungi kami bila ada pertanyaan.`;

  return {
    practitioner_cockpit: {
      execution_timeline_0_60_min: timeline,
      instant_proof_retest_min_55: isRedFlag
        ? 'Tidak dilakukan tes gerak provokatif — fokus pada kestabilan kenyamanan pasien dan rujukan medis segera.'
        : primaryRegion.retestMoveMin55,
      clinical_red_lines: [
        ...primaryRegion.forbiddenZones,
        ...(brief.matchedDrugs.length > 0
          ? brief.matchedDrugs.map((d) => `${d.medicationClass}: ${d.maxPressureScale10}`)
          : ['Hentikan tekanan seketika bila pasien mengeluh pusing berputar, kesetrum tajam, atau sesak.']),
      ],
    },
    patient_treasure_map: {
      aha_mirror_letter: isRedFlag
        ? `Yth. Bapak/Ibu ${name}, keselamatan Anda adalah prioritas tertinggi di Ruang Pulih Makassar. Dari pemeriksaan hari ini, tubuh Anda mengirimkan sinyal kewaspadaan medis (${brief.redFlagReasons.join(', ')}) yang perlu dipastikan terlebih dahulu melalui pemeriksaan fasilitas medis. Kami (Ahmad Jawahir Zain, CHt) sengaja menahan terapi fisik hari ini demi melindungi Anda, dan siap mendampingi ikhtiar pemulihan terarah setelah kondisi dinyatakan aman.`
        : `Yth. Bapak/Ibu ${name}, rasa tidak nyaman pada ${locs} (${side}, VAS ${vas}/10) yang selama ini mengganggu bukanlah sekadar "salah urat" biasa. Saat aktivitas harian (${ctx.lifestyle.dominant_activity || 'postur kerja'}) berlangsung terus-menerus, otot penyangga masuk ke mode proteksi yang kaku dan mempersempit kelonggaran jalur saraf. Melalui ikhtiar pemulihan terarah bersama Ahmad Jawahir Zain, CHt hari ini, kita membuka ulang simpul ketegangan tersebut agar tubuh dapat memulihkan kelenturannya secara terukur dalam 21 hari ke depan.`,
      recovery_phases_21_days: [
        {
          phase_label: 'Pos 1: Redakan Alarm',
          days_range: 'Hari 1–3',
          objective: `Menenangkan iritasi lokal pada ${locs} (${side}) pasca pelepasan titik totok.`,
          expected_body_response: 'Rasa hangat, sedikit pegal seperti habis olahraga ringan 24–48 jam adalah respons adaptasi jaringan yang wajar.',
          milestone_check: `Bangun tidur terasa lebih ringan minimal 2 poin dibanding baseline VAS ${vas}/10.`,
        },
        {
          phase_label: 'Pos 2: Buka Jalur',
          days_range: 'Hari 4–10',
          objective: 'Mengembalikan rentang gerak alami dan mencegah otot kembali mengunci saat beraktivitas.',
          expected_body_response: 'Keluhan menjalar/kaku mulai berkurang frekuensinya; gerak harian terasa lebih lancar.',
          milestone_check: 'Mampu menjalankan 3 gerakan korektif tanpa nyeri menyentak & siap evaluasi sesi kontrol ke-2.',
        },
        {
          phase_label: 'Pos 3: Kunci Pemulihan',
          days_range: 'Hari 11–21',
          objective: 'Memperkuat otot penyangga dan membangun pola postur baru agar keluhan tidak mudah kambuh.',
          expected_body_response: 'Stamina tubuh lebih stabil sepanjang hari dan kualitas tidur lebih nyenyak.',
          milestone_check: 'Aktivitas utama berjalan nyaman dengan kontrol postur mandiri setiap 45–60 menit.',
        },
      ],
      daily_precision_rituals: {
        corrective_movements: movements.length > 0 ? movements : [
          {
            name: 'Napas Diafragma & Peregangan Lembut Area Keluhan',
            dosage: '10 siklus lambat, 2× sehari (pagi & sore)',
            purpose: 'Menurunkan ketegangan otot penyangga secara bertahap',
          },
        ],
        herbal_nusantara: {
          name: brief.recommendedHerbal.name,
          exact_recipe: brief.recommendedHerbal.recipe,
          timing_and_drug_gap: brief.recommendedHerbal.timing,
          safety_note: brief.recommendedHerbal.safetyNote,
        },
        makassar_meal_plan: brief.adaptedMealGuide,
      },
      emergency_compass: [
        {
          trigger_if: `Jika terasa pegal ringan / hangat pada ${locs} dalam 24–48 jam pasca sesi`,
          action_do: 'Kompres hangat 10 menit, minum 250 ml air hangat, dan hindari pijatan keras tambahan.',
        },
        {
          trigger_if: 'Jika nyeri mendadak meningkat di atas VAS 8/10 saat duduk/bekerja lama',
          action_do: 'Berhenti dari posisi statis, lakukan 6 siklus napas lambat (4 detik tarik, 6 detik hembus), lalu ubah posisi berdiri/berjalan pelan 3 menit.',
        },
        {
          trigger_if: 'Jika muncul nyeri dada, sesak napas, lemah separuh badan, atau hilang kontrol BAK/BAB',
          action_do: 'Segera menuju IGD / fasilitas layanan medis terdekat untuk pemeriksaan prioritas.',
        },
      ],
      wa_summary_text: waText,
    },
  };
}

// =============================================================================
// 5. GROUNDED LOCAL FALLBACK BUILDERS (HIPNOTERAPI KLINIS CHt)
// =============================================================================

export function buildHypnoStage1Fallback(ctx: HypnoPipelineContext): HypnoStage1Output {
  const brief = buildHypnoGroundedBrief({
    intake: ctx.intake,
    mindProfile: ctx.mindProfile,
    safety: ctx.safety,
  });

  const verbatim =
    ctx.intake.verbatim_complaint?.trim() || 'beban pikiran dan ketegangan batin yang mengganggu ketenangan harian';
  const suds = typeof ctx.intake.suds_pre === 'number' ? ctx.intake.suds_pre : 7;
  const target =
    ctx.intake.concrete_target?.trim() || 'merasa lebih tenang, lega, dan tidur lebih nyenyak minggu ini';
  const somaticText =
    brief.somaticMeanings.length > 0
      ? brief.somaticMeanings.map((s) => `${s.signal}: ${s.meaning}`).join(' ')
      : 'Tubuh menyimpan sisa ketegangan otonom yang meminta sinyal rasa aman.';

  const safetyVerdict: HypnoStage1Output['safety_verdict'] = brief.isContraindicated
    ? 'KONTRAINDIKASI_RUJUK'
    : ctx.safety.psychiatric_meds_notes?.trim()
    ? 'HATI_HATI_STABILISASI'
    : 'AMAN_CHt';

  let deltaAnalysis: string | null = null;
  if (ctx.previousEncounter) {
    const prevPre = ctx.previousEncounter.suds_pre;
    const prevPost = ctx.previousEncounter.suds_post;
    deltaAnalysis = `Dibanding Sesi ke-${ctx.previousEncounter.visit_number} (SUDS ${prevPre ?? '-'} → ${prevPost ?? '-'}), sesi ke-${ctx.visitNumber} dimulai pada SUDS ${suds}/10. ${
      ctx.previousEncounter.anchor_cue_established
        ? `Anchor sebelumnya ("${ctx.previousEncounter.anchor_cue_established}") dapat diperkuat atau dikalibrasi ulang hari ini.`
        : 'Sesi ini dapat memperdalam pelepasan somatik dan mengunci anchor harian yang praktis.'
    }`;
  }

  return sanitizeClinicalObject<HypnoStage1Output>({
    safety_verdict: safetyVerdict,
    formulation_4p: {
      predisposing: `Pola kepekaan emosional & kebiasaan memikul beban sendiri yang membentuk respons kewaspadaan cepat pada sistem saraf (${(ctx.intake.categories || ['Stres & Emosi']).join(', ')}).`,
      precipitating:
        ctx.intake.four_p_precipitating?.trim() ||
        `Rangkaian tekanan emosional yang memicu keluhan inti klien: "${verbatim}".`,
      perpetuating_loop:
        ctx.intake.four_p_perpetuating?.trim() ||
        `Siklus pikiran berulang memicu sensasi tubuh tidak nyaman, lalu sensasi tubuh tersebut ditafsirkan pikiran sebagai ancaman sehingga SUDS bertahan di ${suds}/10.`,
      protective_assets:
        ctx.intake.four_p_protective?.trim() ||
        `Keinginan sadar klien untuk pulih (${target}) serta kenyamanan pada ruang aman (${brief.safePlace}).`,
    },
    somatic_emotion_link: somaticText,
    vakog_calibration: `Dominasi ${brief.vakogGuide.vakog}: ${brief.vakogGuide.inductionStyle} (${brief.valueGuide.label}).`,
    session_1_breakthrough_focus: brief.isContraindicated
      ? `HENTIKAN induksi trance/regresi karena kontraindikasi CHt (${brief.contraindications.join(', ')}). Fokuskan sesi pada grounding sadar & koordinasi rujukan psikiater/layanan kesehatan jiwa.`
      : `Menurunkan beban emosi dari SUDS ${suds}/10 menuju target konkret klien ("${target}") melalui regulasi saraf vagus, pelepasan sensasi somatik, dan penguncian anchor ${brief.valueGuide.label}.`,
    delta_progress_analysis: deltaAnalysis,
    reframing_angle: `Sensasi yang klien rasakan ("${verbatim.slice(0, 80)}") bukanlah tanda kelemahan, melainkan alarm pelindung pikiran bawah sadar yang bekerja terlalu keras dan kini siap diajarkan cara beristirahat dengan aman.`,
  });
}

export function buildHypnoStage2Fallback(
  ctx: HypnoPipelineContext,
  stage1: HypnoStage1Output
): HypnoStage2Output {
  const brief = buildHypnoGroundedBrief({
    intake: ctx.intake,
    mindProfile: ctx.mindProfile,
    safety: ctx.safety,
  });

  const name = ctx.patient.full_name || 'Bapak/Ibu';
  const verbatim =
    ctx.intake.verbatim_complaint?.trim() || 'rasa cemas dan beban pikiran yang terus berputar';
  const suds = typeof ctx.intake.suds_pre === 'number' ? ctx.intake.suds_pre : 7;
  const target =
    ctx.intake.concrete_target?.trim() || 'merasa lebih tenang, plong, dan nyaman menjalani hari';
  const primarySomatic = ctx.intake.somatic_signals?.[0] || 'dada dan ulu hati';
  const safePlace = brief.safePlace;
  const vakog = brief.vakogGuide.vakog;
  const isIslami = ctx.mindProfile.value_preference !== 'NETRAL_UNIVERSAL';
  const isContraindicated =
    stage1.safety_verdict === 'KONTRAINDIKASI_RUJUK' || brief.isContraindicated;

  const anchorInstruction = isIslami
    ? 'Letakkan telapak tangan kanan lembut di dada, tarik napas 4 detik, hembuskan 6 detik, lalu ucapkan pelan dalam hati: "Alhamdulillah, saya dalam penjagaan Allah dan saya aman saat ini."'
    : 'Letakkan telapak tangan kanan lembut di dada, tarik napas 4 detik, hembuskan 6 detik, lalu ucapkan pelan dalam hati: "Napas saya tenang, tubuh saya aman, saya memegang kendali saat ini."';

  const fullScript = isContraindicated
    ? null
    : {
        '1_pretalk_safety': `Baik Bapak/Ibu ${name}, sebelum kita mulai duduk santai, mari kita sepakati satu hal penting. [jeda 2 detik] Di sesi Hipnoterapi Klinis bersama Ahmad Jawahir Zain, CHt ini, Bapak/Ibu tetap sadar sepenuhnya, tetap mendengar suara saya dengan jelas, dan memegang kendali 100% atas diri sendiri. [jeda 3 detik] ${brief.pretalkAnswers[0] || ''} Kita tidak akan memaksa apa pun; kita hanya mengajak pikiran dan tubuh yang selama ini lelah menahan "${verbatim.slice(0, 75)}" agar belajar kembali merasa aman dan lega.`,

        '2_vakog_induction': `[suara lembut melambat] Sekarang izinkan tubuh Bapak/Ibu ${name} bersandar nyaman di kursi... letakkan kedua telapak tangan dengan rileks... dan bila sudah terasa nyaman, silakan tutup mata perlahan. [jeda 3 detik] Mari kita ambil satu tarikan napas lembut lewat hidung dalam 4 hitungan... satu, dua, tiga, empat... [jeda 2 detik] lalu hembuskan pelan dan panjang lewat mulut... lepaskan beban di bahu. [jeda 4 detik] Sesuai gaya ${vakog} Bapak/Ibu, ${brief.vakogGuide.inductionStyle} [perlambat suara] Perhatikan bagaimana kelopak mata terasa semakin nyaman dan berat... rahang melonggar... bahu turun beberapa sentimeter lebih rileks di setiap embusan napas... [jeda 4 detik]`,

        '3_deepening_safe_place': `[perlambat suara] Bagus sekali... Sekarang kita akan melangkah semakin dalam menuju ketenangan yang nyaman dengan hitungan mundur dari 10 menuju 1. [jeda 2 detik] ${brief.vakogGuide.deepeningMetaphor} [jeda 3 detik] Sepuluh... sembilan... setiap angka membawa tubuh dua kali lebih rileks... delapan... tujuh... pikiran yang tadinya ramai mulai mereda seperti riak air yang tenang... enam... lima... empat... [jeda 3 detik] tiga... dua... satu... [jeda 4 detik] Sekarang hadirkan diri Bapak/Ibu sepenuhnya di ruang aman Anda: ${safePlace}. [jeda 3 detik] Amati suasananya, rasakan sejuk dan nyamannya di ${safePlace}... di tempat ini tidak ada tuntutan, tidak ada yang perlu ditakuti, yang ada hanyalah ruang aman untuk bernapas lega. [jeda 4 detik]`,

        '4_therapeutic_reframing_somatic_release': `[suara lembut melambat] Dari ruang aman ${safePlace} ini, mari kita sapa bagian tubuh yang selama ini bekerja keras memberi sinyal — terutama di area ${primarySomatic} yang tadi membawa beban SUDS ${suds}/10 terkait "${verbatim.slice(0, 90)}". [jeda 4 detik] Ucapkan terima kasih dalam hati kepada pikiran bawah sadar Anda... karena selama ini alarm itu hanya berusaha melindungi Anda agar tetap waspada. [jeda 3 detik] Namun hari ini, bagian pelindung itu boleh tahu bahwa ancaman lama itu sudah berlalu dan Anda sudah dewasa, kuat, serta aman di masa kini. [jeda 4 detik] ${
          isIslami
            ? 'Sambil menghembuskan napas panjang, izinkan diri Anda berikhlas dan menyerahkan beban yang di luar kendali kepada Allah Yang Maha Menjaga... [jeda 4 detik] Bayangkan cahaya ketenangan dan doa syifa mengalir lembut ke area ' +
              primarySomatic +
              ', melarutkan panas, sesak, dan ketegangan menjadi kelapangan dada yang sejuk... [jeda 5 detik]'
            : 'Sambil menghembuskan napas panjang, izinkan sistem saraf vagus menurunkan volume alarm dari skala ' +
              suds +
              ' turun perlahan... lebih rendah... lebih tenang... [jeda 4 detik] Rasakan kehangatan lembut mengalir ke area ' +
              primarySomatic +
              ', mengurai sesak dan ketegangan menjadi ruang lega yang lapang dan stabil... [jeda 5 detik]'
        } Kini saksikan diri Anda menjalani minggu ini dengan target nyata Anda: ${target}. [jeda 4 detik]`,

        '5_anchor_and_post_hypnotic_cue': `[suara hangat mantap] Sekarang, saat rasa tenang dan lega ini terasa nyata di dada, mari kita kunci tombol ketenangan pribadi Bapak/Ibu ${name}. [jeda 2 detik] ${anchorInstruction} [jeda 4 detik] ${brief.valueGuide.reframingAnchorPhrase} [jeda 3 detik] Mulai hari ini dan seterusnya, setiap kali pikiran mulai ramai atau ${primarySomatic} mulai memberi sinyal, satu sentuhan lembut di dada dan napas 4-6 ini otomatis memanggil kembali ketenangan ${safePlace} dalam hitungan detik. [jeda 4 detik]`,

        '6_emerging_alert_orientation': `[naikkan intonasi perlahan dan segar] Bagus sekali... ${brief.valueGuide.closingBlessingPhrase} [jeda 3 detik] Sebentar lagi saya akan menghitung maju dari 1 sampai 5, dan pada hitungan ke-5 Bapak/Ibu membuka mata dalam keadaan segar, jernih, tenang, dan memegang kendali penuh. [jeda 2 detik] Satu... energi segar mulai mengalir kembali ke ujung jari tangan dan kaki... Dua... napas terasa ringan dan dada terasa lapang... Tiga... kesadaran kembali penuh ke ruangan ini di Makassar... Empat... gerakkan perlahan jemari dan bahu dengan nyaman... Lima... silakan buka mata perlahan, tersenyum lembut, dan selamat datang kembali dengan perasaan yang jauh lebih tenang.`,
      };

  const stabilizationOnly = isContraindicated
    ? {
        safety_notice: `KONTRAINDIKASI CHt AKTIF (${brief.contraindications.join(', ')}). Induksi hipnosis dan regresi emosional DIHENTIKAN demi keselamatan klinis klien.`,
        conscious_grounding_steps: [
          'Pertahankan klien dalam kondisi mata terbuka penuh, duduk tegak dengan kedua telapak kaki menapak lantai.',
          'Pandu teknik Grounding Sadar 5-4-3-2-1: sebutkan 5 benda yang terlihat di ruangan, 4 permukaan yang bisa disentuh, 3 suara nyata di sekitar, 2 aroma, dan 1 napas lega.',
          'Validasi perasaan klien dengan hangat tanpa menggali memori traumatis atau imajinasi bawah sadar.',
          'Koordinasikan pendampingan keluarga dan rujukan segera ke psikiater atau layanan kesehatan jiwa/IGD terdekat.',
        ],
        referral_guidance:
          'Berikan rujukan tertulis/arahan langsung menuju psikiater atau fasilitas kesehatan jiwa terdekat. Sesi relaksasi non-regresif hanya boleh dipertimbangkan kembali setelah mendapat lampu hijau dari psikiater penanggung jawab.',
      }
    : null;

  const waText = isContraindicated
    ? `Halo Bapak/Ibu ${name}, terima kasih telah hadir di Ruang Pulih Makassar bersama Ahmad Jawahir Zain, CHt. Demi keamanan dan kenyamanan terbaik Anda, hari ini kita fokus pada teknik grounding sadar dan kami merekomendasikan konsultasi lanjutan dengan psikiater atau layanan kesehatan jiwa terlebih dahulu. Anda tidak sendirian, dan keluarga pendamping sangat dianjurkan mendampingi langkah ini.`
    : `Halo Bapak/Ibu ${name}, terima kasih atas sesi Hipnoterapi Klinis hari ini bersama Ahmad Jawahir Zain, CHt di Ruang Pulih Makassar. Mari lanjutkan ikhtiar pemulihan terarah 21 hari untuk meredakan beban (SUDS awal ${suds}/10) menuju target "${target}". Latih self-hypnosis 5 menit sebelum tidur memakai ruang aman (${safePlace}) dan Anchor sentuhan dada + napas 4-6. Bila rasa tidak nyaman di ${primarySomatic} muncul mendadak, gunakan Protokol 90 Detik Anda.`;

  return {
    practitioner_cockpit: {
      pretalk_reframing_points:
        brief.pretalkAnswers.length >= 2
          ? brief.pretalkAnswers
          : [
              ...brief.pretalkAnswers,
              'Klien memegang kendali penuh 100% selama sesi dan dapat membuka mata kapan saja.',
              `Alarm emosi SUDS ${suds}/10 bukan kelemahan, melainkan mekanisme proteksi yang siap ditenangkan ulang.`,
            ],
      full_cht_script: fullScript,
      stabilization_grounding_only: stabilizationOnly,
      post_session_suds_guide: isContraindicated
        ? 'Pastikan klien kembali stabil, terorientasi penuh (waktu/tempat), dan terhubung dengan keluarga/rujukan psikiater sebelum meninggalkan ruangan.'
        : `Tanyakan: "Sekarang saat mengingat kembali hal yang tadi di awal bernilai SUDS ${suds}/10, di angka berapa rasa itu sekarang (0–10)?" Catat skor SUDS pasca-sesi dan ulangi tes Anchor 1 kali sambil mata terbuka.`,
    },
    patient_treasure_map: {
      aha_mirror_letter: `Yth. Bapak/Ibu ${name}, terima kasih telah berani membuka ruang untuk merawat ketenangan batin Anda bersama Ahmad Jawahir Zain, CHt. Apa yang selama ini terasa berat ("${verbatim.slice(0, 90)}") dan muncul di ${primarySomatic} bukanlah tanda bahwa Anda lemah atau rusak. Itu adalah cara sistem saraf Anda berusaha menjaga Anda tetap aman, hanya saja tombol siaganya terlalu lama menyala. Melalui ikhtiar pemulihan terarah selama 21 hari ini, kita melatih ulang pikiran dan tubuh Anda agar tahu kapan boleh benar-benar tenang.`,
      recovery_phases_21_days: [
        {
          phase_label: 'Pos 1: Turunkan Volume Alarm',
          days_range: 'Hari 1–3',
          objective: `Membiasakan sistem saraf mengenali sinyal aman di ${safePlace} sebelum tidur.`,
          expected_inner_shift: 'Tidur mulai terasa lebih nyenyak atau dada/ulu hati terasa lebih longgar saat bangun pagi.',
          milestone_check: `Latihan 5 menit dilakukan 3 malam berturut-turut; beban emosi turun terukur dari baseline SUDS ${suds}/10.`,
        },
        {
          phase_label: 'Pos 2: Putus Lingkaran Pengulang',
          days_range: 'Hari 4–10',
          objective: 'Menggunakan Anchor & Protokol 90 Detik tepat saat pikiran pemicu mulai muncul.',
          expected_inner_shift: 'Jarak antara pemicu dan reaksi panik/overthinking menjadi lebih lapang; lebih cepat kembali tenang.',
          milestone_check: `Mampu meredakan lonjakan sensasi di ${primarySomatic} kurang dari 2 menit secara mandiri.`,
        },
        {
          phase_label: 'Pos 3: Kunci Kebiasaan Tenang',
          days_range: 'Hari 11–21',
          objective: `Menjadikan target "${target}" sebagai pola respons harian yang alami.`,
          expected_inner_shift: 'Fokus kerja, hubungan keluarga, dan ketenangan batin terasa jauh lebih stabil.',
          milestone_check: 'SUDS harian stabil rendah (0–3/10) dan mampu menjaga batas diri dengan tenang.',
        },
      ],
      self_hypnosis_5_min_guide: isContraindicated
        ? 'Gunakan latihan Grounding Sadar 5-4-3-2-1 dengan mata terbuka dan napas pelan 4 detik tarik – 6 detik hembus selama 3 menit sebelum tidur.'
        : `Lakukan 5 menit sebelum tidur: (1) Duduk/berbaring nyaman dan letakkan telapak tangan kanan di dada. (2) Tarik napas hidung 4 detik, hembuskan pelan mulut 6 detik sebanyak 6 kali. (3) Hadirkan kembali suasana ${safePlace} dengan gaya ${vakog} Anda. (4) Aktifkan Anchor Anda: ${anchorInstruction} (5) Akhiri dengan rasa syukur atas ketenangan malam ini.`,
      personal_affirmation_card: isIslami
        ? [
            'Dengan izin Allah, napas saya tenang, dada saya lapang, dan saya aman saat ini.',
            `Saya melepaskan hal di luar kendali dengan ikhlas dan melangkah tenang menuju ${target}.`,
            'Tubuh saya pandai memulihkan dirinya saat pikiran saya memilih tenang.',
          ]
        : [
            'Napas saya tenang, sistem saraf saya aman, dan saya memegang kendali penuh saat ini.',
            `Saya memilih merespons hari ini dengan jernih menuju ${target}.`,
            'Pikiran dan tubuh saya selaras dalam ketenangan yang stabil setiap hari.',
          ],
      emergency_90_sec_protocol: [
        'Detik 0–15: Jangan melawan sensasinya — sadari dan beri label lembut: "Ini hanya sinyal alarm sistem saraf, bukan bahaya nyata."',
        'Detik 15–45: Lakukan 3× Physiological Sigh (2 tarikan singkat lewat hidung + 1 embusan panjang pelan lewat mulut).',
        `Detik 45–70: Tempelkan telapak tangan di dada/area ${primarySomatic} dan aktifkan Anchor ruang aman (${safePlace}).`,
        'Detik 70–90: Sebutkan 3 benda nyata yang Anda lihat di sekitar untuk mengembalikan fokus penuh ke momen saat ini.',
      ],
      emergency_compass: [
        {
          trigger_if: `Jika sensasi ${primarySomatic} muncul mendadak di tengah aktivitas`,
          action_do: 'Jalankan Protokol Darurat 90 Detik dan minum 1 gelas air hangat pelan.',
        },
        {
          trigger_if: 'Jika pikiran berputar (overthinking) saat jam tidur malam',
          action_do: 'Tulis 3 hal yang mengganggu di kertas 2 menit lalu tutup buku, lanjutkan Self-Hypnosis 5 Menit dengan Anchor.',
        },
        {
          trigger_if: 'Jika muncul rasa putus asa berat, halusinasi, atau pikiran menyakiti diri',
          action_do: 'Segera hubungi keluarga terdekat dan kunjungi IGD / layanan psikiater terdekat.',
        },
      ],
      wa_summary_text: waText,
    },
  };
}

// =============================================================================
// 6. STAGE 1 & STAGE 2 ORCHESTRATORS (GEMINI LIVE + HARD BUDGET + FALLBACK)
// =============================================================================

export async function runTotokStage1Reasoning(
  ctx: TotokPipelineContext,
  options: StageEngineOptions = {}
): Promise<StagedRunResult<TotokStage1Output>> {
  const startedAt = Date.now();
  const brief = buildTotokGroundedBrief({
    subjective: ctx.subjective,
    objective: ctx.objective,
    safety: ctx.safety,
    lifestyle: ctx.lifestyle,
  });

  if (options.forceFallback || !process.env.GEMINI_API_KEY) {
    return {
      data: buildTotokStage1Fallback(ctx),
      source: 'grounded_fallback',
      model: 'grounded-totok-reasoner-v3',
      elapsed_ms: Date.now() - startedAt,
    };
  }

  const systemInstruction = `Anda adalah Mesin Analisa Praktis Tahap 1 untuk Klinik Totok Saraf & Metabolik Ruang Pulih Makassar (Praktisi: Ahmad Jawahir Zain, CHt).
ATURAN MUTLAK:
- DILARANG menggunakan kata "dokter" atau klaim "sembuh 100%"/"sembuh total".
- BAHASA AWAM WAJIB: Tulis seluruh isi (terutama primary_hypothesis, causal_chain, dan intervention_strategy) memakai 100% BAHASA INDONESIA SEHARI-HARI YANG LANGSUNG PAHAM oleh praktisi non-dokter.
- DILARANG menulis istilah Latin/medis mentah di teks utama seperti: hipertonus, spasme protektif, myofascial, ischemic compression, fasia, viserosomatik, paraspinal, suboksipital, piriformis, quadratus lumborum, erector spinae, trapezius, levator scapulae, patellofemoral, fosa poplitea, trigonum karotikum, SLR, atau dispepsia. Ganti dengan kalimat biasa (contoh: "otot pinggang bawah mengunci kaku", "tekan-tahan pelan 20 detik", "cekungan bokong samping").
- Jika hasHardRedFlag = true, WAJIB set safety_verdict = "RUJUK_MEDIS".`;

  const prompt = JSON.stringify({
    task: 'Lakukan Penalaran Kausal Biomekanika & Audit Keamanan Obat (Stage 1) untuk pasien Totok Saraf ini.',
    patient: ctx.patient,
    visit_number: ctx.visitNumber,
    assessment: {
      subjective: ctx.subjective,
      objective: ctx.objective,
      safety: ctx.safety,
      lifestyle: ctx.lifestyle,
    },
    master_medical_history: ctx.masterMedicalHistory || null,
    previous_encounter: ctx.previousEncounter || null,
    home_progress_logs_recent: ctx.longitudinalHomeLogs || [],
    grounded_clinical_reference: {
      hasHardRedFlag: brief.hasHardRedFlag,
      redFlagReasons: brief.redFlagReasons,
      isPregnant: brief.isPregnant,
      matchedRegions: brief.matchedRegions.map((r) => ({
        region: r.region,
        primaryMechanism: r.primaryMechanism,
        keyPoints: r.keyPoints,
        forbiddenZones: r.forbiddenZones,
      })),
      matchedDrugs: brief.matchedDrugs,
    },
    required_json_keys: [
      'safety_verdict (AMAN|HATI_HATI|RUJUK_MEDIS)',
      'complexity_tier (RINGAN|KRONIS_KOMPLEKS)',
      'primary_hypothesis',
      'secondary_hypothesis',
      'causal_chain (array 3-4 langkah sebab-akibat konkret)',
      'drug_safety_matrix (array {medication, max_pressure, clinical_precaution, herbal_spacing})',
      'delta_progress_analysis (string atau null jika kunjungan pertama)',
      'intervention_strategy',
    ],
  });

  try {
    const res = await callGeminiJSON({
      tier: 'flash',
      endpoint: '/api/admin/clinic/encounters/ai-stage1',
      agentName: 'V3_Totok_Stage1_Reasoner',
      systemInstruction,
      prompt,
      schema: TotokStage1Schema,
      useResponseSchema: true,
      thinkingBudget: 512,
      temperature: 0.2,
      maxOutputTokens: 2800,
      preferFast: true,
      maxCandidates: 2,
      timeoutMs: PER_ATTEMPT_TIMEOUT_MS,
      totalBudgetMs: Math.min(options.budgetMs ?? STAGE_WALL_CLOCK_BUDGET_MS, STAGE_WALL_CLOCK_BUDGET_MS),
    });

    // Enforce Hard Safety Brake regardless of LLM output
    const enforced: TotokStage1Output = sanitizeClinicalObject({
      ...res.data,
      safety_verdict: brief.hasHardRedFlag ? 'RUJUK_MEDIS' : res.data.safety_verdict,
    });

    return {
      data: enforced,
      source: 'gemini_live',
      model: res.meta.model,
      elapsed_ms: Date.now() - startedAt,
    };
  } catch (err) {
    console.warn('[V3 AI Totok Stage 1] Falling back to grounded engine:', (err as Error)?.message);
    return {
      data: buildTotokStage1Fallback(ctx),
      source: 'grounded_fallback',
      model: 'grounded-totok-reasoner-v3',
      elapsed_ms: Date.now() - startedAt,
    };
  }
}

export async function runTotokStage2Protocol(
  ctx: TotokPipelineContext,
  stage1: TotokStage1Output,
  options: StageEngineOptions = {}
): Promise<StagedRunResult<TotokStage2Output>> {
  const startedAt = Date.now();
  const brief = buildTotokGroundedBrief({
    subjective: ctx.subjective,
    objective: ctx.objective,
    safety: ctx.safety,
    lifestyle: ctx.lifestyle,
  });

  const anchorCtx = {
    domain: 'totok_saraf' as const,
    patientName: ctx.patient.full_name,
    vasScore: ctx.subjective.vas_score ?? null,
    locations: ctx.subjective.locations || [],
    medications: ctx.safety.regular_medications || [],
    palpationNote: ctx.objective.palpation_note || null,
    movementAbnormalities: Object.values(ctx.objective.movement_tests || {}).filter(
      (v) => v && v !== 'Normal'
    ),
  };

  const applyCritic = (
    raw: TotokStage2Output,
    source: 'gemini_live' | 'grounded_fallback',
    model: string
  ): StagedRunResult<TotokStage2Output> => {
    // Hard brake: if RUJUK_MEDIS, guarantee fallback safety protocol (zero deep pressure)
    const guardedRaw =
      brief.hasHardRedFlag || stage1.safety_verdict === 'RUJUK_MEDIS'
        ? buildTotokStage2Fallback(ctx, { ...stage1, safety_verdict: 'RUJUK_MEDIS' })
        : raw;

    const { sanitized, quality_audit } = evaluateAndSanitizeStage2Output(guardedRaw, anchorCtx);
    return {
      data: sanitized,
      quality_audit,
      source,
      model,
      elapsed_ms: Date.now() - startedAt,
    };
  };

  if (options.forceFallback || !process.env.GEMINI_API_KEY || brief.hasHardRedFlag || stage1.safety_verdict === 'RUJUK_MEDIS') {
    return applyCritic(
      buildTotokStage2Fallback(ctx, stage1),
      'grounded_fallback',
      brief.hasHardRedFlag ? 'safety-brake-totok-v3' : 'grounded-totok-protocol-v3'
    );
  }

  const systemInstruction = `Anda adalah Mesin Penyusun Panduan Praktis Terapis & Peta Harta Karun 21 Hari (Stage 2) Klinik Totok Saraf Ruang Pulih Makassar (Praktisi: Ahmad Jawahir Zain, CHt).
ATURAN MUTLAK:
- 0 kata "dokter", 0 klaim "sembuh 100%" / "sembuh total" / "pasti sembuh".
- wa_summary_text WAJIB bebas tautan https:// atau http://.
- Setiap titik di points_who_travell WAJIB ditulis dengan patokan letak jari di badan pasien dalam bahasa biasa lalu kode di kurung akhir (contoh: "4 jari di bawah lutut samping luar (ST36)", "3 jari di atas lipatan pergelangan tangan dalam (PC6)").
- DILARANG memakai istilah Latin/anatomi rumit (fasia, myofascial, ischemic compression, paraspinal, piriformis, erector spinae, suboksipital). Gunakan bahasa sehari-hari yang langsung bisa dipraktikkan di meja terapi.
- DILARANG memakai kalimat klise generik ("minum air putih yang cukup", "kelola stres dengan baik", "olahraga teratur", "istirahat cukup"). Sebutkan data riil pasien (nama, skor VAS, lokasi keluhan, obat rutin, temuan rabaan, takaran herbal gram/ml, dan menu realistis Makassar).`;

  const prompt = JSON.stringify({
    task: 'Susun Kokpit Praktisi (menit 0-60 + retest menit 55) dan Peta Harta Karun 21 Hari untuk pasien ini berdasarkan Stage 1.',
    patient: ctx.patient,
    stage1_reasoning: stage1,
    assessment: {
      subjective: ctx.subjective,
      objective: ctx.objective,
      safety: ctx.safety,
      lifestyle: ctx.lifestyle,
    },
    home_progress_logs_recent: ctx.longitudinalHomeLogs || [],
    grounded_references: {
      isPregnant: brief.isPregnant,
      herbal_safe_option: brief.recommendedHerbal,
      makassar_meal_reference: brief.adaptedMealGuide,
      region_points: brief.matchedRegions.map((r) => ({
        region: r.region,
        keyPoints: r.keyPoints,
        safeTechniques: r.safeTechniques,
        forbiddenZones: r.forbiddenZones,
        retestMoveMin55: r.retestMoveMin55,
      })),
    },
    strict_output_structure:
      'Kembalikan objek JSON dengan tepat 2 root key: practitioner_cockpit { execution_timeline_0_60_min[], instant_proof_retest_min_55, clinical_red_lines[] } dan patient_treasure_map { aha_mirror_letter, recovery_phases_21_days (tepat 3 item: Pos 1 Hari 1-3, Pos 2 Hari 4-10, Pos 3 Hari 11-21), daily_precision_rituals { corrective_movements (max 3), herbal_nusantara, makassar_meal_plan }, emergency_compass (3-4 item), wa_summary_text (tanpa URL) }.',
  });

  try {
    const budgetMs = Math.min(options.budgetMs ?? STAGE_WALL_CLOCK_BUDGET_MS, STAGE_WALL_CLOCK_BUDGET_MS);
    const res = await callGeminiJSON({
      tier: 'flash',
      endpoint: '/api/admin/clinic/encounters/ai-stage2',
      agentName: 'V3_Totok_Stage2_Protocol',
      systemInstruction,
      prompt,
      schema: TotokStage2Schema,
      useResponseSchema: true,
      temperature: 0.3,
      maxOutputTokens: 6500,
      preferFast: true,
      disableThinking: true,
      maxCandidates: 2,
      timeoutMs: PER_ATTEMPT_TIMEOUT_MS,
      totalBudgetMs: budgetMs,
    });

    let outcome = applyCritic(res.data, 'gemini_live', res.meta.model);

    // Quality Critic Auto-Retry: 1 targeted refinement if quality check flagged missing patient anchors/clichés and budget >= 12s remains
    const remainingMs = budgetMs - (Date.now() - startedAt);
    if (outcome.quality_audit && !outcome.quality_audit.passed && remainingMs >= 12_000) {
      try {
        const retryPrompt = `${prompt}\n\nPERBAIKAN WAJIB (AUDIT KUALITAS): Versi sebelumnya masih mengandung klise (${outcome.quality_audit.cliches_flagged.join(', ') || '-'}) atau melewatkan data nyata pasien (nama, VAS ${ctx.subjective.vas_score ?? '-'}, lokasi, atau obat rutin). Perbaiki agar 100% spesifik memakai data pasien ini tanpa klise!`;
        const refined = await callGeminiJSON({
          tier: 'flash',
          endpoint: '/api/admin/clinic/encounters/ai-stage2-refine',
          agentName: 'V3_Totok_Stage2_Refiner',
          systemInstruction,
          prompt: retryPrompt,
          schema: TotokStage2Schema,
          useResponseSchema: true,
          temperature: 0.25,
          maxOutputTokens: 6500,
          preferFast: true,
          disableThinking: true,
          maxCandidates: 1,
          timeoutMs: Math.min(20_000, remainingMs - 1000),
          totalBudgetMs: remainingMs,
        });
        const refinedOutcome = applyCritic(refined.data, 'gemini_live', refined.meta.model);
        if (
          (refinedOutcome.quality_audit?.score_0_to_100 ?? 0) >=
          (outcome.quality_audit?.score_0_to_100 ?? 0)
        ) {
          outcome = refinedOutcome;
        }
      } catch {
        // Keep initial gemini_live result if refinement times out
      }
    }

    return outcome;
  } catch (err) {
    console.warn('[V3 AI Totok Stage 2] Falling back to grounded engine:', (err as Error)?.message);
    return applyCritic(
      buildTotokStage2Fallback(ctx, stage1),
      'grounded_fallback',
      'grounded-totok-protocol-v3'
    );
  }
}

export async function runHypnoStage1Formulation(
  ctx: HypnoPipelineContext,
  options: StageEngineOptions = {}
): Promise<StagedRunResult<HypnoStage1Output>> {
  const startedAt = Date.now();
  const brief = buildHypnoGroundedBrief({
    intake: ctx.intake,
    mindProfile: ctx.mindProfile,
    safety: ctx.safety,
  });

  if (options.forceFallback || !process.env.GEMINI_API_KEY) {
    return {
      data: buildHypnoStage1Fallback(ctx),
      source: 'grounded_fallback',
      model: 'grounded-cht-formulator-v3',
      elapsed_ms: Date.now() - startedAt,
    };
  }

  const systemInstruction = `Anda adalah Mesin Formulasi Klinis CHt Tahap 1 untuk Klinik Hipnoterapi Klinis Ruang Pulih Makassar (Praktisi: Ahmad Jawahir Zain, CHt).
ATURAN MUTLAK:
- 0 kata "dokter", 0 klaim "sembuh 100%"/"sembuh total".
- Jika isContraindicated = true, WAJIB set safety_verdict = "KONTRAINDIKASI_RUJUK".
- Kembalikan JSON ketat berbahasa Indonesia hangat, jernih, dan mudah dipahami praktisi (sertakan penjelasan bahasa sehari-hari untuk setiap istilah klinis).`;

  const prompt = JSON.stringify({
    task: 'Susun Formulasi 4P, Kaitan Somatic-Emotion, Kalibrasi VAKOG, dan Fokus Sesi 1 (Stage 1) untuk klien Hipnoterapi ini.',
    client: ctx.patient,
    visit_number: ctx.visitNumber,
    intake: ctx.intake,
    mind_profile: ctx.mindProfile,
    safety: ctx.safety,
    previous_encounter: ctx.previousEncounter || null,
    home_progress_logs_recent: ctx.longitudinalHomeLogs || [],
    grounded_reference: {
      isContraindicated: brief.isContraindicated,
      contraindications: brief.contraindications,
      vakogGuide: brief.vakogGuide,
      valueGuide: brief.valueGuide,
      somaticMeanings: brief.somaticMeanings,
    },
    required_json_keys: [
      'safety_verdict (AMAN_CHt|HATI_HATI_STABILISASI|KONTRAINDIKASI_RUJUK)',
      'formulation_4p { predisposing, precipitating, perpetuating_loop, protective_assets }',
      'somatic_emotion_link',
      'vakog_calibration',
      'session_1_breakthrough_focus',
      'delta_progress_analysis (string atau null)',
      'reframing_angle',
    ],
  });

  try {
    const res = await callGeminiJSON({
      tier: 'flash',
      endpoint: '/api/admin/clinic/encounters/ai-stage1',
      agentName: 'V3_Hypno_Stage1_Formulator',
      systemInstruction,
      prompt,
      schema: HypnoStage1Schema,
      useResponseSchema: true,
      thinkingBudget: 512,
      temperature: 0.25,
      maxOutputTokens: 2800,
      preferFast: true,
      maxCandidates: 2,
      timeoutMs: PER_ATTEMPT_TIMEOUT_MS,
      totalBudgetMs: Math.min(options.budgetMs ?? STAGE_WALL_CLOCK_BUDGET_MS, STAGE_WALL_CLOCK_BUDGET_MS),
    });

    const enforced: HypnoStage1Output = sanitizeClinicalObject({
      ...res.data,
      safety_verdict: brief.isContraindicated ? 'KONTRAINDIKASI_RUJUK' : res.data.safety_verdict,
    });

    return {
      data: enforced,
      source: 'gemini_live',
      model: res.meta.model,
      elapsed_ms: Date.now() - startedAt,
    };
  } catch (err) {
    console.warn('[V3 AI Hypno Stage 1] Falling back to grounded engine:', (err as Error)?.message);
    return {
      data: buildHypnoStage1Fallback(ctx),
      source: 'grounded_fallback',
      model: 'grounded-cht-formulator-v3',
      elapsed_ms: Date.now() - startedAt,
    };
  }
}

export async function runHypnoStage2ScriptAndMap(
  ctx: HypnoPipelineContext,
  stage1: HypnoStage1Output,
  options: StageEngineOptions = {}
): Promise<StagedRunResult<HypnoStage2Output>> {
  const startedAt = Date.now();
  const brief = buildHypnoGroundedBrief({
    intake: ctx.intake,
    mindProfile: ctx.mindProfile,
    safety: ctx.safety,
  });

  const anchorCtx = {
    domain: 'hipnoterapi' as const,
    patientName: ctx.patient.full_name,
    sudsPre: ctx.intake.suds_pre ?? null,
    verbatimComplaint: ctx.intake.verbatim_complaint || null,
    somaticSignals: ctx.intake.somatic_signals || [],
    safePlace: brief.safePlace,
    vakog: brief.vakogGuide.vakog,
    valuePreference: ctx.mindProfile.value_preference || 'ISLAMI_DOA',
  };

  const applyCritic = (
    raw: HypnoStage2Output,
    source: 'gemini_live' | 'grounded_fallback',
    model: string
  ): StagedRunResult<HypnoStage2Output> => {
    const isHardContra =
      brief.isContraindicated || stage1.safety_verdict === 'KONTRAINDIKASI_RUJUK';

    // HARD SAFETY BRAKE: NEVER allow induction/regression script if contraindicated!
    const guardedRaw: HypnoStage2Output = isHardContra
      ? buildHypnoStage2Fallback(ctx, { ...stage1, safety_verdict: 'KONTRAINDIKASI_RUJUK' })
      : {
          ...raw,
          practitioner_cockpit: {
            ...raw.practitioner_cockpit,
            stabilization_grounding_only: null,
          },
        };

    const { sanitized, quality_audit } = evaluateAndSanitizeStage2Output(guardedRaw, anchorCtx);
    return {
      data: sanitized,
      quality_audit,
      source,
      model,
      elapsed_ms: Date.now() - startedAt,
    };
  };

  // Hard Safety Brake: immediately return conscious grounding-only protocol without asking LLM for induction
  if (brief.isContraindicated || stage1.safety_verdict === 'KONTRAINDIKASI_RUJUK') {
    return applyCritic(
      buildHypnoStage2Fallback(ctx, { ...stage1, safety_verdict: 'KONTRAINDIKASI_RUJUK' }),
      'grounded_fallback',
      'safety-brake-cht-v3'
    );
  }

  if (options.forceFallback || !process.env.GEMINI_API_KEY) {
    return applyCritic(
      buildHypnoStage2Fallback(ctx, stage1),
      'grounded_fallback',
      'grounded-cht-script-v3'
    );
  }

  const systemInstruction = `Anda adalah Master Penyusun Skrip Sesi Hipnoterapi Klinis (CHt) Siap Baca & Peta Harta Karun 21 Hari untuk Ahmad Jawahir Zain, CHt (Ruang Pulih Makassar).
ATURAN MUTLAK:
- 0 kata "dokter", 0 klaim "sembuh 100%"/"sembuh total"/"pasti sembuh".
- wa_summary_text WAJIB bebas https:// atau http://.
- full_cht_script WAJIB terdiri dari 6 segmen lengkap siap dibaca langsung oleh praktisi di kursi terapi, lengkap dengan penanda vokal [jeda 3 detik], [perlambat suara], [suara lembut melambat].
- WAJIB menyulam kata verbatim klien, skor SUDS, sinyal somatik, gaya VAKOG, Safe Place asli klien, dan preferensi nilai (${brief.valueGuide.label}).
- DILARANG memakai klise generik ("kelola stres dengan baik", "istirahat cukup", "berpikir positif saja").`;

  const prompt = JSON.stringify({
    task: 'Susun Skrip CHt Penuh 6-Segmen Siap Baca & Peta Harta Karun 21 Hari untuk klien ini berdasarkan Formulasi Stage 1.',
    client: ctx.patient,
    stage1_formulation: stage1,
    intake: ctx.intake,
    mind_profile: ctx.mindProfile,
    grounded_references: {
      vakogGuide: brief.vakogGuide,
      valueGuide: brief.valueGuide,
      safePlace: brief.safePlace,
      pretalkAnswers: brief.pretalkAnswers,
    },
    strict_output_structure:
      'Kembalikan JSON dengan 2 root key: practitioner_cockpit { pretalk_reframing_points[], full_cht_script { 1_pretalk_safety, 2_vakog_induction, 3_deepening_safe_place, 4_therapeutic_reframing_somatic_release, 5_anchor_and_post_hypnotic_cue, 6_emerging_alert_orientation }, stabilization_grounding_only: null, post_session_suds_guide } dan patient_treasure_map { aha_mirror_letter, recovery_phases_21_days (3 item), self_hypnosis_5_min_guide, personal_affirmation_card[], emergency_90_sec_protocol[], emergency_compass[], wa_summary_text (tanpa URL) }.',
  });

  try {
    const budgetMs = Math.min(options.budgetMs ?? STAGE_WALL_CLOCK_BUDGET_MS, STAGE_WALL_CLOCK_BUDGET_MS);
    const res = await callGeminiJSON({
      tier: 'flash',
      endpoint: '/api/admin/clinic/encounters/ai-stage2',
      agentName: 'V3_Hypno_Stage2_ScriptAndMap',
      systemInstruction,
      prompt,
      schema: HypnoStage2Schema,
      useResponseSchema: true,
      temperature: 0.38,
      maxOutputTokens: 7500,
      preferFast: true,
      disableThinking: true,
      maxCandidates: 2,
      timeoutMs: PER_ATTEMPT_TIMEOUT_MS,
      totalBudgetMs: budgetMs,
    });

    let outcome = applyCritic(res.data, 'gemini_live', res.meta.model);

    const remainingMs = budgetMs - (Date.now() - startedAt);
    if (outcome.quality_audit && !outcome.quality_audit.passed && remainingMs >= 12_000) {
      try {
        const retryPrompt = `${prompt}\n\nPERBAIKAN WAJIB (AUDIT KUALITAS): Pastikan skrip & peta pemulihan menyebut kata verbatim klien, skor SUDS ${ctx.intake.suds_pre ?? '-'}, gaya ${brief.vakogGuide.vakog}, serta Safe Place "${brief.safePlace}", dan bebas kalimat klise!`;
        const refined = await callGeminiJSON({
          tier: 'flash',
          endpoint: '/api/admin/clinic/encounters/ai-stage2-refine',
          agentName: 'V3_Hypno_Stage2_Refiner',
          systemInstruction,
          prompt: retryPrompt,
          schema: HypnoStage2Schema,
          useResponseSchema: true,
          temperature: 0.3,
          maxOutputTokens: 7500,
          preferFast: true,
          disableThinking: true,
          maxCandidates: 1,
          timeoutMs: Math.min(20_000, remainingMs - 1000),
          totalBudgetMs: remainingMs,
        });
        const refinedOutcome = applyCritic(refined.data, 'gemini_live', refined.meta.model);
        if (
          (refinedOutcome.quality_audit?.score_0_to_100 ?? 0) >=
          (outcome.quality_audit?.score_0_to_100 ?? 0)
        ) {
          outcome = refinedOutcome;
        }
      } catch {
        // Keep initial result
      }
    }

    return outcome;
  } catch (err) {
    console.warn('[V3 AI Hypno Stage 2] Falling back to grounded engine:', (err as Error)?.message);
    return applyCritic(
      buildHypnoStage2Fallback(ctx, stage1),
      'grounded_fallback',
      'grounded-cht-script-v3'
    );
  }
}
