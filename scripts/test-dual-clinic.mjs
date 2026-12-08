/**
 * RUANG PULIH OS V3 — TEST GATE: FASE A DUAL-CLINIC ISOLATION (ts_* vs hp_*)
 *
 * Verifikasi:
 * 1. Isolasi mutlak `resolveClinicDomain` & generator MRN (`RM-TS-` vs `RM-HP-`).
 * 2. `ensureDomainPatient`: pembuatan profil terpisah per domain, anti-duplikat, & fallback aman saat migrasi 008 belum dijalankan.
 * 3. `crossReferPatient` & `buildIsolatedReferralIdentityPayload`: HANYA menyalin Nama, WA, Usia, Gender — 0 catatan medis/trauma lintas domain.
 * 4. Validasi statis `supabase/migrations/008_dual_clinic_v3.sql` (idempoten, RLS, anti-DROP/TRUNCATE tabel lama).
 * 5. Kepatuhan klinis (0 "dokter", 0 "sembuh 100%"/"sembuh total") & kelengkapan artefak V3.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  resolveClinicDomain,
  formatClinicMrn,
  ensureDomainPatient,
  crossReferPatient,
  buildIsolatedReferralIdentityPayload,
  isDualClinicTableMissingError,
  syncAppointmentToDualClinic,
  ISOLATED_REFERRAL_ALLOWED_FIELDS,
} from '../src/lib/clinic/dual-clinic.ts';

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

/**
 * Lightweight in-memory Supabase Admin Mock for deterministic dual-clinic testing.
 */
function createMockDualClinicAdmin({ missingV3Tables = false } = {}) {
  const db = {
    ts_patients: [],
    hp_patients: [],
    clinic_cross_referrals: [],
    appointments: [
      {
        id: 'appt-mock-1',
        patient_id: 'legacy-pt-1',
        clinic_domain: null,
        domain_patient_id: null,
      },
    ],
  };
  const seq = { totok_saraf: 0, hipnoterapi: 0 };
  const lastInsertedPayloads = { ts_patients: [], hp_patients: [], clinic_cross_referrals: [] };

  const missingError = {
    code: '42P01',
    message: 'relation "public.ts_patients" does not exist',
  };

  function isV3Table(table) {
    return (
      table === 'ts_patients' ||
      table === 'hp_patients' ||
      table === 'ts_encounters' ||
      table === 'hp_encounters' ||
      table === 'clinic_cross_referrals'
    );
  }

  return {
    db,
    lastInsertedPayloads,
    async rpc(fnName, args) {
      if (missingV3Tables) return { data: null, error: missingError };
      if (fnName === 'generate_clinic_mrn') {
        const domain = args.p_domain;
        const year = args.p_year || 2026;
        seq[domain] = (seq[domain] || 0) + 1;
        return { data: formatClinicMrn(domain, year, seq[domain]), error: null };
      }
      return { data: null, error: { message: 'Unknown RPC' } };
    },
    from(table) {
      let mode = 'select';
      let insertData = null;
      let updateData = null;
      const filters = [];

      const execute = async () => {
        if (missingV3Tables && isV3Table(table)) {
          return { data: null, error: missingError };
        }
        const rows = db[table] || [];

        if (mode === 'insert') {
          const item = {
            id: `${table}-id-${rows.length + 1}`,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            ...insertData,
          };
          rows.push(item);
          if (lastInsertedPayloads[table]) {
            lastInsertedPayloads[table].push({ ...insertData });
          }
          return { data: item, error: null };
        }

        const matched = rows.filter((row) =>
          filters.every((f) => {
            if (f.op === 'eq') return row[f.col] === f.val;
            if (f.op === 'in') return Array.isArray(f.val) && f.val.includes(row[f.col]);
            if (f.op === 'like') {
              const prefix = String(f.val).replace(/%$/, '');
              return String(row[f.col] || '').startsWith(prefix);
            }
            return true;
          })
        );

        if (mode === 'update') {
          for (const row of matched) {
            Object.assign(row, updateData);
          }
          return { data: matched, error: null };
        }

        return { data: matched, error: null };
      };

      const chain = {
        select() {
          return chain;
        },
        insert(payload) {
          mode = 'insert';
          insertData = payload;
          return chain;
        },
        update(payload) {
          mode = 'update';
          updateData = payload;
          return chain;
        },
        eq(col, val) {
          filters.push({ op: 'eq', col, val });
          return chain;
        },
        in(col, val) {
          filters.push({ op: 'in', col, val });
          return chain;
        },
        like(col, val) {
          filters.push({ op: 'like', col, val });
          return chain;
        },
        order() {
          return chain;
        },
        limit() {
          return chain;
        },
        async single() {
          const res = await execute();
          if (res.error) return res;
          return { data: Array.isArray(res.data) ? res.data[0] || null : res.data, error: null };
        },
        async maybeSingle() {
          const res = await execute();
          if (res.error) return res;
          return { data: Array.isArray(res.data) ? res.data[0] || null : res.data, error: null };
        },
        then(resolve, reject) {
          return execute().then(resolve, reject);
        },
      };

      return chain;
    },
  };
}

