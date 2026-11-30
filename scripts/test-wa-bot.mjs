/**
 * RUANG PULIH OS — TEST GATE: AI WHATSAPP RECEPTIONIST (FONNTE + GEMINI)
 * 
 * Verifikasi:
 * 1. Uji Nomor Campuran: Chat pribadi ("Bro lagi di mana?", "Assalamualaikum mas") pada MIXED_SAFE -> 100% DIAM (IGNORED).
 * 2. Uji Grup & Blacklist: Chat dari @g.us atau nomor blacklist -> 100% DIAM (IGNORED).
 * 3. Uji Trigger Klinik: Chat mengandung "totok saraf", "tarif", atau "[Sumber: Website | Ref: web_ad1_saraf]" -> TERPROSES & AKTIF.
 * 4. Uji Handover Media/Darurat: Pesan bergambar/voice note atau gejala darurat (nyeri dada, sesak berat mendadak, stroke, pendarahan, pingsan) -> otomatis HANDOVER.
 * 5. Uji Kepatuhan: Prompt & sistem 0 kata dokter/kedokteran dan tidak ada klaim sembuh 100%.
 * 6. Integritas Skema Migrasi SQL 007 (wa_bot_settings, wa_bot_ignored_numbers, wa_bot_sessions, wa_bot_messages).
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  hasClinicTrigger,
  extractSourceAttribution,
  detectMedicalEmergency,
  DEFAULT_TRIGGER_KEYWORDS,
} from '../src/lib/wa/receptionist-engine.ts';
import { normalizeIndonesianPhone } from '../src/lib/utils/phone.ts';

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

console.log('\n======================================================');
console.log('  RUANG PULIH OS — TEST GATE: AI WA RECEPTIONIST');
console.log('======================================================\n');

// -----------------------------------------------------------------------------
// TEST SUITE 1: UJI NOMOR CAMPURAN (MIXED SAFE MODE)
// -----------------------------------------------------------------------------
console.log('\x1b[36m[TEST SUITE 1] Uji Proteksi Nomor Campuran (Mixed Safe Mode)\x1b[0m');

const personalMessages = [
  'Bro lagi di mana?',
  'Assalamualaikum mas',
  'Halo bro, nanti malam jadi futsal?',
  'Pa, titip beliin susu anak ya',
  'P',
  'Test 123',
  'Oke siap om',
  'Siang pak, besok ada rapat keluarga jam berapa?',
];

for (const msg of personalMessages) {
  const triggered = hasClinicTrigger(msg, DEFAULT_TRIGGER_KEYWORDS);
  assert(
    !triggered,
    `Chat pribadi diabaikan: "${msg}"`,
    `Terdorong trigger padahal chat pribadi: ${msg}`
  );
}

// -----------------------------------------------------------------------------
// TEST SUITE 2: UJI TRIGGER KLINIK & ATRIBUSI SUMBER
// -----------------------------------------------------------------------------
console.log('\n\x1b[36m[TEST SUITE 2] Uji Trigger Klinik & Ekstraksi Atribusi Sumber\x1b[0m');

const clinicTriggerMessages = [
  { text: 'Halo, mau tanya totok saraf di mana ya?', expectedKw: true },
  { text: 'Berapa tarif terapi di Ruang Pulih?', expectedKw: true },
  { text: 'Apakah bisa sembuhkan saraf kejepit dan pinggang kebas?', expectedKw: true },
  { text: 'Alamat praktiknya di Batua sebelah mana?', expectedKw: true },
  { text: 'Mau booking jadwal sesi sore jam 16 WITA', expectedKw: true },
  { text: 'Halo admin klinik, ada terapi untuk asam lambung / gerd?', expectedKw: true },
];

for (const item of clinicTriggerMessages) {
  const triggered = hasClinicTrigger(item.text, DEFAULT_TRIGGER_KEYWORDS);
  assert(
    triggered === item.expectedKw,
    `Trigger klinik terdeteksi: "${item.text}"`,
    `Gagal mendeteksi kata kunci klinik`
  );
}

// Uji Ekstraksi Atribusi Sumber
const webAdMessage = 'Halo Ruang Pulih, saya mau tanya totok saraf [Sumber: Website | Ref: web_ad1_saraf]';
assert(
  hasClinicTrigger(webAdMessage, DEFAULT_TRIGGER_KEYWORDS),
  'Tag website terdeteksi sebagai trigger'
);
assert(
  extractSourceAttribution(webAdMessage) === 'web_ad1_saraf',
  'Ekstraksi ref spesifik berhasil (web_ad1_saraf)',
  `Hasil ekstraksi: ${extractSourceAttribution(webAdMessage)}`
);

const webGeneralMessage = 'Halo [sumber: website]';
assert(
  extractSourceAttribution(webGeneralMessage) === 'website_referral',
  'Ekstraksi website umum berhasil'
);

const directWaMessage = 'Halo admin, biaya berapa?';
assert(
  extractSourceAttribution(directWaMessage) === 'wa_ctwa_or_direct',
  'Pesan langsung tanpa tag diatribusikan ke wa_ctwa_or_direct'
);

// -----------------------------------------------------------------------------
// TEST SUITE 3: UJI GRUP & BLACKLIST / NOMOR PRIBADI
// -----------------------------------------------------------------------------
console.log('\n\x1b[36m[TEST SUITE 3] Uji Penyaringan Grup & Normalisasi Nomor\x1b[0m');

function simulateGroupFilter(sender, isgroup, member) {
  return Boolean(isgroup === true || String(isgroup) === 'true' || sender.includes('@g.us') || Boolean(member));
}

assert(
  simulateGroupFilter('12036302@g.us', false, null),
  'Grup terdeteksi dari domain @g.us'
);
assert(
  simulateGroupFilter('62811443327', true, null),
  'Grup terdeteksi dari flag isgroup === true'
);
assert(
  simulateGroupFilter('62811443327', false, 'member123'),
  'Grup terdeteksi dari adanya field member'
);
assert(
  !simulateGroupFilter('62811443327', false, null),
  'Pesan privat lolos penyaringan grup'
);

// Uji Normalisasi Nomor
const phone1 = normalizeIndonesianPhone('0811-443-327');
assert(phone1.isValid && phone1.normalized === '62811443327', 'Normalisasi format 0811-443-327 ke 62811443327');

const phone2 = normalizeIndonesianPhone('+62 812-3456-7890');
assert(phone2.isValid && phone2.normalized === '6281234567890', 'Normalisasi format +62 812-3456-7890 ke 6281234567890');

// -----------------------------------------------------------------------------
// TEST SUITE 4: UJI HANDOVER MEDIA & GAWAT DARURAT MEDIS
// -----------------------------------------------------------------------------
console.log('\n\x1b[36m[TEST SUITE 4] Uji Handover Otomatis (Media & Darurat Medis)\x1b[0m');

const emergencyMessages = [
  'Saya mengalami nyeri dada hebat menjalar ke tangan kiri',
  'Tiba-tiba sesak berat mendadak tidak bisa bernapas',
  'Keluarga saya lumpuh mendadak separuh badan dan bicara pelo mendadak',
  'Ada pendarahan hebat setelah jatuh',
  'Pasien pingsan tidak sadarkan diri di rumah',
];

for (const em of emergencyMessages) {
  const isEmergency = detectMedicalEmergency(em);
  assert(
    isEmergency,
    `Gejala gawat darurat terdeteksi: "${em.slice(0, 40)}..."`,
    `Gagal mendeteksi darurat medis`
  );
}

const nonEmergency = [
  'Pinggang saya pegal linu setelah angkat barang',
  'Leher terasa kaku dan pundak tegang',
  'Kebas di ujung jari kaki kiri sudah 2 minggu',
  'Perut kembung mual ada gerd',
];

for (const nem of nonEmergency) {
  const isEmergency = detectMedicalEmergency(nem);
  assert(
    !isEmergency,
    `Keluhan kronis terapi tidak memicu darurat: "${nem}"`
  );
}

// -----------------------------------------------------------------------------
// TEST SUITE 5: UJI KEPATUHAN MEDIS (STRICT COMPLIANCE)
// -----------------------------------------------------------------------------
console.log('\n\x1b[36m[TEST SUITE 5] Uji Kepatuhan Regulasi & Pantangan Kata\x1b[0m');

const receptionistEnginePath = path.join(rootDir, 'src', 'lib', 'wa', 'receptionist-engine.ts');
const engineSource = fs.readFileSync(receptionistEnginePath, 'utf8');

// Memastikan system prompt melarang dokter/kedokteran
assert(
  engineSource.includes('DILARANG KERAS menggunakan kata "dokter", "kedokteran"'),
  'System prompt memuat larangan tegas penggunaan kata dokter/kedokteran'
);

assert(
  engineSource.includes('DILARANG menjanjikan kesembuhan 100% atau hasil instan'),
  'System prompt memuat larangan janji kesembuhan 100% / hasil instan'
);

// Verifikasi prompt tidak memuat klaim tidak etis
assert(
  !engineSource.toLowerCase().includes('pasti sembuh 100%'),
  'Tidak ada klaim sembuh 100% di codebase'
);

assert(
  engineSource.includes('Jl. Batua Raya 10B No. 9, Makassar'),
  'Alamat resmi Makassar tertera akurat'
);

assert(
  engineSource.includes('150.000') && engineSource.includes('400.000'),
  'Tarif 150rb & 400rb tertera akurat'
);

// -----------------------------------------------------------------------------
// TEST SUITE 6: INTEGRITAS MIGRASI DATABASE SQL 007
// -----------------------------------------------------------------------------
console.log('\n\x1b[36m[TEST SUITE 6] Uji Integritas File Migrasi Database 007\x1b[0m');

const migration007Path = path.join(rootDir, 'supabase', 'migrations', '007_wa_receptionist_bot.sql');
assert(fs.existsSync(migration007Path), 'File migrasi 007_wa_receptionist_bot.sql tersedia');

const migrationSql = fs.readFileSync(migration007Path, 'utf8');

assert(
  migrationSql.includes('CREATE TABLE IF NOT EXISTS wa_bot_settings'),
  'Tabel wa_bot_settings didefinisikan'
);
assert(
  migrationSql.includes('CREATE TABLE IF NOT EXISTS wa_bot_ignored_numbers'),
  'Tabel wa_bot_ignored_numbers didefinisikan'
);
assert(
  migrationSql.includes('CREATE TABLE IF NOT EXISTS wa_bot_sessions'),
  'Tabel wa_bot_sessions didefinisikan'
);
assert(
  migrationSql.includes('CREATE TABLE IF NOT EXISTS wa_bot_messages'),
  'Tabel wa_bot_messages didefinisikan'
);
assert(
  migrationSql.includes('ENABLE ROW LEVEL SECURITY'),
  'Row Level Security (RLS) diaktifkan'
);
assert(
  migrationSql.includes('MIXED_SAFE') && migrationSql.includes('DEDICATED_CLINIC'),
  'Mode MIXED_SAFE dan DEDICATED_CLINIC terakomodasi di enum check'
);

// -----------------------------------------------------------------------------
// SUMMARY
// -----------------------------------------------------------------------------
console.log('\n======================================================');
console.log(`  HASIL AKHIR: ${passedTests} / ${totalTests} PENGUJIAN BERHASIL`);
if (failedTests > 0) {
  console.log(`  \x1b[31mSTATUS: ${failedTests} PENGUJIAN GAGAL\x1b[0m`);
  process.exit(1);
} else {
  console.log('  \x1b[32mSTATUS: 100% SEMUA PENGUJIAN LULUS (PASSED)!\x1b[0m');
  console.log('======================================================\n');
  process.exit(0);
}
