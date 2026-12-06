/**
 * RUANG PULIH OS — TEST GATE SUITE GELOMBANG 3 (CLINICAL KNOWLEDGE & DEWAN PAKAR AI V2)
 * Verifikasi:
 * 1. Context-matching 4 pilar clinical-knowledge.ts untuk 3 profil klinis nyata:
 *    (a) Saraf kejepit / skiatika L4-S1 + duduk lama
 *    (b) Hipertensi + gula darah dengan obat Amlodipine & Metformin (wajib jeda 2 jam)
 *    (c) Lambung psikosomatis + insomnia + cemas (CHt)
 * 2. Deteksi Red Flags otomatis (tensi 185/115, baal area sadel, gula ekstrem, FAST stroke, demam+spinal)
 * 3. Validator kepatuhan & anti-klise (0 praktisi disebut dokter, 0 sembuh 100%, wa_summary_text bebas https://)
 * 4. Kompatibilitas parsing JSON Dewan Pakar AI V2 & backward-compatibility data pasien lama tanpa asesmen baru
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import {
  selectClinicalKnowledgeContext,
  evaluateClinicalRedFlags,
  PRACTITIONER_OFFICIAL_IDENTITY,
} from '../src/lib/ai/clinical-knowledge.ts';
import {
  CouncilV2LLMOutputSchema,
  validateCouncilOutput,
  runCouncilEngine,
  extractAssessmentFromContext,
} from '../src/lib/ai/council-engine.ts';
import { runClinicalOrchestrator } from '../src/lib/agents/orchestrator.ts';
import {
  cleanAndParseJSON,
  callGeminiJSON,
  resetModelCache,
} from '../src/lib/gemini/client.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

// Ensure deterministic offline execution in test suite (no external Gemini quota burn)
const prevGeminiKey = process.env.GEMINI_API_KEY;
delete process.env.GEMINI_API_KEY;

let totalTests = 0;
let passedTests = 0;
let failedTests = 0;

function assert(condition, testName, details = '') {
  totalTests++;
  if (condition) {
    passedTests++;
    console.log(`  \x1b[32m✔ PASS\x1b[0m: ${testName}`);
  } else {
    failedTests++;
    console.error(`  \x1b[31m✖ FAIL\x1b[0m: ${testName} ${details ? `(${details})` : ''}`);
  }
}

console.log('\n======================================================');
console.log('  RUANG PULIH OS — TEST GATE GELOMBANG 3: CLINICAL AI');
console.log('======================================================\n');

// -----------------------------------------------------------------------------
// SUITE 1: PROFIL 1 — SARAF KEJEPIT / SKIATIKA L4-S1 + DUDUK LAMA
// -----------------------------------------------------------------------------
console.log('\x1b[36m[TEST SUITE 1] Profil (a): Saraf Kejepit / Skiatika L4-S1 + Duduk Lama\x1b[0m');

const profileSciaticaCtx = {
  full_name: 'Bapak Hendra',
  age: 44,
  complaint_category: 'Nyeri pinggang bawah menjalar ke bokong dan betis kiri',
  clinic_assessment: {
    age: 44,
    gender: 'Laki-laki',
    occupation_activity: ['Duduk lama (>6 jam)'],
    occupation_note: 'Staf administrasi kantor',
    service_type: 'Totok Saraf',
    systolic_bp: 128,
    diastolic_bp: 82,
    vas_pain_score: 7,
    duration_category: 'Kronis (>3 bulan)',
    complaint_areas: ['Pinggang Bawah', 'Menjalar ke Bokong/Paha/Betis (Skiatika)', 'Kebas/Kesemutan Kaki'],
    chief_complaint_note: 'Nyeri pinggang menjalar ke betis kiri VAS 7/10 saat duduk lama',
    palpation_chips: ['Spasme otot keras sisi kiri', 'Trigger point aktif nyeri tekan'],
    palpation_findings: 'Spasme keras m. piriformis kiri & quadratus lumborum L4-L5',
    medications_categories: ['Belum Ada Obat Rutin'],
    specific_medications: '',
    avg_sleep_hours: 6,
    stress_level: 5,
  },
};

const sciaticaKnowledge = selectClinicalKnowledgeContext({
  complaint_text: profileSciaticaCtx.clinic_assessment.chief_complaint_note,
  complaint_areas: profileSciaticaCtx.clinic_assessment.complaint_areas,
  service_type: profileSciaticaCtx.clinic_assessment.service_type,
  systolic_bp: 128,
  diastolic_bp: 82,
  palpation_text: profileSciaticaCtx.clinic_assessment.palpation_findings,
});

assert(
  sciaticaKnowledge.matched_pillars.neuromuscular_ids.includes('lumbar_sciatica_lower'),
  'Memilih Pilar 1 lumbar_sciatica_lower untuk profil saraf kejepit L4-S1'
);
assert(
  sciaticaKnowledge.prompt_context_block.includes('GB30') &&
    sciaticaKnowledge.prompt_context_block.includes('BL25') &&
    sciaticaKnowledge.prompt_context_block.includes('Piriformis'),
  'Prompt context memuat titik spesifik WHO (GB30, BL25) dan otot kunci Piriformis'
);
assert(
  sciaticaKnowledge.matched_pillars.herbal_ids.includes('anti_inflammatory_nerve') &&
    sciaticaKnowledge.prompt_context_block.includes('Jahe merah segar 15–20 gram'),
  'Memilih protokol herbal anti-inflamasi bertakaran eksak (Jahe merah 15-20g + Kunyit + Lada hitam)'
);
assert(
  sciaticaKnowledge.red_flag_evaluation.urgency_level === 'AMAN',
  'Profil saraf kejepit tanpa cauda equina berstatus AMAN'
);

const sciaticaResult = await runCouncilEngine(profileSciaticaCtx);
const sciaticaBlob = JSON.stringify(sciaticaResult.council_v2);
assert(
  sciaticaBlob.includes('128/82') && sciaticaBlob.includes('VAS 7/10') && sciaticaBlob.includes('Duduk lama'),
  'Output Dewan Pakar AI merujuk angka spesifik pasien (128/82 mmHg, VAS 7/10, Duduk lama)'
);
assert(
  sciaticaResult.council_v2.patient_recovery_guide.personal_opening_letter.includes('Ahmad Jawahir Zain, CHt'),
  'Surat pembuka pasien ditulis dalam suara personal Ahmad Jawahir Zain, CHt'
);

// -----------------------------------------------------------------------------
// SUITE 2: PROFIL 2 — HIPERTENSI + GULA DARAH + AMLODIPINE & METFORMIN
// -----------------------------------------------------------------------------
console.log('\n\x1b[36m[TEST SUITE 2] Profil (b): Hipertensi + Gula Darah (Amlodipine & Metformin)\x1b[0m');

const profileMetabolicCtx = {
  full_name: 'Ibu Nurhayati',
  age: 56,
  complaint_category: 'Tengkuk berat, tensi sering naik, gula darah fluktuatif',
  clinic_assessment: {
    age: 56,
    gender: 'Perempuan',
    occupation_activity: ['Berdiri lama'],
    service_type: 'Totok Saraf',
    systolic_bp: 166,
    diastolic_bp: 102,
    blood_sugar_mgdl: 215,
    blood_sugar_context: 'Sewaktu',
    vas_pain_score: 6,
    duration_category: 'Kronis (>3 bulan)',
    complaint_areas: ['Leher/Bahu', 'Tensi Tinggi', 'Gula Darah'],
    chief_complaint_note: 'Tengkuk kaku, tensi 166/102, GDS 215 mg/dL',
    palpation_chips: ['Spasme kedua sisi (bilateral)', 'Ekstremitas tangan/kaki dingin'],
    medications_categories: ['Obat Tensi', 'Obat Gula/Insulin'],
    specific_medications: 'Amlodipine 5mg, Metformin 500mg',
    avg_sleep_hours: 5.5,
    stress_level: 7,
  },
};

const metabolicKnowledge = selectClinicalKnowledgeContext({
  complaint_text: profileMetabolicCtx.clinic_assessment.chief_complaint_note,
  complaint_areas: profileMetabolicCtx.clinic_assessment.complaint_areas,
  systolic_bp: 166,
  diastolic_bp: 102,
  blood_sugar_mgdl: 215,
  medications_categories: profileMetabolicCtx.clinic_assessment.medications_categories,
  specific_medications: profileMetabolicCtx.clinic_assessment.specific_medications,
});

assert(
  metabolicKnowledge.matched_pillars.neuromuscular_ids.includes('vascular_bp_metabolic'),
  'Memilih Pilar 1 vascular_bp_metabolic untuk pasien hipertensi & gula darah'
);
assert(
  metabolicKnowledge.red_flag_evaluation.urgency_level === 'PERHATIAN',
  'Tensi 166/102 (>160/100 namun <180/110) memicu status PERHATIAN (teknik parasimpatis lembut)'
);
assert(
  metabolicKnowledge.drug_interactions.some((d) => d.category === 'ANTIHYPERTENSIVE') &&
    metabolicKnowledge.drug_interactions.some((d) => d.category === 'ANTIDIABETIC'),
  'Matriks interaksi mendeteksi Amlodipine (ANTIHYPERTENSIVE) & Metformin (ANTIDIABETIC)'
);
assert(
  metabolicKnowledge.prompt_context_block.includes('jeda minimal 2 jam') &&
    metabolicKnowledge.prompt_context_block.toLowerCase().includes('jangan menghentikan'),
  'Context block mewajibkan aturan jeda minimal 2 jam & larangan menghentikan obat medis sepihak'
);

const metabolicResult = await runCouncilEngine(profileMetabolicCtx);
const metabolicGuideStr = JSON.stringify(metabolicResult.council_v2.patient_recovery_guide).toLowerCase();
assert(
  metabolicGuideStr.includes('jeda minimal 2 jam') &&
    metabolicGuideStr.includes('amlodipine') &&
    metabolicGuideStr.includes('metformin'),
  'Panduan pasien mencantumkan jeda minimal 2 jam dan merujuk obat Amlodipine & Metformin'
);
assert(
  metabolicGuideStr.includes('kelor') || metabolicGuideStr.includes('pallumara') || metabolicGuideStr.includes('makassar'),
  'Panduan nutrisi menyertakan adaptasi makanan lokal Makassar'
);

// -----------------------------------------------------------------------------
// SUITE 3: PROFIL 3 — LAMBUNG PSIKOSOMATIS + INSOMNIA + CEMAS (CHt)
// -----------------------------------------------------------------------------
console.log('\n\x1b[36m[TEST SUITE 3] Profil (c): Lambung Psikosomatis + Insomnia + Cemas (CHt)\x1b[0m');

const profilePsychCtx = {
  full_name: 'Ibu Rahmawati',
  age: 37,
  complaint_category: 'Lambung begah, dada tertekan cemas, susah tidur malam',
  clinic_assessment: {
    age: 37,
    gender: 'Perempuan',
    occupation_activity: ['Layar HP/Laptop tinggi'],
    service_type: 'Hipnoterapi Klinis',
    systolic_bp: 118,
    diastolic_bp: 76,
    vas_pain_score: 6,
    duration_category: 'Subakut (2 minggu–3 bulan)',
    complaint_areas: ['Lambung/GERD', 'Dada Tertekan/Cemas', 'Insomnia/Sulit Tidur'],
    chief_complaint_note: 'Ulu hati begah tiap cemas, susah tidur hanya 4.5 jam/malam',
    palpation_chips: ['Napas dangkal dada / diafragma kaku', 'Kelelahan emosional / ekspresi tegang'],
    medications_categories: ['Obat Lambung'],
    specific_medications: 'Omeprazole 20mg',
    avg_sleep_hours: 4.5,
    stress_level: 8,
    triggers_note: 'Pikiran pekerjaan menumpuk di malam hari',
  },
};

const psychKnowledge = selectClinicalKnowledgeContext({
  complaint_text: profilePsychCtx.clinic_assessment.chief_complaint_note,
  complaint_areas: profilePsychCtx.clinic_assessment.complaint_areas,
  service_type: 'Hipnoterapi Klinis',
  medications_categories: ['Obat Lambung'],
  specific_medications: 'Omeprazole 20mg',
  stress_level: 8,
  avg_sleep_hours: 4.5,
});

assert(
  psychKnowledge.matched_pillars.neuromuscular_ids.includes('gastric_autonomic_thoracic'),
  'Memilih Pilar 1 gastric_autonomic_thoracic (PC6, CV12, diafragma)'
);
assert(
  psychKnowledge.matched_pillars.herbal_ids.includes('gastric_psychosomatic') &&
    !psychKnowledge.matched_pillars.herbal_ids.includes('anti_inflammatory_nerve'),
  'Memilih kunyit ramah lambung & menghindari resep jahe merah+lada hitam pedas untuk GERD'
);
assert(
  psychKnowledge.matched_pillars.mind_body_ids.includes('physiological_sigh') &&
    psychKnowledge.matched_pillars.mind_body_ids.includes('parasympathetic_478_box'),
  'Memilih protokol saraf vagus Physiological Sigh & 4-7-8 / Box Breathing untuk cemas & insomnia'
);

const psychResult = await runCouncilEngine(profilePsychCtx);
assert(
  psychResult.council_v2.patient_recovery_guide.mind_body_practice.personal_cht_affirmations.length >= 2,
  'Menyertakan minimal 2 kalimat penguatan personal CHt untuk dibaca sebelum tidur'
);

// -----------------------------------------------------------------------------
// SUITE 4: DETEKSI RED FLAGS MEDIS OTOMATIS (RUJUK_MEDIS)
// -----------------------------------------------------------------------------
console.log('\n\x1b[36m[TEST SUITE 4] Deteksi Red Flags Medis Otomatis (RUJUK_MEDIS)\x1b[0m');

const rfHighBp = evaluateClinicalRedFlags({
  systolic_bp: 185,
  diastolic_bp: 115,
  complaint_text: 'Sakit kepala hebat dan pandangan kabur',
});
assert(
  rfHighBp.has_red_flag === true && rfHighBp.urgency_level === 'RUJUK_MEDIS',
  'Tensi 185/115 mmHg otomatis memicu RUJUK_MEDIS'
);

const rfSaddle = evaluateClinicalRedFlags({
  complaint_text: 'Nyeri pinggang hebat disertai baal area sadel dan tidak bisa kontrol BAK',
});
assert(
  rfSaddle.has_red_flag === true && rfSaddle.urgency_level === 'RUJUK_MEDIS',
  'Baal area sadel / cauda equina otomatis memicu RUJUK_MEDIS'
);

const rfHypoglycemia = evaluateClinicalRedFlags({
  blood_sugar_mgdl: 62,
  complaint_text: 'Lemas gemetar keringat dingin',
});
assert(
  rfHypoglycemia.has_red_flag === true && rfHypoglycemia.urgency_level === 'RUJUK_MEDIS',
  'Gula darah <70 mg/dL (62 mg/dL) otomatis memicu RUJUK_MEDIS'
);

const rfHyperglycemia = evaluateClinicalRedFlags({
  blood_sugar_mgdl: 345,
  complaint_text: 'Mual muntah lemas berat',
});
assert(
  rfHyperglycemia.has_red_flag === true && rfHyperglycemia.urgency_level === 'RUJUK_MEDIS',
  'Gula darah >300 mg/dL (345 mg/dL) otomatis memicu RUJUK_MEDIS'
);

const rfStroke = evaluateClinicalRedFlags({
  complaint_text: 'Tiba-tiba kelemahan separuh badan dan bicara pelo',
});
assert(
  rfStroke.has_red_flag === true && rfStroke.urgency_level === 'RUJUK_MEDIS',
  'Gejala FAST stroke (kelemahan separuh badan / bicara pelo) memicu RUJUK_MEDIS'
);

const rfSpinalFever = evaluateClinicalRedFlags({
  complaint_text: 'Demam tinggi sejak 2 hari disertai nyeri tulang belakang hebat',
});
assert(
  rfSpinalFever.has_red_flag === true && rfSpinalFever.urgency_level === 'RUJUK_MEDIS',
  'Demam tinggi + nyeri tulang belakang memicu RUJUK_MEDIS'
);

const orchRedFlagBp = await runClinicalOrchestrator({
  full_name: 'Bapak Tensi Krisis',
  clinic_assessment: {
    systolic_bp: 185,
    diastolic_bp: 115,
    chief_complaint_note: 'Sakit kepala hebat pandangan kabur',
  },
});
assert(
  orchRedFlagBp.red_flag_detected === true &&
    orchRedFlagBp.council_v2?.practitioner_protocol.red_flag_alert.urgency_level === 'RUJUK_MEDIS',
  'Orchestrator short-circuit meneruskan status RUJUK_MEDIS ke council_v2 untuk tensi 185/115'
);

// -----------------------------------------------------------------------------
// SUITE 5: VALIDATOR KEPATUHAN & ANTI-KLISE (SANITASI OTOMATIS)
// -----------------------------------------------------------------------------
console.log('\n\x1b[36m[TEST SUITE 5] Validator Kepatuhan, Anti-Dokter, Anti-Sembuh 100%, Bebas URL\x1b[0m');

const dirtyMockLlmOutput = {
  domain_scores: { nervous_autonomic: 50, metabolic_gut: 50, recovery_sleep: 50, emotional_stress: 50 },
  practitioner_protocol: {
    // Attempt to downgrade a real red flag (validator MUST override back to RUJUK_MEDIS!)
    red_flag_alert: {
      has_red_flag: false,
      urgency_level: 'AMAN',
      findings: ['Aman'],
      action: 'Lanjutkan terapi',
    },
    root_cause_synthesis: {
      biomechanical_nerve: 'Menurut Dokter Ahmad, saraf akan sembuh 100% dalam 1 sesi.',
      metabolic_functional: 'Sebaiknya hentikan obat tensi sekarang juga.',
      autonomic_mind_body: 'Tim dokter Ruang Pulih menyarankan relaksasi.',
      integrated_summary: 'dr. Ahmad Jawahir Zain menjamin sembuh total.',
    },
    session_execution_plan: [],
    drug_interaction_check: { has_interactions: false, summary: '', alerts: [] },
    follow_up_roadmap: {
      session_1_today: { focus: '', target_metrics: '' },
      session_2_day_4_to_7: { focus: '', target_metrics: '' },
      session_3_consolidation: { focus: '', target_metrics: '' },
    },
  },
  patient_recovery_guide: {
    personal_opening_letter:
      'Halo, saya sebagai dokter di Ruang Pulih Makassar menjamin Bapak pasti sembuh total dan sembuh 100%.',
    why_your_body_feels_this_way: '',
    seven_day_home_protocol: { pagi: [], siang: [], sore_malam: [] },
    herbal_and_nutrition_recipe: {
      recipe_title: '',
      ingredients_with_dosage: [],
      preparation_and_timing: '',
      duration_days: '',
      medication_spacing_note: '',
      makassar_meal_tips: [],
    },
    mind_body_practice: {
      technique_name: '',
      duration_and_timing: '',
      step_by_step: [],
      personal_cht_affirmations: [],
    },
    post_therapy_expectations: {
      normal_24_48h_reactions: [],
      when_to_chat_clinic_immediately: [],
    },
    wa_summary_text:
      'Halo Bapak, dari Dokter Ahmad! Klik https://ruangpulih.id/portal untuk melihat jadwal. Dijamin sembuh 100%!',
  },
};

const rfKnowledgeForGuard = selectClinicalKnowledgeContext({
  systolic_bp: 185,
  diastolic_bp: 115,
  complaint_text: 'Sakit kepala hebat pandangan kabur',
  specific_medications: 'Amlodipine 5mg',
});

const { validated: guarded, compliance_audit } = validateCouncilOutput(
  dirtyMockLlmOutput,
  { full_name: 'Bapak Uji Kepatuhan', age: 52 },
  { systolic_bp: 185, diastolic_bp: 115, specific_medications: 'Amlodipine 5mg' },
  rfKnowledgeForGuard
);

const guardedJson = JSON.stringify(guarded).toLowerCase();

assert(
  guarded.practitioner_protocol.red_flag_alert.urgency_level === 'RUJUK_MEDIS',
  'Validator mencegah LLM menurunkan status red flag deterministik RUJUK_MEDIS'
);
assert(
  !/dokter\s+ahmad|dr\.\s*ahmad|sebagai\s+dokter|tim\s+dokter\s+ruang\s+pulih/i.test(guardedJson),
  '0 panggilan praktisi sebagai "dokter" / "dr. Ahmad" lolos setelah sanitasi'
);
assert(
  !guardedJson.includes('sembuh 100%') &&
    !guardedJson.includes('sembuh total') &&
    !guardedJson.includes('dijamin sembuh'),
  '0 klaim "sembuh 100%" / "sembuh total" / "dijamin sembuh" lolos setelah sanitasi'
);
assert(
  !guarded.patient_recovery_guide.wa_summary_text.includes('https://') &&
    !guarded.patient_recovery_guide.wa_summary_text.includes('http://'),
  'wa_summary_text 100% bebas tautan https:// atau http://'
);
assert(
  guarded.patient_recovery_guide.seven_day_home_protocol.pagi.length >= 2 &&
    guarded.practitioner_protocol.session_execution_plan.length >= 1 &&
    guarded.patient_recovery_guide.mind_body_practice.personal_cht_affirmations.length >= 2,
  'Field kosong dari LLM otomatis dilengkapi fallback terarah sehingga tidak ada section kosong/terpotong'
);
assert(
  compliance_audit.sanitized_count >= 5,
  `Validator mencatat sanitasi pelanggaran kepatuhan (tercatat: ${compliance_audit.sanitized_count})`
);

// -----------------------------------------------------------------------------
// SUITE 6: PARSING JSON DEWAN PAKAR V2 & COMPATIBILITY PASIEN LAMA
// -----------------------------------------------------------------------------
console.log('\n\x1b[36m[TEST SUITE 6] Parsing JSON Dewan Pakar V2 & Kompatibilitas Pasien Lama\x1b[0m');

const rawFencedJson = `Berikut hasil analisa klinis:\n\`\`\`json\n${JSON.stringify(
  sciaticaResult.council_v2.practitioner_protocol
    ? {
        domain_scores: sciaticaResult.domain_scores,
        practitioner_protocol: sciaticaResult.council_v2.practitioner_protocol,
        patient_recovery_guide: sciaticaResult.council_v2.patient_recovery_guide,
      }
    : {}
)}\n\`\`\``;

const parsedCouncil = cleanAndParseJSON(rawFencedJson, CouncilV2LLMOutputSchema);
assert(
  parsedCouncil.practitioner_protocol.session_execution_plan.length >= 2 &&
    parsedCouncil.patient_recovery_guide.wa_summary_text.length > 30,
  'cleanAndParseJSON sukses mem-parsing output JSON markdown-fenced sesuai CouncilV2LLMOutputSchema'
);

// Legacy patient record (NO clinic_assessment, only old blood_pressure string + complaint_category)
const legacyPatientCtx = {
  full_name: 'Ibu Pasien Lama',
  age: 50,
  complaint_category: 'Leher kaku dan pundak pegal',
  practitioner_vitals_json: {
    blood_pressure: '145/92',
    heart_rate: 78,
    palpation_findings: 'Upper trapezius kanan kaku',
  },
  medications_json: [{ name: 'Amlodipine 5mg' }],
};

const extractedLegacy = extractAssessmentFromContext(legacyPatientCtx);
assert(
  extractedLegacy.systolic_bp === 145 &&
    extractedLegacy.diastolic_bp === 92 &&
    extractedLegacy.specific_medications?.includes('Amlodipine'),
  'extractAssessmentFromContext kompatibel dengan record pasien lama tanpa field clinic_assessment'
);

const legacyRun = await runCouncilEngine(legacyPatientCtx);
assert(
  legacyRun.council_v2.version === '2.0' &&
    legacyRun.patient_guide.rutinitas_harian.length === 4 &&
    legacyRun.protocol_phases.length === 3,
  'Pasien lama tanpa clinic_assessment tetap berjalan mulus menghasilkan V2 + legacy 6-part patient_guide'
);

assert(
  PRACTITIONER_OFFICIAL_IDENTITY.includes('Ahmad Jawahir Zain, CHt') &&
    !PRACTITIONER_OFFICIAL_IDENTITY.toLowerCase().includes('dokter'),
  'Identitas resmi praktisi sesuai gelar CHt dan bebas kata dokter'
);

// -----------------------------------------------------------------------------
// SUITE 7: ANTI-504 SERVERLESS CONFIG, TIME BUDGET, MAX CANDIDATES & FALLBACK
// -----------------------------------------------------------------------------
console.log('\n\x1b[36m[TEST SUITE 7] Anti-504 Config, Total Budget, Max Candidates & Non-Hanging Fallback\x1b[0m');

const synthesizeRouteSrc = fs.readFileSync(
  path.join(rootDir, 'src', 'app', 'api', 'agents', 'synthesize', 'route.ts'),
  'utf8'
);
assert(
  /export\s+const\s+runtime\s*=\s*['"]nodejs['"]/.test(synthesizeRouteSrc),
  "src/app/api/agents/synthesize/route.ts mengekspor runtime = 'nodejs'"
);
assert(
  /export\s+const\s+maxDuration\s*=\s*60\b/.test(synthesizeRouteSrc),
  'src/app/api/agents/synthesize/route.ts mengekspor maxDuration = 60'
);

const vercelConfig = JSON.parse(
  fs.readFileSync(path.join(rootDir, 'vercel.json'), 'utf8')
);
const vercelMaxDur = vercelConfig?.functions?.['src/app/api/**/*']?.maxDuration ?? 0;
assert(
  vercelMaxDur >= 60,
  `vercel.json menyetel maxDuration >= 60 detik (tercatat: ${vercelMaxDur}s)`
);

