/**
 * RUANG PULIH OS — TEST GATE: AUDIT OVERHAUL (FASE 1, 2 & 3)
 * Verifies:
 * 1. NO_SHOW exclusion from visit counts & sequence maps ("pasien tidak datang jangan dihitung pernah datang").
 * 2. Patient session HMAC 30-day TTL expiry & cookie verification.
 * 3. Totok Saraf safety graph: no coumarin/cinnamon for Pengencer Darah, pregnancy contraindications,
 *    multi-comorbidity herbal & Makassar meal adaptation, and neutral region default.
 * 4. Portal V3 isolation & Fonnte Free zero-URL post-session WA summary.
 * 5. Database cleanup route & modal existence + safety migration 009 integrity.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeAppointmentVisitSequenceMap,
  enrichPatientsWithVisitStats,
  isAppointmentCancelled,
  isAppointmentNonVisited,
} from '../src/lib/appointments/repeat-booking.ts';
import { verifyPatientSession, signPatientSession } from '../src/lib/patient/auth.ts';
import { buildTotokGroundedBrief } from '../src/lib/ai/v3/totok-knowledge.ts';
import { buildHypnoGroundedBrief } from '../src/lib/ai/v3/hypno-knowledge.ts';
import {
  runTotokStage1Reasoning,
  runTotokStage2Protocol,
} from '../src/lib/ai/v3/staged-engine.ts';
import { buildPostSessionWaSummary, mapV3EncounterToPortalData } from '../src/lib/clinic/portal-v3.ts';
import { humanizeClinicalObject } from '../src/lib/ai/v3/plain-language.ts';

const root = process.cwd();

console.log('\n======================================================');
console.log('  RUANG PULIH OS — TEST GATE: AUDIT OVERHAUL (F1-F3)');
console.log('======================================================\n');

// 1. NO_SHOW & CANCELLED visit count exclusion
{
  assert.equal(isAppointmentCancelled({ status: 'NO_SHOW', notes: null }), false);
  assert.equal(isAppointmentNonVisited({ status: 'NO_SHOW', notes: null }), true);
  assert.equal(isAppointmentNonVisited({ status: 'CANCELLED', notes: null }), true);
  assert.equal(
    isAppointmentNonVisited({ status: 'RESCHEDULED', notes: '[DIBATALKAN] batal' }),
    true
  );
  assert.equal(isAppointmentNonVisited({ status: 'COMPLETED', notes: null }), false);

  const mockPatients = [
    {
      id: 'p1',
      full_name: 'Ibu Aminah',
      whatsapp: '6281234567890',
      age: 45,
      address: 'Makassar',
      magic_token: 'rp-aminah1',
      pin_last4: '7890',
      created_at: '2026-12-01T00:00:00Z',
    },
  ];
  const mockAppts = [
    {
      id: 'a-noshow',
      patient_id: 'p1',
      slot_start: '2026-12-02T10:00:00+08:00',
      slot_end: '2026-12-02T11:00:00+08:00',
      package_type: 'SINGLE_150K',
      status: 'NO_SHOW',
      notes: 'Pinggang',
      created_at: '2026-12-01T00:00:00Z',
    },
    {
      id: 'a-cancel',
      patient_id: 'p1',
      slot_start: '2026-12-03T10:00:00+08:00',
      slot_end: '2026-12-03T11:00:00+08:00',
      package_type: 'SINGLE_150K',
      status: 'CANCELLED',
      notes: 'Pinggang',
      created_at: '2026-12-02T00:00:00Z',
    },
    {
      id: 'a-attended',
      patient_id: 'p1',
      slot_start: '2026-12-05T10:00:00+08:00',
      slot_end: '2026-12-05T11:00:00+08:00',
      package_type: 'SINGLE_150K',
      status: 'COMPLETED',
      notes: 'Pinggang',
      created_at: '2026-12-04T00:00:00Z',
    },
  ];

  const enriched = enrichPatientsWithVisitStats(mockPatients, mockAppts, []);
  assert.equal(enriched[0].visit_count, 1, 'visit_count MUST exclude NO_SHOW and CANCELLED');

  const seqMap = computeAppointmentVisitSequenceMap(mockAppts);
  assert.equal(seqMap['a-noshow'], undefined, 'NO_SHOW must not receive Sesi ke-N');
  assert.equal(seqMap['a-cancel'], undefined, 'CANCELLED must not receive Sesi ke-N');
  assert.equal(seqMap['a-attended']?.visitNumber, 1, 'Attended appointment starts at Sesi ke-1');
  console.log('  ✔ PASS: NO_SHOW & CANCELLED exclusion from visit_count and Sesi ke-N');
}

// 2. Patient session HMAC & 30-day TTL expiry
{
  const validToken = signPatientSession('rp-test-ttl');
  assert.equal(verifyPatientSession('rp-test-ttl', validToken), true, 'Fresh token valid');
  const [, , sig] = validToken.split('.');
  const expiredTimestamp = String(Date.now() - 31 * 24 * 60 * 60 * 1000);
  assert.equal(
    verifyPatientSession('rp-test-ttl', `rp-test-ttl.${expiredTimestamp}.${sig}`),
    false,
    'Expired > 30 day session rejected'
  );
  console.log('  ✔ PASS: Patient session HMAC + 30-day TTL check');
}

// 3. Clinical safety graph (Blood Thinner coumarin fix, Multi-Comorbidity, Pregnancy, Neutral Fallback)
{
  const btBrief = buildTotokGroundedBrief({
    subjective: { locations: [] },
    objective: {},
    safety: { regular_medications: ['Pengencer Darah'] },
    lifestyle: {},
  });
  const herbalFull = `${btBrief.recommendedHerbal.name} ${btBrief.recommendedHerbal.recipe}`.toLowerCase();
  assert.equal(
    herbalFull.includes('kayu manis'),
    false,
    'Pengencer Darah herbal MUST NOT contain kayu manis (coumarin)'
  );
  assert.equal(
    btBrief.matchedRegions[0].region,
    'Relaksasi Umum / Metabolik',
    'Missing location defaults cleanly to Relaksasi Umum / Metabolik instead of Pinggang Bawah'
  );

  const gerdDmBrief = buildTotokGroundedBrief({
    subjective: { locations: ['Ulu Hati/Dada'] },
    objective: { blood_sugar_mgdl: 210 },
    safety: { regular_medications: ['Obat Lambung', 'Obat Gula/Insulin'] },
    lifestyle: {},
  });
  assert.equal(
    gerdDmBrief.recommendedHerbal.recipe.toLowerCase().includes('tanpa madu') ||
      gerdDmBrief.recommendedHerbal.recipe.toLowerCase().includes('tanpa tambahan madu'),
    true,
    'GERD + Diabetes herbal recipe excludes honey/sugar'
  );

  const pregBrief = buildTotokGroundedBrief({
    subjective: { locations: ['Pinggang Bawah'] },
    objective: {},
    safety: { medical_history_note: 'Sedang hamil 5 bulan', regular_medications: [] },
    lifestyle: {},
  });
  assert.equal(pregBrief.isPregnant, true, 'Detects pregnancy keyword in medical history');
  assert.equal(
    pregBrief.matchedRegions[0].forbiddenZones.some((z) => z.includes('LI4') && z.includes('SP6')),
    true,
    'Pregnancy triggers explicit LI4/SP6/GB21 forbidden zones'
  );
  console.log('  ✔ PASS: Clinical safety graph (Blood Thinner, GERD+DM, Pregnancy, Region fallback)');
}

// 4. Portal V3 isolation & Fonnte-Free zero-URL WA summary
{
  const secretLeakMarker = 'RAHASIA_PALPASI_TIDAK_BOLEH_BOCOR_KE_PASIEN';
  const mockEnc = {
    visit_number: 2,
    encounter_date: '2026-12-13T10:00:00+08:00',
    subjective_json: { vas_score: 7 },
    post_session_vas: 2,
    practitioner_execution_notes: secretLeakMarker,
    objective_json: { palpation_note: secretLeakMarker },
    ai_protocol_json: {
      practitioner_cockpit: { clinical_red_lines: [secretLeakMarker] },
      patient_treasure_map: {
        aha_mirror_letter: 'Penjelasan ramah pasien tentang pemulihan otot pinggang.',
        recovery_phases_21_days: [
          {
            phase_label: 'Pos 1',
            days_range: 'Hari 1-3',
            objective: 'Menenangkan otot',
            expected_body_response: 'Lebih ringan',
            milestone_check: 'VAS turun',
          },
        ],
        daily_precision_rituals: {
          corrective_movements: [{ name: 'Napas Perut', dosage: '2x sehari', purpose: 'Rileks' }],
          herbal_nusantara: {
            name: 'Daun Pandan Hangat',
            exact_recipe: '2 lembar direbus 250 ml',
            timing_and_drug_gap: 'Jeda 2 jam',
            safety_note: 'Aman pendamping',
          },
          makassar_meal_plan: { pagi: 'Bubur hangat', siang: 'Ikan kukus', malam: 'Sup bening', hidrasi: '2L' },
        },
        emergency_compass: [{ trigger_if: 'Pegal', action_do: 'Kompres hangat' }],
        wa_summary_text: 'Ringkasan panduan rumah tanpa link https.',
      },
    },
  };

  const portalData = mapV3EncounterToPortalData({
    domain: 'totok_saraf',
    encounter: mockEnc,
    firstBaselineScore: 8,
  });
  const portalJson = JSON.stringify(portalData);
  assert.equal(portalJson.includes(secretLeakMarker), false, 'Portal V3 NEVER leaks cockpit/palpation/clinical notes');

  const waSummary = buildPostSessionWaSummary({
    domain: 'totok_saraf',
    fullName: 'Pak Budi',
    visitNumber: 2,
    encounter: mockEnc,
  });
  assert.equal(/https?:\/\//i.test(waSummary.message), false, 'Post-session WA summary has 0 URLs (Fonnte Free safe)');
  assert.equal(/\bdokter\b/i.test(waSummary.message), false, 'Post-session WA summary has 0 "dokter" word');
  console.log('  ✔ PASS: Portal V3 isolation & Fonnte-Free WA summary guardrails');
}

// 5. Required files & migration 009 checks
{
  const requiredPaths = [
    'supabase/migrations/009_security_cleanup_and_portal_v3.sql',
    'src/app/api/admin/database/cleanup/route.ts',
    'src/components/admin/DatabaseCleanupModal.tsx',
    'src/components/admin/clinic/BodyPointMapSvg.tsx',
    'src/app/api/patient/logout/route.ts',
  ];
  for (const rel of requiredPaths) {
    assert.equal(fs.existsSync(path.join(root, rel)), true, `Required file exists: ${rel}`);
  }
  const mig009 = fs.readFileSync(
    path.join(root, 'supabase/migrations/009_security_cleanup_and_portal_v3.sql'),
    'utf8'
  );
  assert.equal(
    mig009.includes('get_public_booked_slots') &&
      mig009.includes('anon_no_access_appointments') &&
      mig009.includes('published_to_portal_at'),
    true,
    'Migration 009 contains RLS appointment fix, safe RPC, and portal publish columns'
  );
  console.log('  ✔ PASS: Migration 009 & Cleanup/BodyMap files verified');
}

// 6. Plain-Language Layman Output Verification (ZERO heavy Latin/clinical jargon)
{
  const forbiddenJargon = [
    'quadratus lumborum',
    'erector spinae',
    'gluteus medius',
    'myofascial release',
    'ischemic compression',
    'fosa poplitea',
    'trigonum karotikum',
    'prosesus spinosus',
    'viserosomatik',
    'gut-brain axis',
    'globus sensation',
    'fight-or-flight',
  ];
  const ctx = {
    patient: { full_name: 'Pak Rustam', age: 48, gender: 'L' },
    visitNumber: 1,
    subjective: {
      locations: ['Pinggang Bawah', 'Bokong/Paha', 'Lutut/Betis'],
      side: 'Keduanya',
      sensations: ['Menjalar/Kesetrum'],
      vas_score: 8,
      duration: '1–6 bulan',
    },
    objective: { palpation_note: 'otot pinggang keras saat ditekan' },
    safety: { regular_medications: [], red_flags: [], has_red_flag: false },
    lifestyle: { dominant_activity: 'Duduk >6 jam' },
  };
  const s1 = await runTotokStage1Reasoning(ctx, { forceFallback: true });
  const s2 = await runTotokStage2Protocol(ctx, s1.data, { forceFallback: true });
  const hypBrief = buildHypnoGroundedBrief({
    intake: { somatic_signals: ['Ulu Hati Panas/Perih', 'Leher Tercekat', 'Perut Melilit'] },
    mindProfile: { vakog_dominant: 'KINESTETIK', value_preference: 'ISLAMI_DOA' },
    safety: { contraindications: [], contraindicated: false },
  });

  const combinedLower = JSON.stringify({ s1: s1.data, s2: s2.data, hypBrief }).toLowerCase();
  for (const term of forbiddenJargon) {
    assert.equal(
      combinedLower.includes(term),
      false,
      `Output Layer-1 tidak boleh mengandung istilah medis/asing rumit: "${term}"`
    );
  }
  console.log('  ✔ PASS: Zero intimidating Latin/clinical jargon across Stage 1, Stage 2 & Hypno Brief');
}

// 7. Display-Time Legacy DB Translator Verification (Exact historical screenshot jargon)
{
  const legacySavedProtocol = {
    practitioner_cockpit: {
      execution_timeline_0_60_min: [
        {
          minute_range: 'Menit 0–10',
          phase_title: 'Pemanasan Fasia & Penurunan Alarm Simpatis',
          points_who_travell: ['BL23 (Shenshu — paraspinal L2)', 'BL25 (Dachangshu — paraspinal L4)'],
          technique:
            'Usapan myofascial lembut searah serat otot sambil memandu 5 siklus napas lambat (4 detik tarik, 6 detik hembus).',
          safe_pressure_scale: 'Skala 3/10 (Pemanasan nyaman)',
          forbidden_zones:
            'Penekanan vertikal keras langsung di atas tulang belakang lumbal/diskus menonjol; Manuver bunyi (HVLA thrust) saat nyeri akut',
        },
        {
          minute_range: 'Menit 10–35',
          phase_title: 'Pelepasan Inti Jalur Pinggang Bawah (Keduanya)',
          points_who_travell: ['GB30 (Huantiao — piriformis lateral)', 'BL40 (Weizhong — fosa poplitea lembut)'],
          technique:
            'Sustained myofascial release paraspinal (hindari tulang belakang tengah) + Ischemic compression titik piriformis skala 5–6/10 + Decompression gentle pelvic rocking. Sesuaikan pada temuan palpasi (spasme otot lokal).',
          safe_pressure_scale: 'Skala 5–6/10',
          forbidden_zones: 'Penekanan vertikal keras langsung di atas lumbal/diskus menonjol',
        },
        {
          minute_range: 'Menit 35–52',
          phase_title: 'Integrasi Segmen Penyangga & Drainase Lembut',
          points_who_travell: ['BL36 (Chengfu — lipatan gluteal)'],
          technique:
            'Drainase lembut dan peregangan pasif ringan untuk mengunci kelonggaran otot dan melancarkan aliran balik.',
          safe_pressure_scale: 'Skala 3–4/10',
          forbidden_zones: 'Hindari sentakan cepat',
        },
      ],
    },
  };

  const humanized = humanizeClinicalObject(legacySavedProtocol, { stripPointCodes: true });
  const humanizedLower = JSON.stringify(humanized).toLowerCase();

  const legacyForbidden = [
    'fasia',
    'simpatis',
    'shenshu',
    'paraspinal',
    'dachangshu',
    'myofascial',
    'lumbal',
    'diskus menonjol',
    'hvla thrust',
    'huantiao',
    'piriformis',
    'weizhong',
    'fosa poplitea',
    'ischemic compression',
    'decompression gentle pelvic rocking',
    'palpasi',
    'spasme otot lokal',
    'chengfu',
    'gluteal',
    'drainase',
    'aliran balik',
    'bl23',
    'gb30',
  ];
  for (const term of legacyForbidden) {
    assert.equal(
      humanizedLower.includes(term),
      false,
      `Legacy saved Supabase row MUST NOT still contain jargon after display translation: "${term}"`
    );
  }
  console.log('  ✔ PASS: Legacy Supabase protocol rows cleanly translated at display-time');
}

console.log('\n✅ AUDIT OVERHAUL TEST GATE PASSED 100%!\n');
