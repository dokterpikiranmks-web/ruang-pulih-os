/**
 * RUANG PULIH OS — TEST GATE: REPEAT PATIENT FOLLOW-UP BOOKING
 *
 * Verifikasi:
 * 1. Pencarian pasien lama, normalisasi WA (08 / +62 / 628 / 4 digit akhir), & pengayaan riwayat kunjungan.
 * 2. Anti-duplikat pasien (via patient_id maupun WA ter-normalisasi) & kenaikan visit_number (skip CANCELLED).
 * 3. Tagging aman di kolom `notes` (`[Sesi ke-2 | Paket 3 Sesi Sudah Lunas]`) + anti-bentrok slot real-time.
 * 4. Tiket WA untuk sesi paket lunas (`is_package_session: true`) bebas tagihan tarif penuh, bebas `/intake/`,
 *    bebas PIN 4-digit, bebas `https://` di jalur Fonnte Free, dan 0 kata "dokter".
 * 5. Integrasi UI `QuickFollowUpBookingModal` di `/admin` dan `/admin/patients/[id]`, serta tab di `ManualBookingModal`.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  buildPhoneSearchVariants,
  buildExactPhoneCandidates,
  enrichPatientsWithVisitStats,
  computeAppointmentVisitSequenceMap,
  encodeRepeatBookingNotes,
  parseSessionPackageTag,
  resolveOrCreatePatientForBooking,
  countActivePatientVisits,
  hasActiveSlotCollision,
} from '../src/lib/appointments/repeat-booking.ts';
import { parseAppointmentServiceMeta } from '../src/lib/utils/service-meta.ts';
import { buildBookingTicketMessage } from '../src/lib/wa/reminders.ts';
import { deliverBookingTicketWithFallback } from '../src/lib/wa/ticket-delivery.ts';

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
console.log('  RUANG PULIH OS — TEST GATE: REPEAT PATIENT BOOKING');
console.log('======================================================\n');

// -----------------------------------------------------------------------------
// TEST SUITE 1: PENCARIAN PASIEN LAMA & NORMALISASI WA
// -----------------------------------------------------------------------------
console.log('\x1b[36m[TEST SUITE 1] Pencarian Pasien Lama, Normalisasi WA & Enrich Visit Stats\x1b[0m');

const variants08 = buildPhoneSearchVariants('0812-3456');
assert(
  variants08.includes('628123456') && variants08.includes('08123456'),
  'Query WA "0812-3456" menghasilkan varian pencarian 628123456 dan 08123456'
);

const variantsLast4 = buildPhoneSearchVariants('3327');
assert(
  variantsLast4.includes('3327'),
  'Query 4 digit terakhir WA ("3327") valid untuk pencarian parsial'
);

const exactCandidates = buildExactPhoneCandidates('62811443327');
assert(
  exactCandidates.includes('62811443327') &&
    exactCandidates.includes('0811443327') &&
    exactCandidates.includes('+62811443327'),
  'Kandidat deduplikasi WA mencakup 628..., 08..., dan +628...'
);

const mockPatients = [
  {
    id: 'pt-1',
    full_name: 'Bapak Herman',
    whatsapp: '62811443327',
    age: 52,
    address: 'Batua Raya',
    magic_token: 'rp-herman1',
    pin_last4: '3327',
    created_at: '2026-10-01T02:00:00Z',
  },
  {
    id: 'pt-2',
    full_name: 'Ibu Sari',
    whatsapp: '6285299887766',
    age: 41,
    address: 'Panakkukang',
    magic_token: 'rp-sari2',
    pin_last4: '7766',
    created_at: '2026-10-02T02:00:00Z',
  },
];

const mockAppointments = [
  {
    id: 'appt-1',
    patient_id: 'pt-1',
    slot_start: '2026-11-01T10:00:00+08:00',
    package_type: 'PACKAGE_3X_400K',
    status: 'COMPLETED',
    notes: '[LAYANAN:PACKAGE_3X_400K|FORMAT:OFFLINE|TARIF:400000] Saraf kejepit pinggang L4-L5',
  },
  {
    id: 'appt-2',
    patient_id: 'pt-1',
    slot_start: '2026-11-06T16:00:00+08:00',
    package_type: 'PACKAGE_3X_400K',
    status: 'CONFIRMED',
    notes:
      '[LAYANAN:PACKAGE_3X_400K|FORMAT:OFFLINE|TARIF:400000] [Sesi ke-2 | Paket 3 Sesi Sudah Lunas] Evaluasi pinggang sesi ke-2',
  },
  {
    id: 'appt-3-cancelled',
    patient_id: 'pt-1',
    slot_start: '2026-11-08T10:00:00+08:00',
    package_type: 'SINGLE_150K',
    status: 'CANCELLED',
    notes: '[DIBATALKAN] Salah pilih tanggal',
  },
  {
    id: 'appt-4',
    patient_id: 'pt-2',
    slot_start: '2026-11-10T20:30:00+08:00',
    package_type: 'SINGLE_150K',
    status: 'COMPLETED',
    notes: '[LAYANAN:HIPNOTERAPI_LENGKAP|FORMAT:ONLINE|TARIF:600000] Insomnia dan cemas malam hari',
  },
];

const enriched = enrichPatientsWithVisitStats(mockPatients, mockAppointments, []);
assert(
  enriched[0].id === 'pt-2' && enriched[1].id === 'pt-1',
  'Hasil pencarian diurutkan dari kunjungan terbaru (Ibu Sari 10 Nov di atas Bapak Herman 6 Nov)'
);
assert(
  enriched[1].visit_count === 2,
  'visit_count menghitung kunjungan tidak batal dengan akurat (2 aktif, abaikan 1 CANCELLED)',
  `Got: ${enriched[1].visit_count}`
);
assert(
  enriched[1].wa_number === '62811443327' &&
    enriched[1].last_service_type === 'PACKAGE_3X_400K' &&
    enriched[1].last_complaint === 'Evaluasi pinggang sesi ke-2',
  'Enrichment mengembalikan wa_number, last_service_type, dan last_complaint bersih tanpa tag internal'
);
assert(
  enriched[0].last_service_type === 'HIPNOTERAPI_LENGKAP' &&
    enriched[0].last_session_format === 'ONLINE',
  'Enrichment mendeteksi layanan Hipnoterapi Online terakhir dengan akurat'
);

const seqMap = computeAppointmentVisitSequenceMap(mockAppointments);
assert(
  seqMap['appt-1']?.visitNumber === 1 &&
    seqMap['appt-2']?.visitNumber === 2 &&
    seqMap['appt-2']?.totalVisits === 2 &&
    seqMap['appt-3-cancelled'] === undefined,
  'Penomoran urutan sesi (Sesi ke-1, Sesi ke-2) akurat secara kronologis & abaikan CANCELLED'
);

// -----------------------------------------------------------------------------
// TEST SUITE 2: ANTI-DUPLIKAT PASIEN & KENAIKAN VISIT_NUMBER
// -----------------------------------------------------------------------------
console.log('\n\x1b[36m[TEST SUITE 2] Anti-Duplikat Pasien (patient_id & WA Sama) + Slot Overlap Guard\x1b[0m');

function createInMemorySupabaseMock() {
  const db = {
    patients: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        full_name: 'Bapak Herman',
        whatsapp: '62811443327',
        age: 52,
        address: 'Batua Raya',
        magic_token: 'rp-existing-herman',
        pin_last4: '3327',
        created_at: '2026-10-01T02:00:00Z',
      },
    ],
    appointments: [
      {
        id: 'appt-existing-1',
        patient_id: '11111111-1111-4111-8111-111111111111',
        slot_start: '2026-12-10T10:00:00+08:00',
        slot_end: '2026-12-10T11:00:00+08:00',
        status: 'COMPLETED',
        notes: 'Sesi 1',
      },
      {
        id: 'appt-existing-cancelled',
        patient_id: '11111111-1111-4111-8111-111111111111',
        slot_start: '2026-12-11T10:00:00+08:00',
        slot_end: '2026-12-11T11:00:00+08:00',
        status: 'CANCELLED',
        notes: '[DIBATALKAN]',
      },
      {
        id: 'appt-active-other',
        patient_id: '22222222-2222-4222-8222-222222222222',
        slot_start: '2026-12-15T16:00:00+08:00',
        slot_end: '2026-12-15T17:00:00+08:00',
        status: 'CONFIRMED',
        notes: 'Slot sudah terisi',
      },
    ],
  };

  function makeBuilder(table) {
    const filters = [];
    let pendingInsert = null;
    let pendingUpdate = null;

    const execute = () => {
      const rows = db[table] || [];
      if (pendingInsert) {
        const newRow = {
          id: `generated-${table}-${rows.length + 1}`,
          created_at: new Date().toISOString(),
          ...pendingInsert,
        };
        rows.push(newRow);
        return { data: newRow, error: null };
      }

      const matched = rows.filter((row) =>
        filters.every((f) => {
          if (f.op === 'eq') return row[f.col] === f.val;
          if (f.op === 'in') return f.val.includes(row[f.col]);
          if (f.op === 'gte') return new Date(row[f.col]).getTime() >= new Date(f.val).getTime();
          if (f.op === 'lte') return new Date(row[f.col]).getTime() <= new Date(f.val).getTime();
          return true;
        })
      );

      if (pendingUpdate) {
        matched.forEach((r) => Object.assign(r, pendingUpdate));
        return { data: matched, error: null };
      }

      return { data: matched, error: null };
    };

    const builder = {
      select() {
        return builder;
      },
      insert(payload) {
        pendingInsert = payload;
        return builder;
      },
      update(payload) {
        pendingUpdate = payload;
        return builder;
      },
      eq(col, val) {
        filters.push({ op: 'eq', col, val });
        return builder;
      },
      in(col, val) {
        filters.push({ op: 'in', col, val });
        return builder;
      },
      gte(col, val) {
        filters.push({ op: 'gte', col, val });
        return builder;
      },
      lte(col, val) {
        filters.push({ op: 'lte', col, val });
        return builder;
      },
      order() {
        return builder;
      },
      limit() {
        return builder;
      },
      maybeSingle() {
        const res = execute();
        const first = Array.isArray(res.data) ? res.data[0] || null : res.data;
        return Promise.resolve({ data: first, error: res.error });
      },
      single() {
        const res = execute();
        const first = Array.isArray(res.data) ? res.data[0] || null : res.data;
        return Promise.resolve({ data: first, error: res.error });
      },
      then(resolve, reject) {
        return Promise.resolve(execute()).then(resolve, reject);
      },
    };
    return builder;
  }

  return {
    db,
    from(table) {
      return makeBuilder(table);
    },
  };
}

const mockAdmin = createInMemorySupabaseMock();

// 1. Booking ulang dengan explicit patient_id
const resById = await resolveOrCreatePatientForBooking(mockAdmin, {
  patientId: '11111111-1111-4111-8111-111111111111',
  allowPatientIdLookup: true,
  fullName: 'Bapak Herman',
  whatsapp: '0811-4433-27',
});
assert(
  resById.patientId === '11111111-1111-4111-8111-111111111111' &&
    resById.isExistingPatient === true &&
    mockAdmin.db.patients.length === 1,
  'Booking ulang dengan patient_id valid TIDAK membuat duplikat pasien & mempertahankan patient_id'
);

// 2. Booking ulang tanpa patient_id (misal dari landing page) dengan format WA berbeda (+62 811...)
const resByWa = await resolveOrCreatePatientForBooking(mockAdmin, {
  patientId: null,
  allowPatientIdLookup: false,
  fullName: 'Bapak Herman',
  whatsapp: '+62 811-4433-27',
});
assert(
  resByWa.patientId === '11111111-1111-4111-8111-111111111111' &&
    resByWa.magicToken === 'rp-existing-herman' &&
    mockAdmin.db.patients.length === 1,
  'Booking ulang tanpa patient_id dengan WA sama (+62 811-4433-27) menempel ke patient_id eksisting (0 duplikat)'
);

// 3. Visit count & visit_number calculation
const activeBefore = await countActivePatientVisits(
  mockAdmin,
  '11111111-1111-4111-8111-111111111111'
);
const nextVisitNum = activeBefore + 1;
assert(
  activeBefore === 1 && nextVisitNum === 2,
  'Kunjungan baru menaikkan visit_number dari 1 menjadi 2 (mengabaikan appointment CANCELLED)'
);

// 4. Encoded repeat booking notes compatibility
const encodedPkgNotes = encodeRepeatBookingNotes({
  complaintSummary: 'Evaluasi pinggang sesi ke-2',
  serviceKey: 'PACKAGE_3X_400K',
  sessionFormat: 'OFFLINE',
  visitNumber: 2,
  isPackageSession: true,
  packageNote: 'Paket 3 Sesi — Sesi ke-2 (Sudah Lunas)',
});
const parsedMeta = parseAppointmentServiceMeta({
  package_type: 'PACKAGE_3X_400K',
  notes: encodedPkgNotes,
});
const parsedPkgTag = parseSessionPackageTag(encodedPkgNotes);
assert(
  encodedPkgNotes.includes('[Sesi ke-2 | Paket 3 Sesi — Sesi ke-2 (Sudah Lunas)]') &&
    parsedMeta.serviceKey === 'PACKAGE_3X_400K' &&
    parsedPkgTag.isPackageSession === true &&
    parsedPkgTag.visitNumber === 2,
  'Catatan sesi paket tersimpan aman di kolom notes & 100% kompatibel dengan parser layanan eksisting'
);

// 5. Real-time slot collision check
const hasCollisionBooked = await hasActiveSlotCollision(
  mockAdmin,
  '2026-12-15T16:00:00+08:00',
  '2026-12-15T17:00:00+08:00'
);
const hasCollisionOpen = await hasActiveSlotCollision(
  mockAdmin,
  '2026-12-15T19:00:00+08:00',
  '2026-12-15T20:00:00+08:00'
);
assert(
  hasCollisionBooked === true && hasCollisionOpen === false,
  'Pengecekan slot real-time memblokir jam yang sudah terisi dan mengizinkan jam kosong'
);

// -----------------------------------------------------------------------------
// TEST SUITE 3: TIKET WA SESI PAKET LUNAS & GUARDRAIL MUTLAK
// -----------------------------------------------------------------------------
console.log('\n\x1b[36m[TEST SUITE 3] Tiket WA Sesi Paket Lunas & Guardrail (Zero /intake/, PIN, https://, Dokter)\x1b[0m');

const packageTicket = buildBookingTicketMessage({
  fullName: 'Bapak Herman',
  slotStart: '2026-12-16T10:00:00+08:00',
  magicToken: 'rp-existing-herman',
  pinLast4: '3327',
  serviceKey: 'SINGLE_150K',
  sessionFormat: 'OFFLINE',
  isPackageSession: true,
  packageNote: 'Paket 3 Sesi — Sesi ke-2 (Sudah Lunas)',
  visitNumber: 2,
});

// Must NOT bill Rp 150.000 again
assert(
  !packageTicket.gatewayMessage.includes('150.000') &&
    !packageTicket.manualMessage.includes('150.000') &&
    !packageTicket.gatewayMessage.includes('Rp 150'),
  'Tiket WA sesi paket lunas TIDAK menagih ulang tarif Rp 150.000'
);
assert(
  packageTicket.gatewayMessage.includes('Sudah Lunas') &&
    packageTicket.gatewayMessage.includes('Tanpa Biaya Tambahan') &&
    packageTicket.gatewayMessage.includes('Sesi ke-2'),
  'Tiket WA sesi paket lunas menjelaskan status Sudah Lunas, Tanpa Biaya Tambahan, & Sesi ke-2'
);

// Guardrail: Zero /intake/, Zero PIN 4-digit, Zero dokter, Zero https:// on Fonnte Free gateway
const dokterRegex = /\b(dokter|kedokteran)\b/i;
assert(
  !packageTicket.gatewayMessage.includes('/intake/') &&
    !packageTicket.manualMessage.includes('/intake/'),
  'Tiket WA bebas link /intake/ (baik Fonnte maupun wa.me)'
);
assert(
  !packageTicket.gatewayMessage.includes('3327') &&
    !packageTicket.manualMessage.includes('3327') &&
    !/\bPIN\b/.test(packageTicket.gatewayMessage) &&
    !/\bPIN\b/.test(packageTicket.manualMessage),
  'Tiket WA bebas PIN 4-digit (baik Fonnte maupun wa.me)'
);
assert(
  !packageTicket.gatewayMessage.includes('https://') &&
    !packageTicket.gatewayMessage.includes('http://'),
  'Tiket WA jalur Fonnte Free (gatewayMessage) 100% bebas https:// dan http://'
);
assert(
  !dokterRegex.test(packageTicket.gatewayMessage) &&
    !dokterRegex.test(packageTicket.manualMessage),
  'Tiket WA memiliki 0 kata "dokter" / "kedokteran"'
);

// Auto-detection from notes (for resend-ticket flow)
const resendAutoDetectTicket = buildBookingTicketMessage({
  fullName: 'Ibu Sari',
  slotStart: '2026-12-18T20:30:00+08:00',
  magicToken: 'rp-sari2',
  pinLast4: '7766',
  serviceKey: 'HIPNOTERAPI_PAKET_3',
  sessionFormat: 'ONLINE',
  notes:
    '[LAYANAN:HIPNOTERAPI_PAKET_3|FORMAT:ONLINE|TARIF:1500000] [Sesi ke-3 | Paket 3 Sesi Sudah Lunas] Penguncian tidur tenang',
});
assert(
  !resendAutoDetectTicket.gatewayMessage.includes('1.500.000') &&
    resendAutoDetectTicket.gatewayMessage.includes('Sudah Lunas') &&
    resendAutoDetectTicket.gatewayMessage.includes('Sesi ke-3') &&
    !resendAutoDetectTicket.gatewayMessage.includes('https://'),
  'Resend tiket otomatis mendeteksi sesi paket lunas dari kolom notes (termasuk Hipnoterapi Online)'
);

// Delivery helper with stubbed Fonnte
const deliveryOutcome = await deliverBookingTicketWithFallback({
  admin: null,
  appointmentId: 'appt-test-pkg-2',
  patientId: '11111111-1111-4111-8111-111111111111',
  fullName: 'Bapak Herman',
  whatsapp: '0811443327',
  magicToken: 'rp-existing-herman',
  pinLast4: '3327',
  slotStart: '2026-12-16T10:00:00+08:00',
  serviceKey: 'SINGLE_150K',
  isPackageSession: true,
  packageNote: 'Paket 3 Sesi — Sesi ke-2 (Sudah Lunas)',
  visitNumber: 2,
  sendWaNotification: true,
  deviceCheckFn: async () => ({ status: 'CONNECTED' }),
  sendFn: async ({ message }) => {
    const isClean =
      !message.includes('https://') &&
      !message.includes('/intake/') &&
      !message.includes('150.000') &&
      !message.includes('3327');
    return isClean ? { success: true } : { success: false, error: 'Payload melanggar guardrail' };
  },
});
assert(
  deliveryOutcome.sent === true &&
    deliveryOutcome.status === 'SENT' &&
    deliveryOutcome.manual_wa_fallback_url.startsWith('https://wa.me/62811443327?text='),
  'deliverBookingTicketWithFallback mengirim tiket paket lunas bersih via Fonnte + menyediakan fallback wa.me'
);

// -----------------------------------------------------------------------------
// TEST SUITE 4: VERIFIKASI INTEGRASI UI DI /ADMIN & /ADMIN/PATIENTS/[ID]
// -----------------------------------------------------------------------------
console.log('\n\x1b[36m[TEST SUITE 4] Integrasi Komponen QuickFollowUpBookingModal & Tab Pasien Lama\x1b[0m');

const modalPath = path.resolve(rootDir, 'src/components/admin/QuickFollowUpBookingModal.tsx');
const manualModalPath = path.resolve(rootDir, 'src/components/admin/ManualBookingModal.tsx');
const adminPagePath = path.resolve(rootDir, 'src/app/admin/page.tsx');
const patientDetailPath = path.resolve(rootDir, 'src/app/admin/patients/[id]/page.tsx');

assert(fs.existsSync(modalPath), 'Komponen src/components/admin/QuickFollowUpBookingModal.tsx tersedia');

const modalCode = fs.readFileSync(modalPath, 'utf8');
assert(
  modalCode.includes('Besok') &&
    modalCode.includes('+3 Hari') &&
    modalCode.includes('+4 Hari') &&
    modalCode.includes('+7 Hari') &&
    modalCode.includes('Termasuk Paket 3 Sesi (Sudah Lunas)') &&
    modalCode.includes('Simpan & Buat Jadwal') &&
    modalCode.includes('Kirim Tiket via WA'),
  'QuickFollowUpBookingModal memuat pintasan tanggal WITA, centang paket lunas, dan konfirmasi 1-klik WA'
);

const manualModalCode = fs.readFileSync(manualModalPath, 'utf8');
assert(
  manualModalCode.includes('Pasien Baru') &&
    manualModalCode.includes('Pasien Lama (Tanpa Ketik Ulang)') &&
    manualModalCode.includes('Termasuk Paket 3 Sesi (Sudah Lunas)'),
  'ManualBookingModal memuat 2 tab Pasien Baru | Pasien Lama (Tanpa Ketik Ulang) & opsi paket lunas'
);

const adminPageCode = fs.readFileSync(adminPagePath, 'utf8');
assert(
  adminPageCode.includes('QuickFollowUpBookingModal') &&
    adminPageCode.includes('+ Sesi Lagi') &&
    adminPageCode.includes('Sesi ke-'),
  'Dashboard /admin memasang QuickFollowUpBookingModal, tombol "+ Sesi Lagi", dan badge "Sesi ke-N"'
);

const patientDetailCode = fs.readFileSync(patientDetailPath, 'utf8');
const followUpBtnMatches = patientDetailCode.match(/\+ Jadwal Sesi Berikutnya/g) || [];
assert(
  patientDetailCode.includes('QuickFollowUpBookingModal') && followUpBtnMatches.length >= 2,
  'Halaman /admin/patients/[id] memasang QuickFollowUpBookingModal & 2 tombol "+ Jadwal Sesi Berikutnya" (header & bawah hasil pemeriksaan)'
);

// -----------------------------------------------------------------------------
// REKAPITULASI
// -----------------------------------------------------------------------------
console.log('\n======================================================');
console.log('  HASIL AKHIR TEST GATE: REPEAT PATIENT BOOKING');
console.log(`  Total Pengujian : ${totalTests}`);
console.log(`  \x1b[32mLulus (Pass)    : ${passedTests}\x1b[0m`);
console.log(`  \x1b[31mGagal (Fail)    : ${failedTests}\x1b[0m`);
console.log('======================================================\n');

if (failedTests > 0) {
  console.error('\x1b[31m❌ REPEAT BOOKING GATE GAGAL.\x1b[0m\n');
  process.exit(1);
} else {
  console.log('\x1b[32m✅ REPEAT BOOKING GATE PASSED 100%!\x1b[0m\n');
  process.exit(0);
}