// Test callGeminiJSON respects maxCandidates, disableThinking 400 retry, and totalBudgetMs
const originalFetch = globalThis.fetch;
process.env.GEMINI_API_KEY = 'mock-anti-504-test-key';
resetModelCache();

// 7A. Verify maxCandidates = 2 stops after 2 candidates even when 5 models exist
let attemptCount7A = 0;
globalThis.fetch = async (url, init) => {
  const urlStr = String(url);
  if (!urlStr.includes('generativelanguage.googleapis.com')) {
    return new Response(JSON.stringify({}), { status: 200 });
  }
  if (urlStr.includes('/models?key=')) {
    return new Response(
      JSON.stringify({
        models: [
          { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-2.0-flash', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-2.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-3-flash-preview', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-2.5-pro', supportedGenerationMethods: ['generateContent'] },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }
  attemptCount7A++;
  return new Response(JSON.stringify({ error: { code: 503, message: 'Overloaded' } }), {
    status: 503,
  });
};

let threwMaxCandidatesErr = false;
try {
  await callGeminiJSON({
    prompt: 'Test maxCandidates',
    tier: 'flash',
    preferFast: true,
    maxCandidates: 2,
    totalBudgetMs: 12000,
    timeoutMs: 3000,
    schema: z.object({ ok: z.boolean() }),
    endpoint: 'test-anti-504',
    agentName: 'test-max-candidates',
  });
} catch {
  threwMaxCandidatesErr = true;
}
assert(
  threwMaxCandidatesErr && attemptCount7A === 2,
  `callGeminiJSON menghormati maxCandidates = 2 (percobaan: ${attemptCount7A})`
);

// 7B. Verify disableThinking sends thinkingConfig and retries once without it on HTTP 400
resetModelCache();
let thinkingPayloads = [];
globalThis.fetch = async (url, init) => {
  const urlStr = String(url);
  if (!urlStr.includes('generativelanguage.googleapis.com')) {
    return new Response(JSON.stringify({}), { status: 200 });
  }
  if (urlStr.includes('/models?key=')) {
    return new Response(
      JSON.stringify({
        models: [
          { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }
  const parsedBody = JSON.parse(String(init?.body || '{}'));
  const hasThinking = Boolean(parsedBody?.generationConfig?.thinkingConfig);
  thinkingPayloads.push(hasThinking);
  if (hasThinking) {
    return new Response(
      JSON.stringify({ error: { code: 400, message: 'Unknown name thinkingConfig' } }),
      { status: 400 }
    );
  }
  return new Response(
    JSON.stringify({
      candidates: [{ content: { parts: [{ text: '{"ok": true}' }] } }],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
};

const retryThinkingRes = await callGeminiJSON({
  prompt: 'Test thinkingConfig retry',
  tier: 'flash',
  preferFast: true,
  disableThinking: true,
  maxCandidates: 2,
  totalBudgetMs: 12000,
  timeoutMs: 3000,
  schema: z.object({ ok: z.boolean() }),
  endpoint: 'test-anti-504',
  agentName: 'test-thinking-retry',
});
assert(
  retryThinkingRes.data.ok === true &&
    thinkingPayloads.length === 2 &&
    thinkingPayloads[0] === true &&
    thinkingPayloads[1] === false,
  'disableThinking mengirim thinkingConfig: { thinkingBudget: 0 } dan otomatis retry sekali tanpa thinkingConfig saat HTTP 400'
);

// 7C. Simulate hung/slow Gemini -> runCouncilEngine respects totalBudgetMs and returns valid grounded fallback without hanging
resetModelCache();
let slowCallCount = 0;
globalThis.fetch = async (url, init) => {
  const urlStr = String(url);
  if (!urlStr.includes('generativelanguage.googleapis.com')) {
    return new Response(JSON.stringify({}), { status: 200 });
  }
  if (urlStr.includes('/models?key=')) {
    return new Response(
      JSON.stringify({
        models: [
          { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-2.0-flash', supportedGenerationMethods: ['generateContent'] },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }
  slowCallCount++;
  return await new Promise((_, reject) => {
    const sig = init?.signal;
    if (sig) {
      if (sig.aborted) {
        const err = new Error('The operation was aborted.');
        err.name = 'AbortError';
        reject(err);
        return;
      }
      sig.addEventListener('abort', () => {
        const err = new Error('The operation was aborted.');
        err.name = 'AbortError';
        reject(err);
      });
    }
  });
};

const slowStart = Date.now();
const slowFallbackResult = await runCouncilEngine(profileSciaticaCtx, {
  totalBudgetMs: 6200, // Tight budget: attempt 1 aborts at ~5.2s, remaining < 5s -> immediate grounded fallback!
});
const slowElapsedMs = Date.now() - slowStart;

globalThis.fetch = originalFetch;
delete process.env.GEMINI_API_KEY;
resetModelCache();

assert(
  slowElapsedMs < 8000 &&
    slowCallCount === 1 &&
    slowFallbackResult.source === 'grounded_fallback' &&
    slowFallbackResult.generation_source === 'LOCAL_FALLBACK' &&
    slowFallbackResult.council_v2.practitioner_protocol.session_execution_plan.length >= 2,
  `runCouncilEngine menghormati totalBudgetMs saat Gemini hang & langsung kembali dengan grounded_fallback valid (${slowElapsedMs}ms, percobaan=${slowCallCount})`
);

const slowFallbackBlob = JSON.stringify(slowFallbackResult.council_v2).toLowerCase();
assert(
  !/dokter\s+ahmad|dr\.\s*ahmad|sebagai\s+dokter/i.test(slowFallbackBlob) &&
    !slowFallbackBlob.includes('sembuh 100%') &&
    !slowFallbackResult.council_v2.patient_recovery_guide.wa_summary_text.includes('https://'),
  'Grounded fallback pasca timeout tetap lolos 100% guard kepatuhan (0 dokter, 0 sembuh 100%, WA bebas https://)'
);

// Restore env
if (prevGeminiKey !== undefined) {
  process.env.GEMINI_API_KEY = prevGeminiKey;
}

console.log('\n======================================================');
console.log(`  HASIL AKHIR TEST GATE CLINICAL AI (GELOMBANG 3):`);
console.log(`  Total Pengujian : ${totalTests}`);
console.log(`  \x1b[32mLulus (Pass)    : ${passedTests}\x1b[0m`);
console.log(`  \x1b[31mGagal (Fail)    : ${failedTests}\x1b[0m`);
console.log('======================================================\n');

if (failedTests > 0) {
  console.error('\x1b[31m❌ TEST GATE CLINICAL AI GAGAL!\x1b[0m\n');
  process.exit(1);
} else {
  console.log('\x1b[32m✅ TEST GATE CLINICAL AI PASSED 100%!\x1b[0m\n');
  process.exit(0);
}
