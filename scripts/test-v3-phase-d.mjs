/**
 * RUANG PULIH OS V3 — TEST GATE FINAL: FASE D (PDF A4 PETA HARTA KARUN & DUAL-CLINIC PUBLIC SYNC)
 *
 * Verifikasi:
 * 1. Halaman cetak A4 (print/page.tsx) & print-isolation.ts memisahkan penuh mode `patient`
 *    vs `practitioner_script`, bebas kebocoran data internal ke lembar pasien, bebas library PDF berat,
 *    serta 0 kata "dokter" dan 0 klaim "sembuh 100%" / "sembuh total".
 * 2. Pemetaan akurat seluruh paket layanan Totok Saraf (150rb/400rb) -> `totok_saraf`
 *    dan Hipnoterapi (300rb/600rb/1,5jt) -> `hipnoterapi`.
 * 3. Tiket WA kedua domain bersih (bebas `/intake/`, PIN 4-digit, `https://` pada jalur Fonnte Free,
 *    bebas kata "dokter", serta memuat tarif, durasi, & alamat Jl. Batua Raya 10B No. 9, Makassar).
 * 4. Integrasi URL `/?layanan=hipnoterapi`, tombol cetak terpisah di viewer, & prop `activeWorkspace` di modal `/admin`.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  buildSafePatientPrintModel,
  buildInternalPractitionerPrintModel,
} from '../src/lib/clinic/print-isolation.ts';
import { resolveClinicDomain } from '../src/lib/clinic/dual-clinic.ts';
import { SERVICE_PACKAGE_CATALOG } from '../src/lib/utils/service-meta.ts';
import { buildBookingTicketMessage } from '../src/lib/wa/reminders.ts';
import {
  runTotokStage1Reasoning,
  runTotokStage2Protocol,
  runHypnoStage1Formulation,
  runHypnoStage2ScriptAndMap,
} from '../src/lib/ai/v3/staged-engine.ts';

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
  console.log('  RUANG PULIH OS V3 — TEST GATE FINAL: FASE D (PDF A4 & PUBLIC SYNC)');
  console.log('========================================================================\n');

  // ---------------------------------------------------------------------------
  // SUITE 1: ISOLASI PRIVASI LEMBAR CETAK PASIEN VS INTERNAL PRAKTISI
  // ---------------------------------------------------------------------------
  console.log('\x1b[36m[TEST SUITE 1] Isolasi Privasi Lembar A4 Pasien vs Internal Praktisi\x1b[0m');

  const tsCtx = {
    patient: { full_name: 'Bapak Syahrul', mrn: 'RM-TS-2026-0008', age: 49, gender: 'L' },
    visitNumber: 2,
    subjective: {
      locations: ['Pinggang Bawah'],
      side: 'Kiri',
      sensations: ['Menjalar/Kesetrum'],
      vas_score: 5,
      duration: '1–6 bulan',
    },
    objective: {
      palpation_note: 'CATATAN_PALPASI_INTERNAL_RAHASIA_PIRIFORMIS_L4',
    },
    safety: { regular_medications: ['Obat Tensi'], red_flags: [], has_red_flag: false },
    lifestyle: { dominant_activity: 'Duduk >6 jam' },
  };
  const ts1 = await runTotokStage1Reasoning(tsCtx, { forceFallback: true });
  const ts2 = await runTotokStage2Protocol(tsCtx, ts1.data, { forceFallback: true });

  const tsPatientDoc = buildSafePatientPrintModel({
    domain: 'totok_saraf',
    patient: tsCtx.patient,
    encounter: {
      visit_number: 2,
      encounter_date: '2026-12-08T02:00:00Z',
      subjective_json: tsCtx.subjective,
      objective_json: tsCtx.objective,
      safety_screening_json: tsCtx.safety,
      post_session_vas: 2,
      ai_reasoning_json: ts1.data,
      ai_protocol_json: ts2.data,
    },
    firstBaselineScore: 8,
  });

  const tsPatientJson = JSON.stringify(tsPatientDoc);
  assert(
    tsPatientDoc.mode === 'patient' &&
      tsPatientDoc.totokTreasureMap !== null &&
      tsPatientDoc.scoreTrendText?.includes('Sesi 1 (8/10) → Sesi 2 (2/10)'),
    'Model cetak pasien Totok Saraf memuat Peta Harta Karun & perbandingan progres VAS Sesi 1 -> Sesi 2'
  );
  assert(
    !tsPatientJson.includes('practitioner_cockpit') &&
      !tsPatientJson.includes('points_who_travell') &&
      !tsPatientJson.includes('primary_hypothesis') &&
      !tsPatientJson.includes('CATATAN_PALPASI_INTERNAL_RAHASIA'),
    'Lembar Pasien Totok Saraf 100% bersih dari kokpit internal, titik WHO, hipotesis, & catatan palpasi sensitif'
  );

  const hpCtx = {
    patient: { full_name: 'Ibu Mawar', mrn: 'RM-HP-2026-0005', age: 35, gender: 'P' },
    visitNumber: 1,
    intake: {
      verbatim_complaint: 'Dada terasa terhimpit setiap malam',
      suds_pre: 8,
      concrete_target: 'Tidur nyenyak tenang',
      somatic_signals: ['Dada Terhimpit'],
      four_p_precipitating: 'FORMULASI_4P_INTERNAL_RAHASIA',
    },
    mindProfile: {
      vakog_dominant: 'KINESTETIK',
      safe_place_description: 'Taman teduh rumah nenek',
      value_preference: 'ISLAMI_DOA',
    },
    safety: { contraindications: [], contraindicated: false },
  };
  const hp1 = await runHypnoStage1Formulation(hpCtx, { forceFallback: true });
  const hp2 = await runHypnoStage2ScriptAndMap(hpCtx, hp1.data, { forceFallback: true });

  const hpPatientDoc = buildSafePatientPrintModel({
    domain: 'hipnoterapi',
    patient: hpCtx.patient,
    encounter: {
      visit_number: 1,
      encounter_date: '2026-12-08T04:30:00Z',
      client_intake_json: hpCtx.intake,
      mind_profile_json: hpCtx.mindProfile,
      safety_screening_json: hpCtx.safety,
      suds_post: 3,
      ai_formulation_json: hp1.data,
      ai_script_protocol_json: hp2.data,
    },
  });

  const hpPatientJson = JSON.stringify(hpPatientDoc);
  assert(
    hpPatientDoc.mode === 'patient' &&
      hpPatientDoc.hypnoTreasureMap !== null &&
      hpPatientDoc.scoreTrendText?.includes('8/10 → 3/10'),
    'Model cetak pasien Hipnoterapi memuat Peta Harta Karun & perubahan SUDS 8/10 -> 3/10'
  );
  assert(
    !hpPatientJson.includes('formulation_4p') &&
      !hpPatientJson.includes('full_cht_script') &&
      !hpPatientJson.includes('pretalk_reframing_points') &&
      !hpPatientJson.includes('FORMULASI_4P_INTERNAL_RAHASIA'),
    'Lembar Pasien Hipnoterapi 100% bersih dari Formulasi 4P internal & Skrip CHt praktisi'
  );

  const hpInternalDoc = buildInternalPractitionerPrintModel({
    patient: hpCtx.patient,
    encounter: {
      visit_number: 1,
      encounter_date: '2026-12-08T04:30:00Z',
      client_intake_json: hpCtx.intake,
      mind_profile_json: hpCtx.mindProfile,
      ai_formulation_json: hp1.data,
      ai_script_protocol_json: hp2.data,
    },
  });
  assert(
    hpInternalDoc.mode === 'practitioner_script' &&
      hpInternalDoc.stage1 !== null &&
      hpInternalDoc.cockpit?.full_cht_script !== null &&
      Object.keys(hpInternalDoc.cockpit.full_cht_script).length === 6,
    'Model cetak Internal Praktisi CHt memuat Formulasi 4P & 6 segmen skrip penuh siap baca'
  );

  // ---------------------------------------------------------------------------
  // SUITE 2: HALAMAN CETAK A4 & ZERO HEAVY PDF LIBS
  // ---------------------------------------------------------------------------
  console.log('\n\x1b[36m[TEST SUITE 2] Verifikasi Route Cetak A4 & Kepatuhan Klinis\x1b[0m');

  const printPagePath = path.join(
    rootDir,
    'src/app/admin/clinic/[domain]/patients/[id]/print/page.tsx'
  );
  assert(fs.existsSync(printPagePath), 'Halaman cetak A4 print/page.tsx tersedia');

  const printSrc = fs.readFileSync(printPagePath, 'utf-8');
  const pkgJson = fs.readFileSync(path.join(rootDir, 'package.json'), 'utf-8');

  assert(
    printSrc.includes('size: A4') &&
      printSrc.includes('margin: 14mm') &&
      printSrc.includes('break-inside: avoid') &&
      printSrc.includes('print:hidden') &&
      printSrc.includes('window.print()'),
    'Halaman cetak menggunakan @page A4 14mm, break-inside: avoid, toolbar print:hidden & window.print()'
  );
  assert(
    printSrc.includes('DOKUMEN INTERNAL PRAKTISI — JANGAN DIBERIKAN KE PASIEN') &&
      printSrc.includes('Dokumen Pasien — Aman Dibagikan') &&
      printSrc.includes('Ahmad Jawahir Zain, CHt') &&
      printSrc.includes('Jl. Batua Raya 10B No. 9, Makassar') &&
      printSrc.includes('CLINIC_WA_DISPLAY') &&
      !printSrc.includes('0811-4433-27'),
    'Kop resmi Ruang Pulih Makassar, identitas praktisi, nomor publik resmi CLINIC_WA_DISPLAY, & pemisahan label Dokumen Pasien vs Internal lengkap'
  );
  assert(
    !pkgJson.includes('puppeteer') && !pkgJson.includes('jspdf') && !pkgJson.includes('pdfkit'),
    'ZERO HEAVY PDF DEPENDENCIES: package.json bersih dari puppeteer/jspdf/pdfkit'
  );
  assert(
    !/\bdokter\b/i.test(printSrc) && !/sembuh\s*100%|sembuh\s*total/i.test(printSrc),
    'Halaman cetak A4 bebas 100% dari kata "dokter" dan klaim "sembuh 100%" / "sembuh total"'
  );

  // ---------------------------------------------------------------------------
  // SUITE 3: PEMETAAN PAKET DUAL-KLINIK & KEBERSIHAN TIKET WA
  // ---------------------------------------------------------------------------
  console.log('\n\x1b[36m[TEST SUITE 3] Pemetaan Paket Layanan & Kebersihan Tiket WA Dual-Klinik\x1b[0m');

  assert(
    SERVICE_PACKAGE_CATALOG.SINGLE_150K.priceIdr === 150000 &&
      resolveClinicDomain('SINGLE_150K') === 'totok_saraf' &&
      SERVICE_PACKAGE_CATALOG.PACKAGE_3X_400K.priceIdr === 400000 &&
      resolveClinicDomain('PACKAGE_3X_400K') === 'totok_saraf',
    'Paket Totok Saraf (150rb & 400rb) terpetakan akurat ke totok_saraf'
  );
  assert(
    SERVICE_PACKAGE_CATALOG.HIPNOTERAPI_KONSULTASI.priceIdr === 300000 &&
      resolveClinicDomain('HIPNOTERAPI_KONSULTASI') === 'hipnoterapi' &&
      SERVICE_PACKAGE_CATALOG.HIPNOTERAPI_LENGKAP.priceIdr === 600000 &&
      resolveClinicDomain('HIPNOTERAPI_LENGKAP') === 'hipnoterapi' &&
      SERVICE_PACKAGE_CATALOG.HIPNOTERAPI_PAKET_3.priceIdr === 1500000 &&
      resolveClinicDomain('HIPNOTERAPI_PAKET_3') === 'hipnoterapi',
    'Paket Hipnoterapi (300rb, 600rb, 1,5jt) terpetakan akurat ke hipnoterapi'
  );

  const ticketTotok = buildBookingTicketMessage({
    fullName: 'Bapak Syahrul',
    slotStart: '2026-12-10T10:00:00+08:00',
    magicToken: 'rp-tok-1',
    pinLast4: '4321',
    serviceKey: 'SINGLE_150K',
    sessionFormat: 'OFFLINE',
  });
  assert(
    ticketTotok.gatewayMessage.includes('150.000') &&
      ticketTotok.gatewayMessage.includes('60 menit') &&
      ticketTotok.gatewayMessage.includes('Jl. Batua Raya 10B No. 9, Makassar') &&
      !ticketTotok.gatewayMessage.includes('https://') &&
      !ticketTotok.gatewayMessage.includes('/intake/') &&
      !ticketTotok.gatewayMessage.includes('4321') &&
      !/\bdokter\b/i.test(ticketTotok.gatewayMessage),
    'Tiket WA Totok Saraf bersih (0 https://, 0 /intake/, 0 PIN, 0 dokter, tarif & durasi 60 menit akurat)'
  );

  const ticketHipno = buildBookingTicketMessage({
    fullName: 'Ibu Mawar',
    slotStart: '2026-12-10T12:30:00+08:00',
    magicToken: 'rp-hip-1',
    pinLast4: '8765',
    serviceKey: 'HIPNOTERAPI_LENGKAP',
    sessionFormat: 'OFFLINE',
  });
  assert(
    ticketHipno.gatewayMessage.includes('600.000') &&
      ticketHipno.gatewayMessage.includes('120 menit') &&
      ticketHipno.gatewayMessage.includes('Jl. Batua Raya 10B No. 9, Makassar') &&
      !ticketHipno.gatewayMessage.includes('https://') &&
      !ticketHipno.gatewayMessage.includes('/intake/') &&
      !ticketHipno.gatewayMessage.includes('8765') &&
      !/\bdokter\b/i.test(ticketHipno.gatewayMessage),
    'Tiket WA Hipnoterapi Lengkap bersih (0 https://, 0 /intake/, 0 PIN, 0 dokter, tarif 600rb & durasi 120 menit)'
  );

  // ---------------------------------------------------------------------------
  // SUITE 4: INTEGRASI PUBLIC URL PARAM, TOMBOL CETAK VIEWER & MODAL WORKSPACE
  // ---------------------------------------------------------------------------
  console.log('\n\x1b[36m[TEST SUITE 4] Integrasi ?layanan=hipnoterapi, Tombol Cetak & Workspace Modal\x1b[0m');

  const homeSrc = fs.readFileSync(path.join(rootDir, 'src/app/page.tsx'), 'utf-8');
  const totokViewerSrc = fs.readFileSync(
    path.join(rootDir, 'src/components/admin/clinic/TotokProtocolViewer.tsx'),
    'utf-8'
  );
  const hypnoViewerSrc = fs.readFileSync(
    path.join(rootDir, 'src/components/admin/clinic/HypnoProtocolViewer.tsx'),
    'utf-8'
  );
  const manualModalSrc = fs.readFileSync(
    path.join(rootDir, 'src/components/admin/ManualBookingModal.tsx'),
    'utf-8'
  );
  const adminPageSrc = fs.readFileSync(path.join(rootDir, 'src/app/admin/page.tsx'), 'utf-8');

  assert(
    homeSrc.includes("params.get('layanan')") && homeSrc.includes("layanan === 'hipnoterapi'"),
    'Halaman publik mendukung parameter URL /?layanan=hipnoterapi & /?layanan=totok'
  );
  assert(
    totokViewerSrc.includes('Cetak / Simpan PDF Peta Pasien (A4)') &&
      hypnoViewerSrc.includes('Cetak / Simpan PDF Peta Pasien (A4)') &&
      hypnoViewerSrc.includes('Cetak Skrip Sesi (Internal)'),
    'Viewer Totok & Hipnoterapi memuat tombol cetak A4 Peta Pasien + tombol terpisah Skrip Internal CHt'
  );
  assert(
    manualModalSrc.includes('activeWorkspace') &&
      adminPageSrc.includes('activeWorkspace={activeDirectoryDomain}'),
    'Modal tambah jadwal & follow-up di /admin menerima prop activeWorkspace sesuai klinik aktif'
  );

  console.log('\n========================================================================');
  console.log(`  HASIL TEST FASE D FINAL: ${passedTests}/${totalTests} PASS (${failedTests} FAIL)`);
  console.log('========================================================================\n');

  if (failedTests > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('[FATAL TEST ERROR]', err);
  process.exit(1);
});
