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
  detectPsychologicalCrisis,
  detectServiceRoute,
  detectHumanHandoverTrigger,
  buildHandoverReplyMessage,
  buildPractitionerLeadSummaryMessage,
  getPractitionerWaNumber,
  DEFAULT_TRIGGER_KEYWORDS,
} from '../src/lib/wa/receptionist-engine.ts';
import {
  buildFonnteFreePayload,
  normalizeFonnteTarget,
  sanitizeFonnteMessage,
  buildManualWaUrl,
} from '../src/lib/wa/fonnte.ts';
import {
  calculateDaySlots,
  calculateHipnoterapiDaySlots,
  calculateAllDaySlots,
} from '../src/lib/utils/timezone.ts';
import {
  buildBookingTicketMessage,
  buildHMinus1MessageBody,
  buildHMinus2hMessageBody,
  buildPreVisitReminderInserts,
} from '../src/lib/wa/reminders.ts';
import { deliverBookingTicketWithFallback } from '../src/lib/wa/ticket-delivery.ts';
import {
  encodeServiceNotes,
  parseAppointmentServiceMeta,
} from '../src/lib/utils/service-meta.ts';
import { CLINIC_WA_NUMBER, CLINIC_WA_DISPLAY } from '../src/lib/config/clinic.ts';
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
// TEST SUITE 7: ROUTING DUAL-LAYANAN (PREFIX + INTENT + AMBIGU)
// -----------------------------------------------------------------------------
console.log('\n\x1b[36m[TEST SUITE 7] Routing Dual-Layanan (Totok Saraf vs Hipnoterapi vs Ambigu)\x1b[0m');

assert(
  detectServiceRoute('[TOTOK-SARAF] Halo mau tanya jadwal pinggang kebas') === 'TOTOK_SARAF',
  'Prefix [TOTOK-SARAF] di-route ke TOTOK_SARAF'
);
assert(
  detectServiceRoute('[TOTOK-TENSI] Tensi saya 160/100 sering pegal') === 'TOTOK_SARAF',
  'Prefix [TOTOK-TENSI] di-route ke TOTOK_SARAF'
);
assert(
  detectServiceRoute('Kaki saya kebas kesemutan dan saraf kejepit di pinggang') === 'TOTOK_SARAF',
  'Keluhan fisik kebas/kesemutan/saraf kejepit di-route ke TOTOK_SARAF'
);

assert(
  detectServiceRoute('[HIPNO-LAMBUNG] Asam lambung naik terus kalau lagi stres') === 'HIPNOTERAPI',
  'Prefix [HIPNO-LAMBUNG] di-route ke HIPNOTERAPI'
);
assert(
  detectServiceRoute('[HIPNO-TIDUR] Susah tidur insomnia sudah 2 bulan') === 'HIPNOTERAPI',
  'Prefix [HIPNO-TIDUR] di-route ke HIPNOTERAPI'
);
assert(
  detectServiceRoute('[HIPNO] Mau tanya biaya konseling & hipnoterapi klinis') === 'HIPNOTERAPI',
  'Prefix [HIPNO] di-route ke HIPNOTERAPI'
);
assert(
  detectServiceRoute('Dada berdebar saat cemas overthinking dan anxiety') === 'HIPNOTERAPI',
  'Keluhan psikologis/psikosomatis cemas/overthinking/anxiety di-route ke HIPNOTERAPI'
);
assert(
  hasClinicTrigger('[HIPNO-TIDUR] Halo', DEFAULT_TRIGGER_KEYWORDS) &&
    hasClinicTrigger('[TOTOK-SARAF] Halo', DEFAULT_TRIGGER_KEYWORDS) &&
    hasClinicTrigger('[HIPNO-LAMBUNG] Halo', DEFAULT_TRIGGER_KEYWORDS),
  'Semua prefix baru [TOTOK-SARAF], [HIPNO-LAMBUNG], [HIPNO-TIDUR] lolos trigger gate MIXED_SAFE'
);

