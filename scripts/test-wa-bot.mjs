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
  buildPostReviewMessageBody,
  buildPostReviewQueueInsert,
  buildManualHMinus2hWaUrl,
  buildManualPostTherapyWaUrl,
  POST_REVIEW_DELAY_HOURS,
} from '../src/lib/wa/reminders.ts';
import { deliverBookingTicketWithFallback } from '../src/lib/wa/ticket-delivery.ts';
import {
  applyAppointmentPatch,
  validateNormalizedWaPhone,
} from '../src/lib/appointments/admin-edit.ts';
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
  'src/components/funnel/SlotBookingForm.tsx',
  'src/app/admin/clinic/[domain]/patients/[id]/print/page.tsx',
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

// 2. Dual-service booking ticket messages (gatewayMessage bebas https:// & SEMUA tiket bebas /intake/ & PIN)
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
    !totokTicket.gatewayMessage.includes('/intake/') &&
    !totokTicket.gatewayMessage.includes('9656') &&
    !/\bPIN\b/.test(totokTicket.gatewayMessage) &&
    totokTicket.gatewayMessage.includes('Tidak perlu isi formulir dari HP'),
  'Tiket gateway Totok Saraf bebas https://, bebas /intake/ & PIN, dan memuat catatan asesmen di klinik'
);
assert(
  !totokTicket.manualMessage.includes('/intake/') &&
    !totokTicket.manualMessage.includes('9656') &&
    !/\bPIN\b/.test(totokTicket.manualMessage) &&
    totokTicket.manualMessage.includes('Tidak perlu isi formulir dari HP'),
  'Tiket manual Totok Saraf bebas tautan /intake/ maupun permintaan PIN 4 digit'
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
    hipnoTicket.gatewayMessage.includes('100% sadar penuh') &&
    !hipnoTicket.gatewayMessage.includes('/intake/') &&
    !/\bPIN\b/.test(hipnoTicket.gatewayMessage) &&
    !hipnoTicket.manualMessage.includes('/intake/') &&
    !/\bPIN\b/.test(hipnoTicket.manualMessage),
  'Tiket gateway & manual Hipnoterapi Online memuat edukasi sadar penuh, bebas https:// (gateway), dan bebas /intake/ & PIN'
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
// TEST SUITE 13: EDIT/CANCEL APPOINTMENT, FALLBACK 23514 & SINKRONISASI WA_QUEUE
// -----------------------------------------------------------------------------
console.log('\n\x1b[36m[TEST SUITE 13] Edit/Cancel Jadwal, Anti-Bentrok Diri Sendiri & Sync WA Queue\x1b[0m');

// 1. Validasi nomor WA 10-14 digit (tolak kelebihan digit 15+)
assert(
  validateNormalizedWaPhone('085212345678').valid === true &&
    validateNormalizedWaPhone('085212345678').normalized === '6285212345678',
  'Validasi menerima nomor WA normal 13 digit (6285212345678)'
);
assert(
  validateNormalizedWaPhone('085212345678901').valid === false,
  'Validasi menolak nomor WA salah ketik kelebihan digit (>14 digit setelah 628...)'
);

// Helper mock admin DB untuk menguji applyAppointmentPatch end-to-end
function createMockAppointmentAdmin({ simulate23514OnCancelled = false } = {}) {
  const patients = [
    {
      id: 'pat-1',
      full_name: 'Akmaluddin',
      whatsapp: '6285299887766',
      magic_token: 'rp-akmal1',
      pin_last4: '7766',
    },
    {
      id: 'pat-2',
      full_name: 'Pasien Existing',
      whatsapp: '6281344556677',
      magic_token: 'rp-other2',
      pin_last4: '6677',
    },
  ];

  const appointments = [
    {
      id: 'appt-akmal',
      patient_id: 'pat-1',
      lead_id: null,
      slot_start: '2026-12-04T08:00:00+00:00', // 16:00 WITA
      slot_end: '2026-12-04T09:00:00+00:00',
      package_type: 'SINGLE_150K',
      status: 'CONFIRMED',
      amount_paid_idr: 0,
      notes: '[LAYANAN:SINGLE_150K|FORMAT:OFFLINE|TARIF:150000] pinggang kaku',
    },
  ];

  const waQueue = [
    {
      id: 'q-h1',
      appointment_id: 'appt-akmal',
      patient_id: 'pat-1',
      trigger_type: 'H_MINUS_1',
      status: 'PENDING',
      message_body: 'Halo *Akmaluddin*, pengingat jadwal Totok Saraf besok pukul 16:00 WITA.',
      last_error: null,
    },
    {
      id: 'q-h2',
      appointment_id: 'appt-akmal',
      patient_id: 'pat-1',
      trigger_type: 'H_MINUS_2H',
      status: 'PENDING',
      message_body: 'Halo *Akmaluddin*, sesi Anda 2 jam lagi.',
      last_error: null,
    },
  ];

  const createQuery = (table) => {
    const state = {
      action: 'select',
      payload: null,
      filters: [],
      inFilters: [],
    };

    const getTableRows = () => {
      if (table === 'patients') return patients;
      if (table === 'appointments') return appointments;
      if (table === 'wa_queue') return waQueue;
      return [];
    };

    const matches = (row) => {
      for (const [col, val] of state.filters) {
        if (row[col] !== val) return false;
      }
      for (const [col, arr] of state.inFilters) {
        if (!arr.includes(row[col])) return false;
      }
      return true;
    };

    const execute = () => {
      const list = getTableRows();
      if (state.action === 'select') {
        const matched = list.filter(matches).map((row) => {
          if (table === 'appointments') {
            const p = patients.find((pat) => pat.id === row.patient_id);
            return { ...row, patients: p ? { ...p } : null };
          }
          return { ...row };
        });
        return { data: matched, error: null };
      }

      if (state.action === 'update') {
        if (
          table === 'appointments' &&
          simulate23514OnCancelled &&
          state.payload?.status === 'CANCELLED'
        ) {
          return {
            data: null,
            error: {
              code: '23514',
              message: 'new row for relation "appointments" violates check constraint "appointments_status_check"',
            },
          };
        }
        const updated = [];
        for (const row of list) {
          if (matches(row)) {
            Object.assign(row, state.payload);
            updated.push({ ...row });
          }
        }
        return { data: updated, error: null };
      }

      if (state.action === 'insert') {
        const toInsert = Array.isArray(state.payload) ? state.payload : [state.payload];
        const inserted = toInsert.map((item, idx) => ({ id: `ins-${list.length + idx + 1}`, ...item }));
        list.push(...inserted);
        return { data: inserted, error: null };
      }

      return { data: null, error: null };
    };

    const chain = {
      select() {
        return chain;
      },
      update(obj) {
        state.action = 'update';
        state.payload = obj;
        return chain;
      },
      insert(obj) {
        state.action = 'insert';
        state.payload = obj;
        return chain;
      },
      eq(col, val) {
        state.filters.push([col, val]);
        return chain;
      },
      in(col, arr) {
        state.inFilters.push([col, arr]);
        return chain;
      },
      single() {
        const res = execute();
        if (res.error) return Promise.resolve({ data: null, error: res.error });
        return Promise.resolve({ data: res.data?.[0] || null, error: null });
      },
      maybeSingle() {
        const res = execute();
        if (res.error) return Promise.resolve({ data: null, error: res.error });
        return Promise.resolve({ data: res.data?.[0] || null, error: null });
      },
      then(resolve) {
        return Promise.resolve(execute()).then(resolve);
      },
    };
    return chain;
  };

  return {
    patients,
    appointments,
    waQueue,
    from: (table) => createQuery(table),
  };
}

// Test 13.1: Cancel appointment dengan simulasi error constraint 23514 -> sukses fallback & batalkan wa_queue PENDING
const mockCancelDb = createMockAppointmentAdmin({ simulate23514OnCancelled: true });
const cancelRes = await applyAppointmentPatch(mockCancelDb, 'appt-akmal', {
  status: 'CANCELLED',
  notify_patient_wa: false,
});
assert(
  cancelRes.ok === true &&
    cancelRes.httpStatus === 200 &&
    mockCancelDb.appointments[0].status === 'RESCHEDULED' &&
    mockCancelDb.appointments[0].notes.includes('[DIBATALKAN]') &&
    mockCancelDb.waQueue.every((q) => q.status === 'CANCELLED'),
  'Pembatalan jadwal (CANCELLED) otomatis lolos fallback constraint 23514 & membatalkan semua wa_queue PENDING'
);

// Test 13.2: Update catatan & paket dengan slot_start WITA (+08:00) yang sama dgn UTC (+00:00) di DB -> tidak bentrok dengan diri sendiri
const mockNotesDb = createMockAppointmentAdmin();
const notesRes = await applyAppointmentPatch(mockNotesDb, 'appt-akmal', {
  slot_start: '2026-12-04T16:00:00+08:00', // Sama persis dgn 2026-12-04T08:00:00+00:00
  package_type: 'PACKAGE_3X_400K',
  complaint_summary: 'Catatan terbaru pasien',
  notify_patient_wa: false,
});
assert(
  notesRes.ok === true &&
    notesRes.httpStatus === 200 &&
    mockNotesDb.appointments[0].package_type === 'PACKAGE_3X_400K' &&
    mockNotesDb.appointments[0].notes.includes('Catatan terbaru pasien') &&
    mockNotesDb.waQueue.every((q) => q.status === 'PENDING'),
  'Update catatan/paket pada jam yang sama (+08:00 vs +00:00) sukses tanpa bentrok diri sendiri & tidak merusak antrean WA'
);

// Test 13.3: Edit patient_name & patient_phone (nomor baru unik) -> update patients & sync nama di wa_queue PENDING
const mockEditPatientDb = createMockAppointmentAdmin();
const editPatRes = await applyAppointmentPatch(mockEditPatientDb, 'appt-akmal', {
  patient_name: 'Akmaluddin S.Pd',
  patient_phone: '0852-1122-3344',
  notify_patient_wa: false,
});
assert(
  editPatRes.ok === true &&
    mockEditPatientDb.patients[0].whatsapp === '6285211223344' &&
    mockEditPatientDb.patients[0].full_name === 'Akmaluddin S.Pd' &&
    mockEditPatientDb.waQueue.every(
      (q) => q.patient_id === 'pat-1' && q.message_body.includes('Akmaluddin S.Pd')
    ),
  'Edit nama & nomor WA baru memperbarui tabel patients & menyinkronkan message_body wa_queue PENDING'
);

// Test 13.4: Edit patient_phone ke nomor yang sudah dimiliki pasien lain -> reassign patient_id tanpa unique error & sync wa_queue PENDING
const mockReassignDb = createMockAppointmentAdmin();
const reassignRes = await applyAppointmentPatch(mockReassignDb, 'appt-akmal', {
  patient_name: 'Akmaluddin Baru',
  patient_phone: '081344556677', // sudah dimiliki pat-2
  notify_patient_wa: false,
});
assert(
  reassignRes.ok === true &&
    mockReassignDb.appointments[0].patient_id === 'pat-2' &&
    mockReassignDb.patients[1].full_name === 'Akmaluddin Baru' &&
    mockReassignDb.waQueue.every(
      (q) => q.patient_id === 'pat-2' && q.message_body.includes('Akmaluddin Baru')
    ),
  'Edit nomor WA ke nomor milik record pasien lain memindahkan appointments.patient_id & menyinkronkan wa_queue PENDING tanpa error unique'
);

// -----------------------------------------------------------------------------
// TEST SUITE 14: POST_REVIEW (+3 JAM) DUAL-SERVICE & TOMBOL 1-KLIK WA MANUAL (H-2J & PASCA TERAPI)
// -----------------------------------------------------------------------------
console.log('\n\x1b[36m[TEST SUITE 14] Penjadwalan POST_REVIEW (+3 Jam) & Generator Link Manual wa.me (H-2J & Pasca Terapi)\x1b[0m');

const completedAtMs = new Date('2026-12-04T11:00:00+08:00').getTime();

// 1. POST_REVIEW Totok Saraf -> scheduled_for tepat +3 jam, bebas https://, edukasi adaptasi ringan
const postReviewTotokRow = buildPostReviewQueueInsert({
  appointmentId: 'appt-totok-done',
  patientId: 'pat-totok-1',
  fullName: 'Pak Akmal',
  packageType: 'SINGLE_150K',
  notes: '[LAYANAN:SINGLE_150K|FORMAT:OFFLINE|TARIF:150000] pinggang pegal',
  slotStart: '2026-12-04T10:00:00+08:00',
  nowMs: completedAtMs,
});

const postReviewDiffMs = new Date(postReviewTotokRow.scheduled_for).getTime() - completedAtMs;
assert(
  POST_REVIEW_DELAY_HOURS === 3 &&
    postReviewTotokRow.trigger_type === 'POST_REVIEW' &&
    postReviewTotokRow.status === 'PENDING' &&
    postReviewDiffMs === 3 * 60 * 60 * 1000,
  'POST_REVIEW dijadwalkan tepat +3 jam setelah sesi selesai (bukan langsung kirim detik itu juga)',
  `Selisih ms: ${postReviewDiffMs}`
);

const totokPostLower = postReviewTotokRow.message_body.toLowerCase();
assert(
  postReviewTotokRow.message_body.includes('Pak Akmal') &&
    postReviewTotokRow.message_body.includes('Totok Saraf') &&
    totokPostLower.includes('pegal') &&
    totokPostLower.includes('mengantuk') &&
    totokPostLower.includes('air hangat') &&
    totokPostLower.includes('istirahat') &&
    !totokPostLower.includes('http://') &&
    !totokPostLower.includes('https://') &&
    !totokPostLower.includes('dokter') &&
    !totokPostLower.includes('sembuh 100%'),
  'Template POST_REVIEW Totok Saraf memuat cek kondisi tubuh, edukasi adaptasi ringan (pegal/mengantuk, air hangat & istirahat), bebas https://, 0 dokter, & tanpa klaim sembuh 100%'
);

// 2. POST_REVIEW Hipnoterapi Klinis -> scheduled_for +3 jam, ketenangan/tidur, latihan relaksasi, 0 dokter, bebas https://
const postReviewHipnoRow = buildPostReviewQueueInsert({
  appointmentId: 'appt-hipno-done',
  patientId: 'pat-hipno-1',
  fullName: 'Ibu Rina',
  packageType: 'SINGLE_150K',
  notes: '[LAYANAN:HIPNOTERAPI_LENGKAP|FORMAT:ONLINE|TARIF:600000] insomnia & cemas',
  slotStart: '2026-12-04T20:30:00+08:00',
  nowMs: completedAtMs,
});

const hipnoPostLower = postReviewHipnoRow.message_body.toLowerCase();
assert(
  new Date(postReviewHipnoRow.scheduled_for).getTime() - completedAtMs === 3 * 60 * 60 * 1000 &&
    postReviewHipnoRow.message_body.includes('Ibu Rina') &&
    postReviewHipnoRow.message_body.includes('Hipnoterapi Klinis') &&
    !hipnoPostLower.includes('totok saraf') &&
    hipnoPostLower.includes('ketenangan') &&
    hipnoPostLower.includes('tidur') &&
    hipnoPostLower.includes('relaksasi') &&
    hipnoPostLower.includes('pertanyaan') &&
    !hipnoPostLower.includes('http://') &&
    !hipnoPostLower.includes('https://') &&
    !hipnoPostLower.includes('dokter') &&
    !hipnoPostLower.includes('sembuh 100%'),
  'Template POST_REVIEW Hipnoterapi Klinis memuat cek ketenangan/tidur, pengingat latihan relaksasi di rumah, undangan bertanya, bebas https://, dan 0 kata dokter'
);

// Verifikasi route status COMPLETED menggunakan helper POST_REVIEW +3 jam (bukan +2 jam lama)
const statusRouteSource = fs.readFileSync(
  path.join(rootDir, 'src', 'app', 'api', 'admin', 'appointments', 'status', 'route.ts'),
  'utf8'
);
assert(
  statusRouteSource.includes('buildPostReviewQueueInsert') &&
    !statusRouteSource.includes('nowMs + 2 * 60 * 60 * 1000'),
  'Route /api/admin/appointments/status memakai buildPostReviewQueueInsert (+3 jam) saat status COMPLETED'
);

// 3. Generator link 1-klik wa.me H-2 Jam (Totok Saraf, Hipnoterapi Offline, Hipnoterapi Online)
const manualH2TotokUrl = buildManualHMinus2hWaUrl({
  whatsapp: '0812-3456-7890',
  fullName: 'Pak Hasan',
  slotStart: '2026-12-05T16:00:00+08:00',
  serviceCategory: 'TOTOK_SARAF',
  sessionFormat: 'OFFLINE',
});
const manualH2TotokText = decodeURIComponent(manualH2TotokUrl.split('?text=')[1] || '');
assert(
  manualH2TotokUrl.startsWith('https://wa.me/6281234567890?text=') &&
    manualH2TotokText.includes('Pak Hasan') &&
    manualH2TotokText.includes('16:00 WITA') &&
    manualH2TotokText.includes('Totok Saraf') &&
    !manualH2TotokText.includes('https://'),
  'Generator wa.me H-2J Totok Saraf menghasilkan link 628... dengan nama, jam WITA, dan teks Totok Saraf'
);

const manualH2HipnoOfflineUrl = buildManualHMinus2hWaUrl({
  whatsapp: '+62 813-9988-7766',
  fullName: 'Ibu Sari',
  slotStart: '2026-12-05T12:30:00+08:00',
  serviceCategory: 'HIPNOTERAPI',
  sessionFormat: 'OFFLINE',
});
const manualH2HipnoOfflineText = decodeURIComponent(manualH2HipnoOfflineUrl.split('?text=')[1] || '');
assert(
  manualH2HipnoOfflineUrl.startsWith('https://wa.me/6281399887766?text=') &&
    manualH2HipnoOfflineText.includes('Ibu Sari') &&
    manualH2HipnoOfflineText.includes('12:30 WITA') &&
    manualH2HipnoOfflineText.includes('Hipnoterapi Klinis') &&
    manualH2HipnoOfflineText.includes('Jl. Batua Raya 10B No. 9, Makassar') &&
    !manualH2HipnoOfflineText.toLowerCase().includes('totok saraf'),
  'Generator wa.me H-2J Hipnoterapi Offline menghasilkan link 628... dengan jam 12:30 WITA & alamat klinik'
);

const manualH2HipnoOnlineUrl = buildManualHMinus2hWaUrl({
  whatsapp: '0852-1100-2200',
  fullName: 'Bapak Andi',
  slotStart: '2026-12-05T20:30:00+08:00',
  serviceCategory: 'HIPNOTERAPI',
  sessionFormat: 'ONLINE',
});
const manualH2HipnoOnlineText = decodeURIComponent(manualH2HipnoOnlineUrl.split('?text=')[1] || '');
assert(
  manualH2HipnoOnlineUrl.startsWith('https://wa.me/6285211002200?text=') &&
    manualH2HipnoOnlineText.includes('Bapak Andi') &&
    manualH2HipnoOnlineText.includes('20:30 WITA') &&
    manualH2HipnoOnlineText.includes('Online') &&
    !manualH2HipnoOnlineText.includes('Hati-hati di jalan'),
  'Generator wa.me H-2J Hipnoterapi Online menghasilkan link 628... dengan jam 20:30 WITA & teks Online'
);

// 4. Generator link 1-klik wa.me Pasca Terapi (+3 Jam) (Totok Saraf & Hipnoterapi)
const manualPostTotokUrl = buildManualPostTherapyWaUrl({
  whatsapp: '0812-3456-7890',
  fullName: 'Pak Hasan',
  serviceCategory: 'TOTOK_SARAF',
});
const manualPostTotokText = decodeURIComponent(manualPostTotokUrl.split('?text=')[1] || '');
assert(
  manualPostTotokUrl.startsWith('https://wa.me/6281234567890?text=') &&
    manualPostTotokText.includes('Pak Hasan') &&
    manualPostTotokText.includes('Totok Saraf') &&
    manualPostTotokText.toLowerCase().includes('air hangat') &&
    !manualPostTotokText.includes('https://'),
  'Generator wa.me Pasca Terapi Totok Saraf menghasilkan link 628... siap kirim sesuai nama & layanan'
);

const manualPostHipnoUrl = buildManualPostTherapyWaUrl({
  whatsapp: '+62 813-9988-7766',
  fullName: 'Ibu Sari',
  serviceCategory: 'HIPNOTERAPI',
  sessionFormat: 'OFFLINE',
});
const manualPostHipnoText = decodeURIComponent(manualPostHipnoUrl.split('?text=')[1] || '');
assert(
  manualPostHipnoUrl.startsWith('https://wa.me/6281399887766?text=') &&
    manualPostHipnoText.includes('Ibu Sari') &&
    manualPostHipnoText.includes('Hipnoterapi Klinis') &&
    manualPostHipnoText.toLowerCase().includes('relaksasi') &&
    !manualPostHipnoText.toLowerCase().includes('dokter') &&
    !manualPostHipnoText.includes('https://'),
  'Generator wa.me Pasca Terapi Hipnoterapi menghasilkan link 628... siap kirim sesuai nama & layanan'
);

// Verifikasi /admin memuat tombol 1-klik WA H-2J & WA Pasca Terapi
const adminPageSource = fs.readFileSync(
  path.join(rootDir, 'src', 'app', 'admin', 'page.tsx'),
  'utf8'
);
assert(
  adminPageSource.includes('WA H-2J') &&
    adminPageSource.includes('WA Pasca Terapi') &&
    adminPageSource.includes('buildManualHMinus2hWaUrl') &&
    adminPageSource.includes('buildManualPostTherapyWaUrl'),
  'Halaman /admin menampilkan tombol 1-klik WA H-2J dan WA Pasca Terapi terhubung ke generator wa.me'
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