async function runTests() {
  console.log('\n==============================================================');
  console.log('  RUANG PULIH OS V3 — TEST GATE: DUAL-CLINIC ISOLATION FASE A');
  console.log('==============================================================\n');

  // ---------------------------------------------------------------------------
  // TEST SUITE 1: RESOLVE CLINIC DOMAIN & MRN FORMATTING
  // ---------------------------------------------------------------------------
  console.log('\x1b[36m[TEST SUITE 1] resolveClinicDomain & Generator MRN (RM-TS vs RM-HP)\x1b[0m');

  assert(
    resolveClinicDomain('SINGLE_150K') === 'totok_saraf',
    'Service SINGLE_150K diarahkan ke domain totok_saraf'
  );
  assert(
    resolveClinicDomain('PACKAGE_3X_400K') === 'totok_saraf',
    'Service PACKAGE_3X_400K diarahkan ke domain totok_saraf'
  );
  assert(
    resolveClinicDomain('HIPNOTERAPI_KONSULTASI') === 'hipnoterapi',
    'Service HIPNOTERAPI_KONSULTASI diarahkan ke domain hipnoterapi'
  );
  assert(
    resolveClinicDomain('HIPNOTERAPI_LENGKAP') === 'hipnoterapi',
    'Service HIPNOTERAPI_LENGKAP diarahkan ke domain hipnoterapi'
  );
  assert(
    resolveClinicDomain('HIPNOTERAPI_PAKET_3') === 'hipnoterapi',
    'Service HIPNOTERAPI_PAKET_3 diarahkan ke domain hipnoterapi'
  );
  assert(
    resolveClinicDomain({
      packageType: 'SINGLE_150K',
      notes: '[LAYANAN:HIPNOTERAPI_LENGKAP|FORMAT:ONLINE|TARIF:600000] Keluhan cemas',
      slotStart: '2026-12-10T12:30:00+08:00',
    }) === 'hipnoterapi',
    'Tag layanan di notes & jam slot 12:30 WITA terdeteksi sebagai hipnoterapi'
  );
  assert(
    resolveClinicDomain({
      packageType: 'SINGLE_150K',
      notes: 'Nyeri bahu kanan & kesemutan jari',
      slotStart: '2026-12-10T10:00:00+08:00',
    }) === 'totok_saraf',
    'Slot 10:00 WITA tanpa kata hipnoterapi terdeteksi sebagai totok_saraf'
  );

  const mrnTs = formatClinicMrn('totok_saraf', 2026, 1);
  const mrnHp = formatClinicMrn('hipnoterapi', 2026, 27);
  assert(mrnTs === 'RM-TS-2026-0001', `Format MRN Totok Saraf tepat (${mrnTs})`);
  assert(mrnHp === 'RM-HP-2026-0027', `Format MRN Hipnoterapi tepat (${mrnHp})`);
  assert(mrnTs !== mrnHp && !mrnTs.includes('HP') && !mrnHp.includes('TS'), 'Prefix MRN TS dan HP terisolasi mutlak');

  // ---------------------------------------------------------------------------
  // TEST SUITE 2: ENSURE DOMAIN PATIENT & FALLBACK SAFETY
  // ---------------------------------------------------------------------------
  console.log('\n\x1b[36m[TEST SUITE 2] ensureDomainPatient, Anti-Duplikat & Fallback Migrasi\x1b[0m');

  const mockAdmin = createMockDualClinicAdmin();

  const tsCreated = await ensureDomainPatient(mockAdmin, {
    domain: 'totok_saraf',
    legacyPatientId: 'legacy-pt-1',
    fullName: 'Bapak Arman',
    waNumber: '0812-3456-7890',
    age: 46,
    gender: 'L',
  });
  assert(
    tsCreated.ready && tsCreated.created && tsCreated.patient?.mrn === 'RM-TS-2026-0001',
    'Booking pertama Totok Saraf membuat ts_patients dengan RM-TS-2026-0001'
  );
  assert(
    tsCreated.patient?.wa_number === '6281234567890',
    'Nomor WA otomatis dinormalisasi ke 628... pada ts_patients'
  );

  const tsRepeat = await ensureDomainPatient(mockAdmin, {
    domain: 'totok_saraf',
    legacyPatientId: 'legacy-pt-1',
    fullName: 'Bapak Arman',
    waNumber: '+6281234567890',
    age: 46,
  });
  assert(
    tsRepeat.ready && !tsRepeat.created && tsRepeat.patient?.id === tsCreated.patient?.id,
    'Repeat booking Totok Saraf me-reuse profil ts_patients eksisting (0 duplikat)'
  );
  assert(mockAdmin.db.ts_patients.length === 1, 'Jumlah baris ts_patients tetap 1 setelah repeat booking');
  assert(mockAdmin.db.hp_patients.length === 0, 'Tabel hp_patients tetap kosong (0 kebocoran dari Totok Saraf)');

  // Sync appointment helper test
  const syncRes = await syncAppointmentToDualClinic(mockAdmin, {
    appointmentId: 'appt-mock-1',
    legacyPatientId: 'legacy-pt-1',
    fullName: 'Bapak Arman',
    waNumber: '081234567890',
    age: 46,
    serviceKey: 'SINGLE_150K',
    packageType: 'SINGLE_150K',
    notes: 'Nyeri pinggang bawah',
    slotStart: '2026-12-10T10:00:00+08:00',
  });
  assert(
    syncRes.clinicDomain === 'totok_saraf' &&
      syncRes.mrn === 'RM-TS-2026-0001' &&
      mockAdmin.db.appointments[0].clinic_domain === 'totok_saraf' &&
      mockAdmin.db.appointments[0].domain_patient_id === tsCreated.patient?.id,
    'syncAppointmentToDualClinic menandai appointments.clinic_domain & domain_patient_id otomatis'
  );

  // Graceful fallback test when migration 008 is NOT yet applied
  const missingAdmin = createMockDualClinicAdmin({ missingV3Tables: true });
  const fallbackRes = await ensureDomainPatient(missingAdmin, {
    domain: 'hipnoterapi',
    legacyPatientId: 'legacy-pt-2',
    fullName: 'Ibu Nita',
    waNumber: '085211223344',
    age: 34,
  });
  assert(
    fallbackRes.ready === false && fallbackRes.migrationRequired === true && fallbackRes.patient === null,
    'Fallback aman tanpa crash/500 ketika tabel migrasi 008 belum ada di Supabase'
  );
  assert(
    isDualClinicTableMissingError({ code: 'PGRST205', message: 'Could not find the table public.hp_patients in schema cache' }),
    'isDualClinicTableMissingError mendeteksi error PostgREST PGRST205 / schema cache'
  );

  // ---------------------------------------------------------------------------
  // TEST SUITE 3: CROSS-REFERRAL ISOLATION (ZERO MEDICAL/TRAUMA LEAK)
  // ---------------------------------------------------------------------------
  console.log('\n\x1b[36m[TEST SUITE 3] Isolasi Mutlak crossReferPatient (0 Catatan Medis/Trauma Tersalin)\x1b[0m');

  // Inject sensitive clinical & trauma fields onto a mock source patient record
  const dirtySourcePatient = {
    id: 'hp-secret-1',
    mrn: 'RM-HP-2026-0001',
    legacy_patient_id: 'legacy-secret-1',
    full_name: 'Ibu Rahma',
    wa_number: '6281355667788',
    age: 38,
    gender: 'P',
    vakog_dominant: 'KINESTETIK',
    safe_place_description: 'Pantai tenang saat matahari terbit bersama nenek',
    value_preference: 'ISLAMI_DOA',
    psychiatric_meds_notes: 'Alprazolam 0.25mg PRN',
    trauma_notes: 'Trauma masa kecil sangat rahasia',
    allergies_json: ['NSAID'],
    medical_history_json: { operasi: 'Appendektomi 2018' },
    active_medications_json: ['Amlodipine 5mg'],
    client_intake_json: { verbatim_complaint: 'Serangan panik malam hari' },
    ai_script_protocol_json: { full_script: 'Induksi relaksasi...' },
  };

  const isolatedPayload = buildIsolatedReferralIdentityPayload(dirtySourcePatient);
  const isolatedKeys = Object.keys(isolatedPayload);
  const forbiddenFields = [
    'vakog_dominant',
    'safe_place_description',
    'value_preference',
    'psychiatric_meds_notes',
    'trauma_notes',
    'allergies_json',
    'medical_history_json',
    'active_medications_json',
    'client_intake_json',
    'ai_script_protocol_json',
    'subjective_json',
    'objective_json',
  ];

  assert(
    isolatedPayload.full_name === 'Ibu Rahma' &&
      isolatedPayload.wa_number === '6281355667788' &&
      isolatedPayload.age === 38 &&
      isolatedPayload.gender === 'P',
    'buildIsolatedReferralIdentityPayload mempertahankan HANYA Nama, WA, Usia, Gender'
  );
  assert(
    forbiddenFields.every((field) => !(field in isolatedPayload)) && isolatedKeys.length === 5,
    'buildIsolatedReferralIdentityPayload memblokir 100% field medis, VAKOG, safe place, & trauma'
  );

  // Full end-to-end mock crossReferPatient from Hipnoterapi -> Totok Saraf
  const isoAdmin = createMockDualClinicAdmin();
  isoAdmin.db.hp_patients.push(dirtySourcePatient);

  const sameDomainBlocked = await crossReferPatient(isoAdmin, {
    fromDomain: 'hipnoterapi',
    fromPatientId: 'hp-secret-1',
    toDomain: 'hipnoterapi',
    referralReason: 'Invalid test',
  });
  assert(sameDomainBlocked.success === false, 'crossReferPatient menolak rujukan ke domain yang sama');

  const refOutcome = await crossReferPatient(isoAdmin, {
    fromDomain: 'hipnoterapi',
    fromPatientId: 'hp-secret-1',
    toDomain: 'totok_saraf',
    referralReason: 'Klien meminta terapi fisik nyeri bahu terpisah',
  });
  assert(
    refOutcome.success === true &&
      refOutcome.targetPatient?.mrn === 'RM-TS-2026-0001' &&
      refOutcome.createdNewTargetProfile === true,
    'crossReferPatient berhasil membuat profil tujuan RM-TS baru di ts_patients'
  );

  const insertedTsPayload = isoAdmin.lastInsertedPayloads.ts_patients[0] || {};
  assert(
    forbiddenFields.every((field) => !(field in insertedTsPayload)),
    'Payload INSERT ts_patients hasil rujukan 100% bersih dari data trauma/VAKOG/safe place/obat psikiatri'
  );
  assert(
    isoAdmin.db.clinic_cross_referrals.length === 1 &&
      isoAdmin.db.clinic_cross_referrals[0].from_domain === 'hipnoterapi' &&
      isoAdmin.db.clinic_cross_referrals[0].to_domain === 'totok_saraf',
    'Jejak audit rujukan tercatat rapi di tabel clinic_cross_referrals'
  );
  assert(
    JSON.stringify(ISOLATED_REFERRAL_ALLOWED_FIELDS) ===
      JSON.stringify(['full_name', 'wa_number', 'age', 'gender']),
    'Konstanta ISOLATED_REFERRAL_ALLOWED_FIELDS tepat: full_name, wa_number, age, gender'
  );

  // ---------------------------------------------------------------------------
  // TEST SUITE 4: MIGRATION SQL 008 IDEMPOTENCY & ZERO DATA LOSS
  // ---------------------------------------------------------------------------
  console.log('\n\x1b[36m[TEST SUITE 4] Validasi Migrasi SQL 008_dual_clinic_v3.sql & Kepatuhan Klinis\x1b[0m');

  const migrationPath = path.join(rootDir, 'supabase', 'migrations', '008_dual_clinic_v3.sql');
  assert(fs.existsSync(migrationPath), 'File migrasi supabase/migrations/008_dual_clinic_v3.sql tersedia');

  const sql = fs.readFileSync(migrationPath, 'utf-8');
  assert(
    sql.includes('CREATE TABLE IF NOT EXISTS ts_patients') &&
      sql.includes('CREATE TABLE IF NOT EXISTS ts_encounters') &&
      sql.includes('CREATE TABLE IF NOT EXISTS hp_patients') &&
      sql.includes('CREATE TABLE IF NOT EXISTS hp_encounters') &&
      sql.includes('CREATE TABLE IF NOT EXISTS clinic_cross_referrals') &&
      sql.includes('CREATE TABLE IF NOT EXISTS clinic_mrn_sequences'),
    'Seluruh 6 tabel V3 dibuat secara idempoten (CREATE TABLE IF NOT EXISTS)'
  );
  assert(
    sql.includes('ALTER TABLE appointments ADD COLUMN IF NOT EXISTS clinic_domain') &&
      sql.includes('ALTER TABLE appointments ADD COLUMN IF NOT EXISTS domain_patient_id'),
    'Kolom opsional clinic_domain & domain_patient_id ditambahkan idempoten ke appointments'
  );
  assert(
    sql.includes('CREATE OR REPLACE FUNCTION generate_clinic_mrn') &&
      sql.includes("v_prefix := 'RM-TS'") &&
      sql.includes("v_prefix := 'RM-HP'"),
    'Fungsi SQL atomik generate_clinic_mrn (RM-TS & RM-HP) tersedia'
  );
  assert(
    sql.includes('ALTER TABLE ts_patients ENABLE ROW LEVEL SECURITY') &&
      sql.includes('ALTER TABLE ts_encounters ENABLE ROW LEVEL SECURITY') &&
      sql.includes('ALTER TABLE hp_patients ENABLE ROW LEVEL SECURITY') &&
      sql.includes('ALTER TABLE hp_encounters ENABLE ROW LEVEL SECURITY') &&
      sql.includes('ALTER TABLE clinic_cross_referrals ENABLE ROW LEVEL SECURITY') &&
      sql.includes('FROM anon;'),
    'RLS ketat diaktifkan di semua tabel V3 & akses anon dicabut (REVOKE FROM anon)'
  );
  assert(
    !/DROP\s+TABLE/i.test(sql) && !/TRUNCATE\s+/i.test(sql) && !/DELETE\s+FROM/i.test(sql),
    'ZERO DATA LOSS: Migrasi SQL bebas dari DROP TABLE, TRUNCATE, atau DELETE FROM'
  );

  // Verify V3 artifacts & clinical compliance across all new files
  const filesToCheckCompliance = [
    'PRD_V3_DUAL_CLINIC.md',
    'TASKS_V3.md',
    'supabase/migrations/008_dual_clinic_v3.sql',
    'scripts/backfill-dual-clinic.mjs',
    'src/lib/clinic/dual-clinic.ts',
    'src/app/api/admin/clinic/patients/route.ts',
    'src/app/api/admin/clinic/refer/route.ts',
    'src/components/admin/ClinicPatientDirectory.tsx',
    'src/app/admin/page.tsx',
  ];

  for (const relPath of filesToCheckCompliance) {
    const absPath = path.join(rootDir, relPath);
    assert(fs.existsSync(absPath), `File V3 tersedia: ${relPath}`);
  }

  // Clinical compliance check on runtime code & UI files (exclude PRD policy text describing forbidden phrases)
  const runtimeCodeFiles = [
    'src/lib/clinic/dual-clinic.ts',
    'src/app/api/admin/clinic/patients/route.ts',
    'src/app/api/admin/clinic/refer/route.ts',
    'src/components/admin/ClinicPatientDirectory.tsx',
    'src/app/admin/page.tsx',
    'scripts/backfill-dual-clinic.mjs',
  ];
  const combinedRuntime = runtimeCodeFiles
    .map((f) => fs.readFileSync(path.join(rootDir, f), 'utf-8'))
    .join('\n');

  assert(!/\bdokter\b/i.test(combinedRuntime), 'Kepatuhan Klinis: 0 kata "dokter" pada kode runtime V3');
  assert(
    !/sembuh\s*100%|sembuh\s*total/i.test(combinedRuntime),
    'Kepatuhan Klinis: 0 klaim "sembuh 100%" atau "sembuh total" pada kode runtime V3'
  );

  const adminPageSrc = fs.readFileSync(path.join(rootDir, 'src/app/admin/page.tsx'), 'utf-8');
  assert(
    adminPageSrc.includes('Klinik Totok Saraf') &&
      adminPageSrc.includes('Klinik Hipnoterapi') &&
      adminPageSrc.includes('Semua Hari Ini') &&
      adminPageSrc.includes('ClinicPatientDirectory'),
    'UI /admin memuat Workspace Switcher (Totok Saraf, Hipnoterapi, Semua Hari Ini) & Database Pasien'
  );

  const backfillSrc = fs.readFileSync(path.join(rootDir, 'scripts/backfill-dual-clinic.mjs'), 'utf-8');
  assert(
    backfillSrc.includes('--dry-run') && backfillSrc.includes('--execute'),
    'Skrip backfill-dual-clinic.mjs mendukung mode --dry-run (default) dan --execute'
  );

  // Summary
  console.log('\n==============================================================');
  console.log(`  HASIL TEST DUAL-CLINIC: ${passedTests}/${totalTests} PASS (${failedTests} FAIL)`);
  console.log('==============================================================\n');

  if (failedTests > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('[FATAL TEST ERROR]', err);
  process.exit(1);
});