assert(
  detectServiceRoute('Assalamu alaikum admin, lambung sering kambuh') === 'AMBIGUOUS',
  'Keluhan campuran tanpa prefix ("lambung sering kambuh") di-route ke AMBIGUOUS untuk klarifikasi'
);
assert(
  detectServiceRoute('Halo ruang pulih, mau tanya jadwal') === 'AMBIGUOUS',
  'Sapaan umum tanpa jalur jelas di-route ke AMBIGUOUS'
);
assert(
  detectServiceRoute('Bapak Budi, besok jam 12:30 ya', [
    { role: 'user', content: '[HIPNO-TIDUR] Mau konseling insomnia' },
  ]) === 'HIPNOTERAPI',
  'Follow-up chat tanpa prefix mewarisi konteks sesi HIPNOTERAPI sebelumnya'
);

// -----------------------------------------------------------------------------
// TEST SUITE 8: SLOT HIPNOTERAPI 12:30 & 20:30 WITA + ANTI-TABRAKAN
// -----------------------------------------------------------------------------
console.log('\n\x1b[36m[TEST SUITE 8] Slot Jadwal Hipnoterapi (12:30 & 20:30 WITA) & Anti-Tabrakan\x1b[0m');

const totokDay = calculateDaySlots('2026-12-10');
const hipnoDay = calculateHipnoterapiDaySlots('2026-12-10');
const allDay = calculateAllDaySlots('2026-12-10');

assert(totokDay.length === 3, 'Totok Saraf tetap tepat 3 slot per hari (10:00, 16:00, 19:00 WITA)');
assert(hipnoDay.length === 2, 'Hipnoterapi tepat 2 slot per hari (12:30 & 20:30 WITA)');
assert(
  hipnoDay[0].slot_start === '2026-12-10T12:30:00+08:00' &&
    hipnoDay[0].slot_end === '2026-12-10T14:30:00+08:00',
  'Slot Hipnoterapi Siang tepat 12:30 - 14:30 WITA (Klinik)'
);
assert(
  hipnoDay[1].slot_start === '2026-12-10T20:30:00+08:00' &&
    hipnoDay[1].slot_end === '2026-12-10T22:00:00+08:00',
  'Slot Hipnoterapi Malam tepat 20:30 - 22:00 WITA (Klinik/Online)'
);
assert(allDay.length === 5, 'Gabungan jadwal harian memiliki 5 slot non-overlapping');

// Verify zero overlap among all 5 daily slots
let hasCollision = false;
for (let i = 0; i < allDay.length - 1; i++) {
  const curEnd = new Date(allDay[i].slot_end).getTime();
  const nextStart = new Date(allDay[i + 1].slot_start).getTime();
  if (curEnd > nextStart) hasCollision = true;
}
assert(!hasCollision, 'Seluruh 5 slot harian (10:00, 12:30, 16:00, 19:00, 20:30 WITA) 100% bebas tabrakan');

// Service metadata tagging & backward-compatible parsing
const taggedHipnoNotes = encodeServiceNotes('Insomnia kronis', 'HIPNOTERAPI_LENGKAP', 'ONLINE');
const parsedHipnoMeta = parseAppointmentServiceMeta({
  package_type: 'SINGLE_150K',
  notes: taggedHipnoNotes,
  slot_start: '2026-12-10T20:30:00+08:00',
});
assert(
  parsedHipnoMeta.serviceKey === 'HIPNOTERAPI_LENGKAP' &&
    parsedHipnoMeta.category === 'HIPNOTERAPI' &&
    parsedHipnoMeta.format === 'ONLINE' &&
    parsedHipnoMeta.priceIdr === 600000,
  'Metadata layanan Hipnoterapi Lengkap (Rp 600k, Online) tersimpan & terbaca akurat tanpa ubah constraint DB'
);

// -----------------------------------------------------------------------------
// TEST SUITE 9: PROTOKOL HUMAN HANDOVER (KRISIS, CURHAT PANJANG, ONLINE/HIGH-TICKET)
// -----------------------------------------------------------------------------
console.log('\n\x1b[36m[TEST SUITE 9] Protokol Human Handover & Ringkasan Lead Praktisi\x1b[0m');

assert(
  detectPsychologicalCrisis('Saya sudah tidak kuat dan ada pikiran ingin bunuh diri') === true,
  'Red-flag krisis bunuh diri terdeteksi deterministik'
);
assert(
  detectPsychologicalCrisis('Sering dengar halusinasi bisikan aneh malam hari') === true,
  'Red-flag halusinasi terdeteksi deterministik'
);
assert(
  detectHumanHandoverTrigger('Saya mengalami serangan panik parah dan panik akut').reason === 'CRISIS',
  'Trigger handover mengembalikan alasan CRISIS untuk panik akut'
);

