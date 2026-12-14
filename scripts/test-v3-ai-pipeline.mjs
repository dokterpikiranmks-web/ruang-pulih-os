/**
 * RUANG PULIH OS V3 — TEST GATE: FASE C (2-STAGE AI PIPELINE, FULL CHT SCRIPT & QUALITY CRITIC)
 *
 * Verifikasi:
 * 1. Kedua endpoint ai-stage1 & ai-stage2 mengekspor runtime = 'nodejs' & maxDuration = 60,
 *    serta memproteksi encounter SIGNED_LOCKED dan validasi prasyarat Stage 1.
 * 2. quality-critic.ts akurat menangkap & mensanitasi "dokter", "sembuh 100%"/"sembuh total",
 *    tautan https:// pada wa_summary_text, serta mendeteksi klise generik vs jangkar personalisasi.
 * 3. Hard Safety Brake 100%:
 *    - Totok dengan Red Flag -> RUJUK_MEDIS (tanpa tekanan totok).
 *    - Hipnoterapi dengan Kontraindikasi CHt -> KONTRAINDIKASI_RUJUK & full_cht_script === null (0 induksi/regresi).
 * 4. Grounded Local Fallback menghasilkan output schema-valid lengkap (termasuk 6 segmen full_cht_script + Peta 21 Hari).
 * 5. Kepatuhan klinis & integrasi UI TotokProtocolViewer + HypnoProtocolViewer di halaman EMR.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  runTotokStage1Reasoning,
  runTotokStage2Protocol,
  runHypnoStage1Formulation,
  runHypnoStage2ScriptAndMap,
  TotokStage1Schema,
  TotokStage2Schema,
  HypnoStage1Schema,
  HypnoStage2Schema,
  STAGE_WALL_CLOCK_BUDGET_MS,
} from '../src/lib/ai/v3/staged-engine.ts';
import { evaluateAndSanitizeStage2Output } from '../src/lib/ai/v3/quality-critic.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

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

async function runTests() {
  console.log('\n========================================================================');
  console.log('  RUANG PULIH OS V3 — TEST GATE: FASE C STAGED AI, CHT SCRIPT & CRITIC');
  console.log('========================================================================\n');

  // ---------------------------------------------------------------------------
  // SUITE 1: ENDPOINT RUNTIME CONFIG, BUDGET & SIGNED_LOCKED GUARD
  // ---------------------------------------------------------------------------
  console.log('\x1b[36m[TEST SUITE 1] Konfigurasi Endpoint Vercel-Safe & Proteksi Kunci\x1b[0m');

  const stage1RoutePath = path.join(
    rootDir,
    'src/app/api/admin/clinic/encounters/[encounterId]/ai-stage1/route.ts'
  );
  const stage2RoutePath = path.join(
    rootDir,
    'src/app/api/admin/clinic/encounters/[encounterId]/ai-stage2/route.ts'
  );

  assert(fs.existsSync(stage1RoutePath), 'Endpoint ai-stage1/route.ts tersedia');
  assert(fs.existsSync(stage2RoutePath), 'Endpoint ai-stage2/route.ts tersedia');

  const stage1Src = fs.readFileSync(stage1RoutePath, 'utf-8');
  const stage2Src = fs.readFileSync(stage2RoutePath, 'utf-8');

  assert(
    stage1Src.includes("export const runtime = 'nodejs'") &&
      stage1Src.includes('export const maxDuration = 60') &&
      stage1Src.includes('checkEncounterMutationGuard'),
    'ai-stage1 mengekspor runtime = nodejs, maxDuration = 60, dan guard SIGNED_LOCKED'
  );
  assert(
    stage2Src.includes("export const runtime = 'nodejs'") &&
      stage2Src.includes('export const maxDuration = 60') &&
      stage2Src.includes('checkEncounterMutationGuard') &&
      stage2Src.includes('STAGE1_REQUIRED'),
    'ai-stage2 mengekspor runtime = nodejs, maxDuration = 60, guard SIGNED_LOCKED, & cek STAGE1_REQUIRED'
  );
  assert(
    STAGE_WALL_CLOCK_BUDGET_MS <= 45_000,
    `Hard wall-clock budget <= 45.000 ms (tercatat: ${STAGE_WALL_CLOCK_BUDGET_MS} ms, aman di bawah maxDuration=60s)`
  );

  // ---------------------------------------------------------------------------
  // SUITE 2: ANTI-CLICHE QUALITY CRITIC & COMPLIANCE SANITIZER
  // ---------------------------------------------------------------------------
  console.log('\n\x1b[36m[TEST SUITE 2] Quality Critic: Anti-Dokter, Anti-Klaim, Anti-URL & Klise\x1b[0m');

  const dirtyMockStage2 = {
    practitioner_cockpit: {
      note: 'Segera konsultasi ke dokter dan minum air putih yang cukup serta kelola stres dengan baik.',
    },
    patient_treasure_map: {
      aha_mirror_letter: 'Kami jamin sembuh 100% dan sembuh total hanya dengan olahraga teratur.',
      wa_summary_text: 'Halo Pak Budi, klik https://contoh.com/link untuk panduan sembuh total.',
    },
  };

  const criticRes = evaluateAndSanitizeStage2Output(dirtyMockStage2, {
    domain: 'totok_saraf',
    patientName: 'Pak Budi',
    vasScore: 7,
    locations: ['Pinggang Bawah'],
    medications: ['Pengencer Darah'],
  });

  const sanitizedStr = JSON.stringify(criticRes.sanitized);
  assert(!/\bdokter\b/i.test(sanitizedStr), 'Critic mensanitasi 100% kata "dokter"');
  assert(
    !/sembuh\s*100%|sembuh\s*total/i.test(sanitizedStr),
    'Critic mensanitasi 100% klaim "sembuh 100%" dan "sembuh total"'
  );
  assert(
    !criticRes.sanitized.patient_treasure_map.wa_summary_text.includes('https://'),
    'Critic membersihkan tautan https:// dari wa_summary_text (aman Fonnte Free)'
  );
  assert(
    criticRes.quality_audit.cliches_flagged.length >= 3,
    `Critic mendeteksi kalimat klise generik (${criticRes.quality_audit.cliches_flagged.join(', ')})`
  );
  assert(
    criticRes.quality_audit.compliance_clean === true &&
      criticRes.quality_audit.sanitized_violations.length >= 3,
    'Critic mencatat pelanggaran tersanitasi & memastikan output akhir compliance_clean = true'
  );

  // ---------------------------------------------------------------------------
  // SUITE 3: HARD SAFETY BRAKES (TOTOK RED FLAG & HYPNO CONTRAINDICATION)
  // ---------------------------------------------------------------------------
  console.log('\n\x1b[36m[TEST SUITE 3] Hard Safety Brake: Totok RUJUK_MEDIS & CHt KONTRAINDIKASI_RUJUK\x1b[0m');

  const redFlagTotokCtx = {
    patient: { full_name: 'Bapak Darwis', age: 58, gender: 'L' },
    visitNumber: 1,
    subjective: {
      locations: ['Pinggang Bawah'],
      side: 'Keduanya',
      sensations: ['Tajam Menusuk'],
      vas_score: 9,
      duration: '< 1 minggu',
    },
    objective: {
      systolic_bp: 185,
      diastolic_bp: 112,
    },
    safety: {
      regular_medications: ['Obat Tensi'],
      red_flags: ['Hilang kontrol BAK / BAB'],
      has_red_flag: true,
      all_clear_confirmed: false,
    },
    lifestyle: { dominant_activity: 'Duduk >6 jam' },
  };

  const tsRfStage1 = await runTotokStage1Reasoning(redFlagTotokCtx, { forceFallback: true });
  const tsRfStage2 = await runTotokStage2Protocol(redFlagTotokCtx, tsRfStage1.data, {
    forceFallback: true,
  });

  assert(
    tsRfStage1.data.safety_verdict === 'RUJUK_MEDIS',
    'Totok dengan Red Flag mengembalikan safety_verdict = RUJUK_MEDIS'
  );
  assert(
    tsRfStage2.data.practitioner_cockpit.execution_timeline_0_60_min[0].safe_pressure_scale.includes('0/10'),
    'Totok RUJUK_MEDIS menghentikan penekanan fisik (tekanan 0/10) dan fokus stabilisasi rujukan'
  );

  const contraHypnoCtx = {
    patient: { full_name: 'Saudara Fajar', age: 29, gender: 'L' },
    visitNumber: 1,
    intake: {
      verbatim_complaint: 'Sering mendengar bisikan dan takut keluar rumah',
      categories: ['Cemas/Panik'],
      suds_pre: 9,
      concrete_target: 'Merasa aman kembali',
      somatic_signals: ['Dada Terhimpit'],
    },
    mindProfile: {
      vakog_dominant: 'AUDITORI',
      safe_place_description: 'Kamar tenang',
      value_preference: 'ISLAMI_DOA',
    },
    safety: {
      psychiatric_meds_notes: 'Sedang kontrol psikiatri',
      safe_for_cht_confirmed: false,
      contraindications: ['Riwayat halusinasi / psikosis'],
      contraindicated: true,
    },
  };

  const hpContraStage1 = await runHypnoStage1Formulation(contraHypnoCtx, { forceFallback: true });
  const hpContraStage2 = await runHypnoStage2ScriptAndMap(contraHypnoCtx, hpContraStage1.data, {
    forceFallback: true,
  });

  assert(
    hpContraStage1.data.safety_verdict === 'KONTRAINDIKASI_RUJUK',
    'Hipnoterapi dengan Kontraindikasi CHt mengembalikan safety_verdict = KONTRAINDIKASI_RUJUK'
  );
  assert(
    hpContraStage2.data.practitioner_cockpit.full_cht_script === null &&
      hpContraStage2.data.practitioner_cockpit.stabilization_grounding_only !== null,
    'HARD SAFETY BRAKE: KONTRAINDIKASI_RUJUK menghasilkan full_cht_script === null (0 induksi/regresi) + grounding sadar'
  );

  // ---------------------------------------------------------------------------
  // SUITE 4: GROUNDED FALLBACK LENGKAP & SCHEMA VALIDATION (SAFE MODE)
  // ---------------------------------------------------------------------------
  console.log('\n\x1b[36m[TEST SUITE 4] Grounded Fallback Lengkap (Totok 21H & 6-Segmen Full CHt Script)\x1b[0m');

  const safeTotokCtx = {
    patient: { full_name: 'Ibu Hasma', age: 51, gender: 'P' },
    visitNumber: 2,
    subjective: {
      locations: ['Pinggang Bawah', 'Bokong/Paha'],
      side: 'Kiri',
      sensations: ['Menjalar/Kesetrum', 'Kaku Berat'],
      triggers: ['Duduk Lama', 'Pagi Bangun Tidur'],
      relievers: ['Hangat', 'Istirahat'],
      vas_score: 6,
      duration: '1–6 bulan',
    },
    objective: {
      systolic_bp: 132,
      diastolic_bp: 84,
      blood_sugar_mgdl: 118,
      movement_tests: {
        neck_shoulder: 'Normal',
        forward_bend: 'Nyeri',
        leg_raise_squat: 'Terbatas',
      },
      palpation_findings: ['Spasme Otot Keras', 'Trigger Point Memantul'],
      palpation_note: 'Piriformis kiri keras dan menekan saat ditekan ringan',
    },
    safety: {
      regular_medications: ['Pengencer Darah'],
      medication_details: 'Aspilet 80mg',
      allergies_note: 'Tidak ada',
      all_clear_confirmed: true,
      red_flags: [],
      has_red_flag: false,
    },
    lifestyle: {
      dominant_activity: 'Duduk >6 jam',
      avg_sleep_hours: '5–6 jam',
    },
    previousEncounter: {
      visit_number: 1,
      vas_pre: 8,
      vas_post: 5,
    },
  };

  const tsSafe1 = await runTotokStage1Reasoning(safeTotokCtx, { forceFallback: true });
  const tsSafe2 = await runTotokStage2Protocol(safeTotokCtx, tsSafe1.data, { forceFallback: true });

  assert(
    TotokStage1Schema.safeParse(tsSafe1.data).success &&
      TotokStage2Schema.safeParse(tsSafe2.data).success,
    'Grounded Fallback Totok Stage 1 & Stage 2 lulus validasi Zod schema ketat'
  );
  assert(
    Boolean(tsSafe1.data.delta_progress_analysis) &&
      tsSafe2.data.patient_treasure_map.recovery_phases_21_days.length === 3 &&
      tsSafe2.data.patient_treasure_map.daily_precision_rituals.herbal_nusantara.name
        .toLowerCase()
        .includes('aman pengencer darah'),
    'Fallback Totok memuat delta kunjungan, 3 Pos 21 Hari, & herbal aman khusus Pengencer Darah'
  );
  assert(
    tsSafe2.quality_audit?.compliance_clean === true &&
      (tsSafe2.quality_audit?.score_0_to_100 ?? 0) >= 80 &&
      !tsSafe2.data.patient_treasure_map.wa_summary_text.includes('https://'),
    `Skor personalisasi Totok tinggi (${tsSafe2.quality_audit?.score_0_to_100}/100) & WA bebas https://`
  );

  const safeHypnoCtx = {
    patient: { full_name: 'Ibu Nurul', age: 36, gender: 'P' },
    visitNumber: 1,
    intake: {
      verbatim_complaint: 'Setiap malam ulu hati panas dan pikiran muter takut hal buruk terjadi',
      categories: ['Psikosomatis/Lambung', 'Insomnia/Overthinking'],
      suds_pre: 8,
      concrete_target: 'Tidur nyenyak sebelum jam 11 malam dengan dada tenang',
      four_p_precipitating: 'Sejak beban kerja menumpuk 4 bulan terakhir',
      four_p_perpetuating: 'Mengecek HP malam hari lalu jantung berdebar',
      somatic_signals: ['Ulu Hati Panas/Perih', 'Dada Terhimpit'],
      four_p_protective: 'Dukungan suami dan ketenangan ibadah Subuh',
    },
    mindProfile: {
      vakog_dominant: 'VISUAL',
      safe_place_description: 'Pantai Losari sore sejuk menjelang magrib',
      value_preference: 'ISLAMI_DOA',
      hypnosis_concerns: ['Baru Pertama Kali', 'Takut Tidak Sadar'],
    },
    safety: {
      psychiatric_meds_notes: '',
      safe_for_cht_confirmed: true,
      contraindications: [],
      contraindicated: false,
    },
  };

  const hpSafe1 = await runHypnoStage1Formulation(safeHypnoCtx, { forceFallback: true });
  const hpSafe2 = await runHypnoStage2ScriptAndMap(safeHypnoCtx, hpSafe1.data, {
    forceFallback: true,
  });

  assert(
    HypnoStage1Schema.safeParse(hpSafe1.data).success &&
      HypnoStage2Schema.safeParse(hpSafe2.data).success,
    'Grounded Fallback Hipnoterapi Stage 1 & Stage 2 lulus validasi Zod schema ketat'
  );

  const scriptObj = hpSafe2.data.practitioner_cockpit.full_cht_script;
  assert(
    scriptObj !== null &&
      Object.keys(scriptObj).length === 6 &&
      scriptObj['3_deepening_safe_place'].includes('Pantai Losari') &&
      scriptObj['4_therapeutic_reframing_somatic_release'].includes('[jeda') &&
      scriptObj['5_anchor_and_post_hypnotic_cue'].includes('Allah'),
    'Skrip Penuh CHt memuat tepat 6 segmen, Safe Place asli klien, penanda [jeda], & nuansa ISLAMI_DOA'
  );
  assert(
    hpSafe2.quality_audit?.compliance_clean === true &&
      (hpSafe2.quality_audit?.score_0_to_100 ?? 0) >= 80 &&
      !hpSafe2.data.patient_treasure_map.wa_summary_text.includes('https://'),
    `Skor personalisasi Hipnoterapi tinggi (${hpSafe2.quality_audit?.score_0_to_100}/100) & WA bebas https://`
  );

  // ---------------------------------------------------------------------------
  // SUITE 5: VIEWER UI & KEPATUHAN KLINIS FASE C
  // ---------------------------------------------------------------------------
  console.log('\n\x1b[36m[TEST SUITE 5] Verifikasi UI Viewers, EMR Wiring & Kepatuhan Klinis\x1b[0m');

  const totokViewerPath = path.join(rootDir, 'src/components/admin/clinic/TotokProtocolViewer.tsx');
  const hypnoViewerPath = path.join(rootDir, 'src/components/admin/clinic/HypnoProtocolViewer.tsx');
  const emrPagePath = path.join(rootDir, 'src/app/admin/clinic/[domain]/patients/[id]/page.tsx');

  assert(fs.existsSync(totokViewerPath), 'Komponen TotokProtocolViewer.tsx tersedia');
  assert(fs.existsSync(hypnoViewerPath), 'Komponen HypnoProtocolViewer.tsx tersedia');

  const totokViewerSrc = fs.readFileSync(totokViewerPath, 'utf-8');
  const hypnoViewerSrc = fs.readFileSync(hypnoViewerPath, 'utf-8');
  const emrSrc = fs.readFileSync(emrPagePath, 'utf-8');

  assert(
    totokViewerSrc.includes('Tahap 1/2') &&
      totokViewerSrc.includes('Tahap 2/2') &&
      totokViewerSrc.includes('Regenerasi Tahap 2') &&
      totokViewerSrc.includes('Tes Pembuktian Instan — Menit ke-55') &&
      totokViewerSrc.includes('Salin Teks WA'),
    'TotokProtocolViewer memuat progres 2-tahap, regenerasi Tahap 2, tes menit-55, & tombol salin WA'
  );
  assert(
    hypnoViewerSrc.includes('Mode Baca Skrip Penuh CHt') &&
      hypnoViewerSrc.includes('Perbesar Huruf (A+)') &&
      hypnoViewerSrc.includes('Protokol Darurat 90 Detik') &&
      hypnoViewerSrc.includes('HARD SAFETY BRAKE') &&
      hypnoViewerSrc.includes('Salin Teks WA'),
    'HypnoProtocolViewer memuat Mode Baca Skrip + A+, Protokol 90 Detik, Hard Safety Brake, & tombol WA'
  );
  assert(
    emrSrc.includes('ai-stage1') &&
      emrSrc.includes('ai-stage2') &&
      emrSrc.includes('TotokProtocolViewer') &&
      emrSrc.includes('HypnoProtocolViewer') &&
      !emrSrc.includes('window.alert'),
    'Halaman EMR menghubungkan ai-stage1 -> ai-stage2 berantai ke kedua viewer tanpa window.alert'
  );

  // Check zero forbidden clinical terms in Phase C runtime UI & knowledge files
  const phaseCRuntimeFiles = [
    'src/lib/ai/v3/totok-knowledge.ts',
    'src/lib/ai/v3/hypno-knowledge.ts',
    'src/components/admin/clinic/TotokProtocolViewer.tsx',
    'src/components/admin/clinic/HypnoProtocolViewer.tsx',
    'src/app/api/admin/clinic/encounters/[encounterId]/ai-stage1/route.ts',
    'src/app/api/admin/clinic/encounters/[encounterId]/ai-stage2/route.ts',
  ];
  const combinedPhaseC = phaseCRuntimeFiles
    .map((rel) => fs.readFileSync(path.join(rootDir, rel), 'utf-8'))
    .join('\n');

  assert(!/\bdokter\b/i.test(combinedPhaseC), 'Kepatuhan Klinis: 0 kata "dokter" pada modul Fase C');
  assert(
    !/sembuh\s*100%|sembuh\s*total/i.test(combinedPhaseC),
    'Kepatuhan Klinis: 0 klaim "sembuh 100%" / "sembuh total" pada modul Fase C'
  );

  console.log('\n========================================================================');
  console.log(`  HASIL TEST FASE C: ${passedTests}/${totalTests} PASS (${failedTests} FAIL)`);
  console.log('========================================================================\n');

  if (failedTests > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('[FATAL TEST ERROR]', err);
  process.exit(1);
});
