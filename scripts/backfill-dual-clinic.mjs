/**
 * RUANG PULIH OS V3 — IDEMPOTENT DUAL-CLINIC BACKFILL SCRIPT
 *
 * Memigrasikan seluruh pasien & riwayat produksi eksisting (`patients`, `appointments`,
 * `patient_intakes`, `clinical_protocols`) ke tabel terisolasi V3:
 *   - Totok Saraf & Metabolik -> `ts_patients` + `ts_encounters` (RM-TS-YYYY-NNNN)
 *   - Hipnoterapi Klinis      -> `hp_patients` + `hp_encounters` (RM-HP-YYYY-NNNN)
 *
 * Cara pakai:
 *   npx tsx scripts/backfill-dual-clinic.mjs            # Default: --dry-run (aman, read-only)
 *   npx tsx scripts/backfill-dual-clinic.mjs --dry-run  # Simulasi eksplisit
 *   npx tsx scripts/backfill-dual-clinic.mjs --execute  # Eksekusi backfill idempoten ke Supabase
 *
 * GUARDRAIL:
 * - Tidak pernah menghapus/memodifikasi isi tabel legacy (`patients`, `patient_intakes`, `clinical_protocols`).
 * - Tidak pernah mencetak API key, token, atau kredensial Supabase.
 * - Isolasi mutlak: data Totok Saraf dan Hipnoterapi tidak pernah tercampur.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';
import {
  resolveClinicDomain,
  formatClinicMrn,
  isDualClinicTableMissingError,
  sanitizeWaForDomain,
} from '../src/lib/clinic/dual-clinic.ts';
import {
  extractCleanComplaint,
  isAppointmentCancelled,
} from '../src/lib/appointments/repeat-booking.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function loadEnvFileIfPresent(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf-8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadEnvFileIfPresent(path.join(rootDir, '.env.local'));
loadEnvFileIfPresent(path.join(rootDir, '.env'));

const cliArgs = new Set(process.argv.slice(2));
const isExecuteMode = cliArgs.has('--execute');
const isDryRun = !isExecuteMode || cliArgs.has('--dry-run');

function getWitaYear(isoDate) {
  const d = isoDate ? new Date(isoDate) : new Date();
  if (isNaN(d.getTime())) return new Date().getUTCFullYear();
  const witaDate = new Date(d.getTime() + 8 * 60 * 60 * 1000);
  return witaDate.getUTCFullYear();
}

async function generateNextMrnSafe(supabase, domain, year, dryRunCounters) {
  const key = `${domain}:${year}`;
  if (isDryRun) {
    dryRunCounters[key] = (dryRunCounters[key] || 0) + 1;
    return formatClinicMrn(domain, year, dryRunCounters[key]);
  }

  const { data, error } = await supabase.rpc('generate_clinic_mrn', {
    p_domain: domain,
    p_year: year,
  });

  if (!error && typeof data === 'string' && data.length > 0) {
    return data;
  }

  // Fallback sequence calculation if RPC unavailable
  const table = domain === 'hipnoterapi' ? 'hp_patients' : 'ts_patients';
  const prefix = domain === 'hipnoterapi' ? `RM-HP-${year}-` : `RM-TS-${year}-`;
  const { data: existingRows } = await supabase
    .from(table)
    .select('mrn')
    .like('mrn', `${prefix}%`);

  let maxNum = 0;
  for (const row of existingRows || []) {
    const suffix = String(row.mrn || '').slice(prefix.length);
    const parsed = parseInt(suffix, 10);
    if (Number.isFinite(parsed) && parsed > maxNum) maxNum = parsed;
  }
  return formatClinicMrn(domain, year, maxNum + 1);
}

async function main() {
  console.log('\n==============================================================');
  console.log('  RUANG PULIH OS V3 — BACKFILL DUAL-CLINIC (ts_* vs hp_*)');
  console.log(`  Mode: ${isDryRun ? 'DRY-RUN (Simulasi Aman, Read-Only)' : 'EXECUTE (Migrasi Idempoten)'}`);
  console.log('==============================================================\n');

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    console.error(
      '[ERROR] Environment variable NEXT_PUBLIC_SUPABASE_URL atau SUPABASE_SERVICE_ROLE_KEY belum tersedia di .env.local / environment.'
    );
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1. Pre-flight check: verify V3 tables exist
  const preflight = await supabase.from('ts_patients').select('id').limit(1);
  if (preflight.error && isDualClinicTableMissingError(preflight.error)) {
    console.error(
      '[BLOCKED] Tabel V3 (`ts_patients` / `hp_patients`) belum ditemukan di Supabase.\n' +
        'Silakan jalankan migrasi SQL `supabase/migrations/008_dual_clinic_v3.sql` terlebih dahulu di Supabase SQL Editor.'
    );
    process.exit(1);
  }

  // 2. Load legacy production tables
  const [patientsRes, apptsRes, intakesRes, protocolsRes, existingTsRes, existingHpRes, existingTsEncRes, existingHpEncRes] =
    await Promise.all([
      supabase.from('patients').select('id, full_name, whatsapp, age, address, created_at').order('created_at', { ascending: true }),
      supabase.from('appointments').select('id, patient_id, slot_start, slot_end, package_type, status, notes, clinic_domain, domain_patient_id, created_at').order('slot_start', { ascending: true }),
      supabase.from('patient_intakes').select('*').order('updated_at', { ascending: false }),
      supabase.from('clinical_protocols').select('*').order('created_at', { ascending: false }),
      supabase.from('ts_patients').select('id, mrn, legacy_patient_id, wa_number'),
      supabase.from('hp_patients').select('id, mrn, legacy_patient_id, wa_number'),
      supabase.from('ts_encounters').select('id, ts_patient_id, appointment_id'),
      supabase.from('hp_encounters').select('id, hp_patient_id, appointment_id'),
    ]);

  if (patientsRes.error) {
    console.error('[ERROR] Gagal membaca tabel patients:', patientsRes.error.message);
    process.exit(1);
  }
  if (apptsRes.error) {
    console.error('[ERROR] Gagal membaca tabel appointments:', apptsRes.error.message);
    process.exit(1);
  }

  const patients = patientsRes.data || [];
  const appointments = apptsRes.data || [];
  const intakes = intakesRes.data || [];
  const protocols = protocolsRes.data || [];

  const patientById = new Map(patients.map((p) => [p.id, p]));
  const latestIntakeByLegacyId = new Map();
  for (const row of intakes) {
    if (row.patient_id && !latestIntakeByLegacyId.has(row.patient_id)) {
      latestIntakeByLegacyId.set(row.patient_id, row);
    }
  }
  const latestProtocolByLegacyId = new Map();
  for (const row of protocols) {
    if (row.patient_id && !latestProtocolByLegacyId.has(row.patient_id)) {
      latestProtocolByLegacyId.set(row.patient_id, row);
    }
  }

  // Index existing V3 patients & encounters for strict idempotency
  const tsByLegacy = new Map();
  const tsByWa = new Map();
  for (const row of existingTsRes.data || []) {
    if (row.legacy_patient_id) tsByLegacy.set(row.legacy_patient_id, row);
    if (row.wa_number) tsByWa.set(row.wa_number, row);
  }

  const hpByLegacy = new Map();
  const hpByWa = new Map();
  for (const row of existingHpRes.data || []) {
    if (row.legacy_patient_id) hpByLegacy.set(row.legacy_patient_id, row);
    if (row.wa_number) hpByWa.set(row.wa_number, row);
  }

  const existingTsEncByAppt = new Set(
    (existingTsEncRes.data || []).map((e) => e.appointment_id).filter(Boolean)
  );
  const existingHpEncByAppt = new Set(
    (existingHpEncRes.data || []).map((e) => e.appointment_id).filter(Boolean)
  );

  // Track which domains each legacy patient belongs to based on appointments
  const patientDomainsMap = new Map();
  const apptsByDomain = { totok_saraf: [], hipnoterapi: [] };

  for (const appt of appointments) {
    const domain =
      appt.clinic_domain === 'totok_saraf' || appt.clinic_domain === 'hipnoterapi'
        ? appt.clinic_domain
        : resolveClinicDomain({
            serviceType: appt.package_type,
            notes: appt.notes,
            slotStart: appt.slot_start,
          });
    apptsByDomain[domain].push({ ...appt, resolved_domain: domain });

    if (appt.patient_id) {
      if (!patientDomainsMap.has(appt.patient_id)) {
        patientDomainsMap.set(appt.patient_id, new Set());
      }
      patientDomainsMap.get(appt.patient_id).add(domain);
    }
  }

  // Patients with zero appointments default safely to totok_saraf
  for (const pt of patients) {
    if (!patientDomainsMap.has(pt.id)) {
      patientDomainsMap.set(pt.id, new Set(['totok_saraf']));
    }
  }

  const stats = {
    legacyPatients: patients.length,
    legacyAppointments: appointments.length,
    tsPatientsCreated: 0,
    tsPatientsReused: 0,
    hpPatientsCreated: 0,
    hpPatientsReused: 0,
    appointmentsUpdated: 0,
    tsEncountersCreated: 0,
    tsEncountersSkipped: 0,
    hpEncountersCreated: 0,
    hpEncountersSkipped: 0,
  };

  const dryRunCounters = {};

  // 3. Upsert domain patients (strictly isolated)
  for (const pt of patients) {
    const domains = patientDomainsMap.get(pt.id) || new Set(['totok_saraf']);
    const normalizedWa = sanitizeWaForDomain(pt.whatsapp);
    const year = getWitaYear(pt.created_at);
    const intake = latestIntakeByLegacyId.get(pt.id) || null;

    if (domains.has('totok_saraf')) {
      const existing = tsByLegacy.get(pt.id) || tsByWa.get(normalizedWa);
      if (existing) {
        stats.tsPatientsReused++;
      } else {
        const mrn = await generateNextMrnSafe(supabase, 'totok_saraf', year, dryRunCounters);
        const tsRecord = {
          mrn,
          legacy_patient_id: pt.id,
          full_name: pt.full_name,
          wa_number: normalizedWa,
          age: pt.age ?? null,
          gender: null,
          occupation_posture: pt.address || null,
          allergies_json: [],
          medical_history_json: intake?.atm_timeline_json || {},
          active_medications_json: Array.isArray(intake?.medications_json)
            ? intake.medications_json
            : [],
        };

        if (isDryRun) {
          const fakeRow = { id: `dry-ts-${pt.id}`, mrn, legacy_patient_id: pt.id, wa_number: normalizedWa };
          tsByLegacy.set(pt.id, fakeRow);
          tsByWa.set(normalizedWa, fakeRow);
          stats.tsPatientsCreated++;
        } else {
          const { data: inserted, error } = await supabase
            .from('ts_patients')
            .insert(tsRecord)
            .select('id, mrn, legacy_patient_id, wa_number')
            .single();
          if (error) {
            console.warn(`[WARN] Gagal insert ts_patients (${pt.full_name}):`, error.message);
          } else if (inserted) {
            tsByLegacy.set(pt.id, inserted);
            tsByWa.set(normalizedWa, inserted);
            stats.tsPatientsCreated++;
          }
        }
      }
    }

    if (domains.has('hipnoterapi')) {
      const existing = hpByLegacy.get(pt.id) || hpByWa.get(normalizedWa);
      if (existing) {
        stats.hpPatientsReused++;
      } else {
        const mrn = await generateNextMrnSafe(supabase, 'hipnoterapi', year, dryRunCounters);
        // STRICT ISOLATION: only copy basic identity (full_name, wa_number, age) — NEVER copy TS medical history
        const hpRecord = {
          mrn,
          legacy_patient_id: pt.id,
          full_name: pt.full_name,
          wa_number: normalizedWa,
          age: pt.age ?? null,
          gender: null,
          life_role_occupation: null,
          vakog_dominant: null,
          safe_place_description: null,
          value_preference: null,
          psychiatric_meds_notes: null,
        };

        if (isDryRun) {
          const fakeRow = { id: `dry-hp-${pt.id}`, mrn, legacy_patient_id: pt.id, wa_number: normalizedWa };
          hpByLegacy.set(pt.id, fakeRow);
          hpByWa.set(normalizedWa, fakeRow);
          stats.hpPatientsCreated++;
        } else {
          const { data: inserted, error } = await supabase
            .from('hp_patients')
            .insert(hpRecord)
            .select('id, mrn, legacy_patient_id, wa_number')
            .single();
          if (error) {
            console.warn(`[WARN] Gagal insert hp_patients (${pt.full_name}):`, error.message);
          } else if (inserted) {
            hpByLegacy.set(pt.id, inserted);
            hpByWa.set(normalizedWa, inserted);
            stats.hpPatientsCreated++;
          }
        }
      }
    }
  }

  // 4. Sync appointments (clinic_domain + domain_patient_id) & backfill domain encounters
  const visitCounterByDomainPatient = new Map();

  for (const domain of ['totok_saraf', 'hipnoterapi']) {
    const list = apptsByDomain[domain];
    for (const appt of list) {
      const pt = patientById.get(appt.patient_id);
      if (!pt) continue;
      const normalizedWa = sanitizeWaForDomain(pt.whatsapp);
      const domainPatient =
        domain === 'hipnoterapi'
          ? hpByLegacy.get(pt.id) || hpByWa.get(normalizedWa)
          : tsByLegacy.get(pt.id) || tsByWa.get(normalizedWa);

      if (!domainPatient) continue;

      const needsApptUpdate =
        appt.clinic_domain !== domain || appt.domain_patient_id !== domainPatient.id;
      if (needsApptUpdate) {
        stats.appointmentsUpdated++;
        if (!isDryRun) {
          await supabase
            .from('appointments')
            .update({
              clinic_domain: domain,
              domain_patient_id: domainPatient.id,
            })
            .eq('id', appt.id);
        }
      }

      if (isAppointmentCancelled(appt)) continue;

      const counterKey = `${domain}:${domainPatient.id}`;
      const visitNumber = (visitCounterByDomainPatient.get(counterKey) || 0) + 1;
      visitCounterByDomainPatient.set(counterKey, visitNumber);

      const cleanComplaint = extractCleanComplaint({ appointmentNotes: appt.notes });
      const intake = latestIntakeByLegacyId.get(pt.id) || null;
      const protocol = latestProtocolByLegacyId.get(pt.id) || null;
      const encounterStatus = appt.status === 'COMPLETED' ? 'SIGNED_LOCKED' : 'DRAFT';
      const signedAt = appt.status === 'COMPLETED' ? appt.slot_end || appt.slot_start : null;

      if (domain === 'totok_saraf') {
        if (existingTsEncByAppt.has(appt.id)) {
          stats.tsEncountersSkipped++;
          continue;
        }
        stats.tsEncountersCreated++;
        if (!isDryRun) {
          const vitals = (intake?.practitioner_vitals_json && typeof intake.practitioner_vitals_json === 'object')
            ? intake.practitioner_vitals_json
            : {};
          await supabase.from('ts_encounters').insert({
            ts_patient_id: domainPatient.id,
            appointment_id: appt.id,
            visit_number: visitNumber,
            encounter_date: appt.slot_start,
            status: encounterStatus,
            subjective_json: {
              chief_complaint: cleanComplaint || 'Asesmen Totok Saraf',
              somatic_pain_map: intake?.somatic_pain_map || {},
              voice_transcript: intake?.voice_transcript || null,
            },
            objective_json: vitals,
            safety_screening_json: {
              has_red_flag: Boolean(intake?.has_red_flag),
              red_flag_checklist: intake?.red_flag_checklist || [],
              medications: intake?.medications_json || [],
            },
            lifestyle_json: intake?.lifestyle_json || {},
            ai_reasoning_json: protocol?.agent_outputs_json || {},
            ai_protocol_json: protocol?.final_protocol_json || {},
            practitioner_execution_notes: intake?.practitioner_notes || null,
            post_session_vas: null,
            signed_at: signedAt,
          });
        }
      } else {
        if (existingHpEncByAppt.has(appt.id)) {
          stats.hpEncountersSkipped++;
          continue;
        }
        stats.hpEncountersCreated++;
        if (!isDryRun) {
          await supabase.from('hp_encounters').insert({
            hp_patient_id: domainPatient.id,
            appointment_id: appt.id,
            visit_number: visitNumber,
            encounter_date: appt.slot_start,
            status: encounterStatus,
            client_intake_json: {
              verbatim_complaint: cleanComplaint || 'Asesmen Hipnoterapi Klinis',
              legacy_mindbody: intake?.autonomic_mindbody_json || {},
            },
            mind_profile_json: {},
            safety_screening_json: {
              has_red_flag: Boolean(intake?.has_red_flag),
            },
            ai_formulation_json: protocol?.agent_outputs_json || {},
            ai_script_protocol_json: protocol?.final_protocol_json || {},
            session_response_notes: intake?.practitioner_notes || null,
            suds_post: null,
            anchor_cue_established: null,
            signed_at: signedAt,
          });
        }
      }
    }
  }

  console.log('Ringkasan Backfill Dual-Clinic:');
  console.log(`  - Pasien legacy terbaca             : ${stats.legacyPatients}`);
  console.log(`  - Appointments legacy terbaca       : ${stats.legacyAppointments}`);
  console.log(`  - ts_patients baru / sudah ada      : +${stats.tsPatientsCreated} / ${stats.tsPatientsReused}`);
  console.log(`  - hp_patients baru / sudah ada      : +${stats.hpPatientsCreated} / ${stats.hpPatientsReused}`);
  console.log(`  - appointments ditautkan ke domain  : ${stats.appointmentsUpdated}`);
  console.log(`  - ts_encounters baru / skip         : +${stats.tsEncountersCreated} / ${stats.tsEncountersSkipped}`);
  console.log(`  - hp_encounters baru / skip         : +${stats.hpEncountersCreated} / ${stats.hpEncountersSkipped}`);

  if (isDryRun) {
    console.log('\n[DRY-RUN SELESAI] Tidak ada perubahan yang ditulis ke Supabase.');
    console.log('Jalankan ulang dengan flag `--execute` untuk menerapkan backfill:');
    console.log('  npx tsx scripts/backfill-dual-clinic.mjs --execute\n');
  } else {
    console.log('\n[EXECUTE SELESAI] Backfill dual-clinic selesai secara idempoten.\n');
  }
}

main().catch((err) => {
  console.error('[FATAL] Backfill gagal:', err?.message || err);
  process.exit(1);
});