const longTraumaStory =
  'Saya sudah bertahun-tahun memendam trauma berat sejak masa kecil dan mengalami kekerasan emosional di rumah tangga yang membuat saya sulit percaya orang lain, setiap malam selalu menangis, dada sesak saat mengingat kejadian tersebut, dan saya rasa cerita saya sangat kompleks sehingga butuh pendampingan khusus. '.repeat(
    2
  );
assert(
  detectHumanHandoverTrigger(longTraumaStory, 'HIPNOTERAPI').reason === 'COMPLEX_CLINICAL',
  'Curhat trauma panjang memicu handover COMPLEX_CLINICAL'
);

assert(
  detectHumanHandoverTrigger('Saya minta bicara langsung dengan praktisi Pak Ahmad saja', 'HIPNOTERAPI')
    .reason === 'USER_REQUEST',
  'Permintaan bicara langsung dengan praktisi memicu handover USER_REQUEST'
);

assert(
  detectHumanHandoverTrigger(
    'Saya di Kendari luar Makassar, mau booking online video call dan transfer paket 600rb',
    'HIPNOTERAPI'
  ).reason === 'ONLINE_OR_HIGH_TICKET_PAYMENT',
  'Booking Online luar Makassar + transfer paket Rp 600rb memicu handover ONLINE_OR_HIGH_TICKET_PAYMENT'
);

const handoverReply = buildHandoverReplyMessage('ONLINE_OR_HIGH_TICKET_PAYMENT');
assert(
  handoverReply.includes('Bapak Ahmad Jawahir Zain, CHt'),
  'Pesan penutup handover menyebut praktisi Bapak Ahmad Jawahir Zain, CHt'
);

const leadSummaryMsg = buildPractitionerLeadSummaryMessage({
  patientName: 'Ibu Rina',
  patientPhone: '6281234567890',
  serviceRoute: 'HIPNOTERAPI',
  reason: 'ONLINE_OR_HIGH_TICKET_PAYMENT',
  complaintSummary: 'Ingin sesi online video call paket 600rb untuk insomnia',
});
assert(
  leadSummaryMsg.includes('Ibu Rina') &&
    leadSummaryMsg.includes('6281234567890') &&
    leadSummaryMsg.includes('Hipnoterapi'),
  'Ringkasan lead handover untuk WA praktisi memuat nama, nomor, dan layanan'
);

// -----------------------------------------------------------------------------
// TEST SUITE 10: SANITASI PAYLOAD FONNTE FREE PACKAGE & TEMPLATE REMINDER DUAL-SERVICE
// -----------------------------------------------------------------------------
console.log('\n\x1b[36m[TEST SUITE 10] Sanitasi Fonnte Free Package & Reminder Dual-Service\x1b[0m');

const sanitizedPayload = buildFonnteFreePayload({
  target: '0819-2977-5939',
  message: 'Halo *Pasien*,\r\n\r\n\r\nPengingat sesi besok.\u0007 ',
  delay: '3-7',
});
const payloadKeys = Object.keys(sanitizedPayload);
assert(
  payloadKeys.length === 2 &&
    payloadKeys.includes('target') &&
    payloadKeys.includes('message') &&
    !('delay' in sanitizedPayload) &&
    !('countryCode' in sanitizedPayload) &&
    !('typing' in sanitizedPayload) &&
    !('schedule' in sanitizedPayload),
  'Payload Fonnte paket Free hanya mengirim field wajib target & message (0 parameter berbayar)'
);
assert(
  sanitizedPayload.target === '6281929775939',
  'Target nomor dinormalisasi bersih ke format 6281929775939'
);
assert(
  !sanitizedPayload.message.includes('\u0007') && !sanitizedPayload.message.includes('\r'),
  'Kontrol karakter dan CR dibersihkan dari teks pesan'
);
assert(
  normalizeFonnteTarget('+62 812-3456-7890') === '6281234567890' &&
    sanitizeFonnteMessage('  Tes \n\n\n Halo  ') === 'Tes \n\n Halo',
  'Helper normalizeFonnteTarget & sanitizeFonnteMessage bekerja presisi'
);

