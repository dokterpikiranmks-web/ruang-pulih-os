/**
 * RUANG PULIH OS V3 — TEST GATE: FASE B (4-STEP CLINIC STEPPERS, LOCKED SOAP & SVG PROGRESS CHART)
 *
 * Verifikasi:
 * 1. Struktur 4 langkah TotokAssessmentStepper (Emerald, VAS, 3 tes gerak, 5 obat, 5 red flags) &
 *    HypnoAssessmentStepper (Indigo, verbatim, SUDS, 4P, VAKOG, Safe Place, 3 kontraindikasi CHt).
 * 2. Proteksi kunci rekam medis SIGNED_LOCKED (HTTP 409 menolak overwrite; unlock wajib alasan >= 5 karakter).
 * 3. Auto-sync profil master (Totok: obat/alergi/riwayat/postur; Hypno: VAKOG/Safe Place/nilai/obat psikiatri).
 * 4. Perhitungan data grafik progres SVG (delta VAS, delta SUDS, persentase penurunan, tensi, GDS, anchor).
 * 5. Pure SVG tanpa library chart berat, routing EMR domain di /admin & Directory, serta 0 "dokter" / "sembuh 100%".
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  checkEncounterMutationGuard,
  buildTotokMasterProfileSyncPatch,
  buildHypnoMasterProfileSyncPatch,
  computeLongitudinalProgress,
  TOTOK_RED_FLAG_OPTIONS,
  HYPNO_CONTRAINDICATION_OPTIONS,
} from '../src/lib/clinic/encounters.ts';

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

console.log('\n====================================================================');
console.log('  RUANG PULIH OS V3 — TEST GATE: FASE B STEPPER, LOCKED SOAP & SVG');
console.log('====================================================================\n');

// -----------------------------------------------------------------------------
// SUITE 1: PROTEKSI KUNCI REKAM MEDIS (SIGNED_LOCKED -> HTTP 409)
// -----------------------------------------------------------------------------
console.log('\x1b[36m[TEST SUITE 1] Proteksi Kunci Encounter (DRAFT -> SIGNED_LOCKED)\x1b[0m');

const draftGuard = checkEncounterMutationGuard({ currentStatus: 'DRAFT', action: 'update' });
assert(draftGuard.allowed === true, 'Encounter berstatus DRAFT diizinkan untuk diperbarui');

const lockedOverwrite = checkEncounterMutationGuard({
  currentStatus: 'SIGNED_LOCKED',
  action: 'update',
});
assert(
  lockedOverwrite.allowed === false && lockedOverwrite.statusCode === 409,
  'Encounter SIGNED_LOCKED menolak overwrite klinis dengan HTTP 409'
);

const unlockNoReason = checkEncounterMutationGuard({
  currentStatus: 'SIGNED_LOCKED',
  action: 'unlock',
  unlockReason: 'tes',
});
assert(
  unlockNoReason.allowed === false && unlockNoReason.statusCode === 400,
  'Aksi unlock dengan alasan < 5 karakter ditolak (HTTP 400)'
);

const unlockWithReason = checkEncounterMutationGuard({
  currentStatus: 'SIGNED_LOCKED',
  action: 'unlock',
  unlockReason: 'Koreksi angka tensi sistolik yang keliru ketik',
});
assert(
  unlockWithReason.allowed === true,
  'Aksi unlock dengan alasan revisi valid (>= 5 karakter) diizinkan'
);

// -----------------------------------------------------------------------------
// SUITE 2: AUTO-SYNC PROFIL MASTER LINTAS KUNJUNGAN (PREFILL SESI 2/3)
// -----------------------------------------------------------------------------
console.log('\n\x1b[36m[TEST SUITE 2] Auto-Sync Profil Master Totok Saraf & Hipnoterapi\x1b[0m');

const tsPatch = buildTotokMasterProfileSyncPatch({
  safety: {
    regular_medications: ['Obat Tensi', 'Pengencer Darah'],
    medication_details: 'Amlodipine 5mg',
    allergies_note: 'Minyak kayu putih, Udang',
    medical_history_note: 'Operasi lutut kanan 2021',
  },
  lifestyle: {
    dominant_activity: 'Duduk >6 jam',
  },
});

assert(
  tsPatch.occupation_posture === 'Duduk >6 jam' &&
    Array.isArray(tsPatch.active_medications_json) &&
    tsPatch.active_medications_json.includes('Obat Tensi') &&
    Array.isArray(tsPatch.allergies_json) &&
    tsPatch.allergies_json.length === 2 &&
    tsPatch.medical_history_json?.summary === 'Operasi lutut kanan 2021',
  'Auto-sync Totok Saraf mengekstrak postur, obat rutin, alergi, dan riwayat medis ke ts_patients'
);
assert(
  !('vakog_dominant' in tsPatch) && !('safe_place_description' in tsPatch),
  'Auto-sync Totok Saraf bersih dari field Hipnoterapi'
);

const hpPatch = buildHypnoMasterProfileSyncPatch({
  mindProfile: {
    vakog_dominant: 'VISUAL',
    safe_place_description: 'Pantai sore yang sejuk di Bulukumba',
    value_preference: 'ISLAMI_DOA',
  },
  safety: {
    psychiatric_meds_notes: 'Tidak ada',
  },
});

assert(
  hpPatch.vakog_dominant === 'VISUAL' &&
    hpPatch.safe_place_description === 'Pantai sore yang sejuk di Bulukumba' &&
    hpPatch.value_preference === 'ISLAMI_DOA' &&
    hpPatch.psychiatric_meds_notes === 'Tidak ada',
  'Auto-sync Hipnoterapi mengekstrak VAKOG, Safe Place, Nilai, dan obat psikiatri ke hp_patients'
);
assert(
  !('allergies_json' in hpPatch) && !('occupation_posture' in hpPatch),
  'Auto-sync Hipnoterapi bersih dari field Totok Saraf'
);

// -----------------------------------------------------------------------------
// SUITE 3: PERHITUNGAN GRAFIK PROGRES LONGITUDINAL (DELTA VAS & DELTA SUDS)
// -----------------------------------------------------------------------------
console.log('\n\x1b[36m[TEST SUITE 3] Perhitungan Grafik Tren Progres SVG (VAS & SUDS)\x1b[0m');

const tsProgress = computeLongitudinalProgress('totok_saraf', [
  {
    id: 'ts-e2',
    visit_number: 2,
    encounter_date: '2026-12-08T02:00:00Z',
    status: 'SIGNED_LOCKED',
    subjective_json: { vas_score: 5 },
    objective_json: { systolic_bp: 125, diastolic_bp: 80, blood_sugar_mgdl: 112 },
    post_session_vas: 2,
  },
  {
    id: 'ts-e1',
    visit_number: 1,
    encounter_date: '2026-12-03T02:00:00Z',
    status: 'SIGNED_LOCKED',
    subjective_json: { vas_score: 8 },
    objective_json: { systolic_bp: 145, diastolic_bp: 92, blood_sugar_mgdl: 138 },
    post_session_vas: 4,
  },
]);

assert(
  tsProgress.metricName === 'VAS' &&
    tsProgress.points.length === 2 &&
    tsProgress.points[0].visitNumber === 1 &&
    tsProgress.points[1].visitNumber === 2,
  'Data grafik Totok Saraf diurutkan kronologis Sesi 1 -> Sesi 2'
);
assert(
  tsProgress.firstBaselineScore === 8 &&
    tsProgress.latestScore === 2 &&
    tsProgress.totalDropPoints === 6 &&
    tsProgress.percentImprovement === 75 &&
    tsProgress.points[0].delta === -4 &&
    tsProgress.points[1].delta === -3,
  `Delta VAS & persentase penurunan akurat (8 -> 2, turun 6 poin / 75%)`
);
assert(
  tsProgress.latestBp === '125/80 mmHg' && tsProgress.latestBloodSugar === 112,
  `Ringkasan Tensi & Gula Darah terakhir akurat (${tsProgress.latestBp}, GDS ${tsProgress.latestBloodSugar})`
);

const hpProgress = computeLongitudinalProgress('hipnoterapi', [
  {
    id: 'hp-e1',
    visit_number: 1,
    encounter_date: '2026-12-01T04:30:00Z',
    status: 'SIGNED_LOCKED',
    client_intake_json: { suds_pre: 9 },
    suds_post: 4,
    anchor_cue_established: 'Napas 4-7-8 + sentuh dada',
  },
  {
    id: 'hp-e2',
    visit_number: 2,
    encounter_date: '2026-12-07T04:30:00Z',
    status: 'SIGNED_LOCKED',
    client_intake_json: { suds_pre: 5 },
    suds_post: 1,
    anchor_cue_established: 'Ibu jari & telunjuk + kata Tenang',
  },
]);

assert(
  hpProgress.metricName === 'SUDS' &&
    hpProgress.firstBaselineScore === 9 &&
    hpProgress.latestScore === 1 &&
    hpProgress.totalDropPoints === 8 &&
    hpProgress.percentImprovement === 89 &&
    hpProgress.latestAnchorCue === 'Ibu jari & telunjuk + kata Tenang',
  `Delta SUDS, persentase penurunan (89%), dan Anchor terakhir akurat`
);

// -----------------------------------------------------------------------------
// SUITE 4: STRUKTUR 4-LANGKAH STEPPER, PURE SVG & KEPATUHAN KLINIS
// -----------------------------------------------------------------------------
console.log('\n\x1b[36m[TEST SUITE 4] Verifikasi Komponen Stepper, Pure SVG, Rute & Kepatuhan\x1b[0m');

assert(TOTOK_RED_FLAG_OPTIONS.length === 5, 'Totok Saraf memiliki tepat 5 ceklis Red Flag medis');
assert(
  HYPNO_CONTRAINDICATION_OPTIONS.length === 3,
  'Hipnoterapi memiliki tepat 3 ceklis kontraindikasi CHt'
);

const totokStepperPath = path.join(
  rootDir,
  'src/components/admin/clinic/TotokAssessmentStepper.tsx'
);
const hypnoStepperPath = path.join(
  rootDir,
  'src/components/admin/clinic/HypnoAssessmentStepper.tsx'
);
const chartPath = path.join(
  rootDir,
  'src/components/admin/clinic/LongitudinalProgressChart.tsx'
);
const emrPagePath = path.join(
  rootDir,
  'src/app/admin/clinic/[domain]/patients/[id]/page.tsx'
);

for (const [label, filePath] of [
  ['TotokAssessmentStepper.tsx', totokStepperPath],
  ['HypnoAssessmentStepper.tsx', hypnoStepperPath],
  ['LongitudinalProgressChart.tsx', chartPath],
  ['EMR [domain]/patients/[id]/page.tsx', emrPagePath],
]) {
  assert(fs.existsSync(filePath), `File Fase B tersedia: ${label}`);
}

const totokSrc = fs.readFileSync(totokStepperPath, 'utf-8');
const hypnoSrc = fs.readFileSync(hypnoStepperPath, 'utf-8');
const chartSrc = fs.readFileSync(chartPath, 'utf-8');
const emrSrc = fs.readFileSync(emrPagePath, 'utf-8');

assert(
  totokSrc.includes('Langkah {step} dari 4') &&
    totokSrc.includes('Semua Aman (Tidak Ada Tanda Bahaya)') &&
    totokSrc.includes('Rekomendasi Rujuk Medis Terlebih Dahulu') &&
    totokSrc.includes('Menoleh / Angkat Bahu') &&
    totokSrc.includes('Membungkuk ke Depan') &&
    totokSrc.includes('Angkat Kaki / Jongkok Ringan') &&
    totokSrc.includes('emerald'),
  'TotokAssessmentStepper memuat 4 langkah, tema Emerald, 3 tes gerak, & tombol 1-klik Semua Aman'
);

assert(
  hypnoSrc.includes('Langkah {step} dari 4') &&
    hypnoSrc.includes('Verbatim') &&
    hypnoSrc.includes('SUDS 0–10') &&
    hypnoSrc.includes('Safe Place') &&
    hypnoSrc.includes('Aman untuk Sesi Hipnoterapi') &&
    hypnoSrc.includes('contraindicated') &&
    hypnoSrc.includes('indigo'),
  'HypnoAssessmentStepper memuat 4 langkah CHt, tema Indigo, SUDS, VAKOG, Safe Place & flag contraindicated'
);

assert(
  chartSrc.includes('<svg') &&
    !chartSrc.includes('recharts') &&
    !chartSrc.includes('chart.js'),
  'LongitudinalProgressChart menggunakan SVG murni (0 dependensi Chart.js / Recharts)'
);

assert(
  (emrSrc.includes('Selesaikan Sesi, Terbitkan Portal & Kunci Catatan') ||
    emrSrc.includes('Tandai Selesai & Kunci Catatan Sesi')) &&
    emrSrc.includes('Ringkasan Sesi Sebelumnya') &&
    emrSrc.includes('LongitudinalProgressChart') &&
    emrSrc.includes('TotokAssessmentStepper') &&
    emrSrc.includes('HypnoAssessmentStepper'),
  'Halaman EMR longitudinal memuat Ringkasan Sesi Sebelumnya, Grafik SVG, Stepper, & Penutupan Terkunci'
);

const allPhaseBFiles = [
  'src/lib/clinic/encounters.ts',
  'src/app/api/admin/clinic/patients/[id]/route.ts',
  'src/app/api/admin/clinic/encounters/route.ts',
  'src/app/api/admin/clinic/encounters/[encounterId]/route.ts',
  'src/app/api/admin/clinic/encounters/[encounterId]/sign/route.ts',
  'src/components/admin/clinic/TotokAssessmentStepper.tsx',
  'src/components/admin/clinic/HypnoAssessmentStepper.tsx',
  'src/components/admin/clinic/LongitudinalProgressChart.tsx',
  'src/app/admin/clinic/[domain]/patients/[id]/page.tsx',
];

const combinedPhaseB = allPhaseBFiles
  .map((rel) => fs.readFileSync(path.join(rootDir, rel), 'utf-8'))
  .join('\n');

assert(!/\bdokter\b/i.test(combinedPhaseB), 'Kepatuhan Klinis: 0 kata "dokter" pada seluruh file Fase B');
assert(
  !/sembuh\s*100%|sembuh\s*total/i.test(combinedPhaseB),
  'Kepatuhan Klinis: 0 klaim "sembuh 100%" / "sembuh total" pada seluruh file Fase B'
);

const adminSrc = fs.readFileSync(path.join(rootDir, 'src/app/admin/page.tsx'), 'utf-8');
const dirSrc = fs.readFileSync(
  path.join(rootDir, 'src/components/admin/ClinicPatientDirectory.tsx'),
  'utf-8'
);
assert(
  adminSrc.includes('/admin/clinic/${apptDomain}/patients/') &&
    dirSrc.includes('/admin/clinic/${domain}/patients/'),
  'Tautan /admin & ClinicPatientDirectory mengarah ke rute EMR domain terisolasi (/admin/clinic/[domain]/patients/[id])'
);

console.log('\n====================================================================');
console.log(`  HASIL TEST FASE B: ${passedTests}/${totalTests} PASS (${failedTests} FAIL)`);
console.log('====================================================================\n');

if (failedTests > 0) {
  process.exit(1);
}