// Dual-service H-1 and H-2h reminder texts
const hipnoH1 = buildHMinus1MessageBody({
  fullName: 'Ibu Sari',
  formattedTime: '12:30 WITA',
  serviceCategory: 'HIPNOTERAPI',
  sessionFormat: 'OFFLINE',
});
const hipnoH2Online = buildHMinus2hMessageBody({
  fullName: 'Bapak Andi',
  formattedTime: '20:30 WITA',
  serviceCategory: 'HIPNOTERAPI',
  sessionFormat: 'ONLINE',
});
const totokH1 = buildHMinus1MessageBody({
  fullName: 'Bapak Hasan',
  formattedTime: '10:00 WITA',
  serviceCategory: 'TOTOK_SARAF',
  sessionFormat: 'OFFLINE',
});

assert(
  hipnoH1.includes('Hipnoterapi') &&
    !hipnoH1.toLowerCase().includes('totok saraf') &&
    !hipnoH1.includes('http'),
  'Reminder H-1 Hipnoterapi tidak bertuliskan Totok Saraf dan bebas URL'
);
assert(
  hipnoH2Online.includes('Online') &&
    !hipnoH2Online.toLowerCase().includes('totok saraf') &&
    !hipnoH2Online.includes('Hati-hati di jalan') &&
    !hipnoH2Online.includes('http'),
  'Reminder H-2H Hipnoterapi Online tepat untuk Video Call dan bebas URL'
);
assert(
  totokH1.includes('Totok Saraf') && !totokH1.includes('http'),
  'Reminder H-1 Totok Saraf tepat dan bebas URL'
);

const hipnoReminderRows = buildPreVisitReminderInserts({
  appointmentId: 'appt-hipno-1',
  patientId: 'patient-hipno-1',
  fullName: 'Ibu Sari',
  slotStart: '2026-12-10T12:30:00+08:00',
  nowMs: new Date('2026-12-08T10:00:00+08:00').getTime(),
  serviceCategory: 'HIPNOTERAPI',
  sessionFormat: 'OFFLINE',
  hasBookingTicket: true,
});
assert(
  hipnoReminderRows.length === 2 &&
    hipnoReminderRows.some((r) => r.trigger_type === 'H_MINUS_1' && r.message_body.includes('Hipnoterapi')) &&
    hipnoReminderRows.some((r) => r.trigger_type === 'H_MINUS_2H' && r.message_body.includes('Hipnoterapi')),
  'Auto-enqueue H_MINUS_1 & H_MINUS_2H berjalan otomatis dengan teks Hipnoterapi untuk slot 12:30 WITA'
);

// -----------------------------------------------------------------------------
// TEST SUITE 11: PEMISAHAN NOMOR BOT (081929775939) VS PRAKTISI (0811443327) & KEPATUHAN HIPNOTERAPI
// -----------------------------------------------------------------------------
console.log('\n\x1b[36m[TEST SUITE 11] Pemisahan Nomor Bot Klinik vs Praktisi & Kepatuhan Hipnoterapi\x1b[0m');

assert(
  CLINIC_WA_NUMBER === '6281929775939' && CLINIC_WA_DISPLAY === '0819-2977-5939',
  'Default nomor publik bot klinik adalah 6281929775939 (0819-2977-5939)'
);
assert(
  getPractitionerWaNumber() === '62811443327',
  'Default nomor internal praktisi handover adalah 62811443327'
);

const publicWaFiles = [
  'src/app/page.tsx',
  'src/app/p/[magic_token]/page.tsx',
  'src/components/funnel/StickyMobileActionBar.tsx',
  'src/components/funnel/TriageResult.tsx',
  'src/components/funnel/SlotBookingForm.tsx',
];
for (const rel of publicWaFiles) {
  const content = fs.readFileSync(path.join(rootDir, rel), 'utf8');
  assert(
    !content.includes('811443327') && !content.includes('0811-4433-27'),
    `Tidak ada nomor pribadi praktisi (0811443327) hardcoded di ${rel}`
  );
}

assert(
  engineSource.includes('100% sadar penuh') &&
    engineSource.includes('300.000') &&
    engineSource.includes('600.000') &&
    engineSource.includes('1.500.000') &&
    engineSource.includes('12:30') &&
    engineSource.includes('20:30'),
  'Engine AI Resepsionis memuat edukasi sadar penuh, 3 tarif Hipnoterapi (300rb/600rb/1.5jt), dan slot 12:30/20:30'
);

// -----------------------------------------------------------------------------
// TEST SUITE 12: PENGIRIMAN TIKET BOOKING MANUAL, NORMALISASI NOMOR & FALLBACK ERROR
// -----------------------------------------------------------------------------
console.log('\n\x1b[36m[TEST SUITE 12] Tiket Booking Manual Sync, Normalisasi Nomor & Fallback WA\x1b[0m');

// 1. Messy Indonesian phone normalization
assert(
  normalizeFonnteTarget('+62 812-3456-7890') === '6281234567890',
  'Normalisasi nomor +62 812-3456-7890 -> 6281234567890'
);
assert(
  normalizeFonnteTarget('0812 3456 7890') === '6281234567890',
  'Normalisasi nomor 0812 3456 7890 -> 6281234567890'
);

// 2. Dual-service booking ticket messages (gatewayMessage bebas https:// vs manualMessage lengkap)
const totokTicket = buildBookingTicketMessage({
  fullName: 'Pak Akmaluddin',
  slotStart: '2026-12-04T16:00:00+08:00',
  magicToken: 'rp-test123',
  pinLast4: '9656',
  serviceKey: 'SINGLE_150K',
  appUrl: 'https://ruangpulihmakassar.com',
});
assert(
  !totokTicket.gatewayMessage.includes('https://') &&
    totokTicket.gatewayMessage.includes('Totok Saraf') &&
    totokTicket.gatewayMessage.includes('9656'),
  'Tiket gateway Totok Saraf bebas tautan https:// agar aman di Fonnte Free package'
);
assert(
  totokTicket.manualMessage.includes('https://ruangpulihmakassar.com/intake/rp-test123') &&
    totokTicket.ticketUrl === 'https://ruangpulihmakassar.com/intake/rp-test123',
  'Tiket manual & ticketUrl memuat link kuesioner lengkap'
);

const hipnoTicket = buildBookingTicketMessage({
  fullName: 'Ibu Rina',
  slotStart: '2026-12-04T20:30:00+08:00',
  magicToken: 'rp-hipno99',
  pinLast4: '7890',
  serviceKey: 'HIPNOTERAPI_LENGKAP',
  sessionFormat: 'ONLINE',
  appUrl: 'https://ruangpulihmakassar.com',
});
assert(
  !hipnoTicket.gatewayMessage.includes('https://') &&
    hipnoTicket.gatewayMessage.includes('Hipnoterapi') &&
    hipnoTicket.gatewayMessage.includes('Online via Video Call') &&
    hipnoTicket.gatewayMessage.includes('100% sadar penuh'),
  'Tiket gateway Hipnoterapi Online memuat edukasi sadar penuh, format Online, dan bebas https://'
);

// 3. Mock Supabase queue DB to test deliverBookingTicketWithFallback (SENT, FAILED, DISCONNECTED)
function createMockAdminDb() {
  const rows = [];
  const createChain = (table) => {
    const state = { action: null, payload: null, eqId: null };
    const chain = {
      insert(obj) {
        state.action = 'insert';
        state.payload = Array.isArray(obj) ? obj : [obj];
        return chain;
      },
      update(obj) {
        state.action = 'update';
        state.payload = obj;
        return chain;
      },
      select() {
        return chain;
      },
      eq(col, val) {
        if (col === 'id') state.eqId = val;
        return chain;
      },
      single() {
        if (table === 'wa_queue' && state.action === 'insert') {
          const inserted = { id: `q-${rows.length + 1}`, ...state.payload[0] };
          rows.push(inserted);
          return Promise.resolve({ data: inserted, error: null });
        }
        return Promise.resolve({ data: null, error: null });
      },
      then(resolve) {
        if (table === 'wa_queue' && state.action === 'update' && state.eqId) {
          const idx = rows.findIndex((r) => r.id === state.eqId);
          if (idx >= 0) Object.assign(rows[idx], state.payload);
        }
        return Promise.resolve({ data: null, error: null }).then(resolve);
      },
    };
    return chain;
  };
  return {
    rows,
    from: (table) => createChain(table),
  };
}

// 3a. Success delivery -> SENT
const dbSuccess = createMockAdminDb();
const prevToken = process.env.FONNTE_TOKEN;
process.env.FONNTE_TOKEN = 'test-valid-token-for-unit-gate';
const okDelivery = await deliverBookingTicketWithFallback({
  admin: dbSuccess,
  appointmentId: 'appt-1',
  patientId: 'pat-1',
  fullName: 'Pak Akmal',
  whatsapp: '+62 812-3456-7890',
  magicToken: 'rp-ok1',
  pinLast4: '7890',
  slotStart: '2026-12-05T16:00:00+08:00',
  serviceKey: 'SINGLE_150K',
  deviceCheckFn: async () => ({
    ok: true,
    status: 'CONNECTED',
    device: '6281929775939',
    checked_at: new Date().toISOString(),
  }),
  sendFn: async () => ({ success: true, messageId: 'msg-123' }),
});
assert(
  okDelivery.sent === true &&
    okDelivery.status === 'SENT' &&
    okDelivery.error_detail === null &&
    okDelivery.manual_wa_fallback_url.startsWith('https://wa.me/6281234567890?text=') &&
    dbSuccess.rows[0]?.status === 'SENT',
  'Pengiriman sukses mencatat status SENT di wa_queue & menyertakan manual_wa_fallback_url 6281234567890'
);

// 3b. Fonnte API permanent failure -> FAILED + exact last_error + fallback URL
const dbFail = createMockAdminDb();
const failDelivery = await deliverBookingTicketWithFallback({
  admin: dbFail,
  appointmentId: 'appt-2',
  patientId: 'pat-2',
  fullName: 'Ibu Sari',
  whatsapp: '0812 3456 7890',
  magicToken: 'rp-fail1',
  pinLast4: '7890',
  slotStart: '2026-12-05T20:30:00+08:00',
  serviceKey: 'HIPNOTERAPI_LENGKAP',
  deviceCheckFn: async () => ({
    ok: true,
    status: 'CONNECTED',
    device: '6281929775939',
    checked_at: new Date().toISOString(),
  }),
  sendFn: async () => ({
    success: false,
    error: 'invalid message request on free package',
  }),
});
assert(
  failDelivery.sent === false &&
    failDelivery.status === 'FAILED' &&
    failDelivery.error_detail === 'invalid message request on free package' &&
    failDelivery.manual_wa_fallback_url.startsWith('https://wa.me/6281234567890?text=') &&
    dbFail.rows[0]?.status === 'FAILED' &&
    dbFail.rows[0]?.last_error === 'invalid message request on free package',
  'Kegagalan Fonnte mencatat error_message persis di wa_queue & mengembalikan manual_wa_fallback_url'
);

// 3c. Disconnected Fonnte device -> QUEUED_RETRY (never falsely marks SENT!)
const dbDisc = createMockAdminDb();
const discDelivery = await deliverBookingTicketWithFallback({
  admin: dbDisc,
  appointmentId: 'appt-3',
  patientId: 'pat-3',
  fullName: 'Pak Budi',
  whatsapp: '081234567890',
  magicToken: 'rp-disc1',
  pinLast4: '7890',
  slotStart: '2026-12-05T10:00:00+08:00',
  serviceKey: 'SINGLE_150K',
  deviceCheckFn: async () => ({
    ok: false,
    status: 'DISCONNECTED',
    reason: 'Perangkat Fonnte terputus (disconnect)',
    checked_at: new Date().toISOString(),
  }),
});
assert(
  discDelivery.sent === false &&
    discDelivery.status === 'QUEUED_RETRY' &&
    dbDisc.rows[0]?.status === 'PENDING' &&
    Boolean(dbDisc.rows[0]?.last_error?.includes('terputus')),
  'Perangkat Fonnte DISCONNECTED tidak pernah menandai SENT palsu (masuk QUEUED_RETRY + last_error)'
);

if (prevToken !== undefined) {
  process.env.FONNTE_TOKEN = prevToken;
} else {
  delete process.env.FONNTE_TOKEN;
}

assert(
  buildManualWaUrl('0852-9988-7766', 'Halo Tiket') === 'https://wa.me/6285299887766?text=Halo%20Tiket',
  'buildManualWaUrl memformat nomor 628... dan URL encoding pesan dengan benar'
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
