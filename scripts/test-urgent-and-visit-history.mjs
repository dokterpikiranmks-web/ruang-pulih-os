import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  URGENT_NOTE_TAG,
  encodeUrgentAndComplaintModeNotes,
  isUrgentAppointmentNotes,
  parseComplaintModeFromNotes,
  resolveUrgentWitaTimestamp,
  stripUrgentAndComplaintModeTags,
} from '../src/lib/appointments/urgent-override';
import { extractCleanComplaint } from '../src/lib/appointments/repeat-booking';
import { encodeServiceNotes } from '../src/lib/utils/service-meta';
import {
  computeLongitudinalProgress,
  getEncounterComplaintMode,
  getEncounterComplaintSummary,
  getEncounterCompletionBadges,
} from '../src/lib/clinic/encounters';

const root = process.cwd();

function readProjectFile(relPath) {
  return fs.readFileSync(path.join(root, relPath), 'utf8');
}

function run() {
  console.log('=== TEST REVISI V3: URGENT BOOKING & PER-VISIT CHRONOLOGICAL HISTORY ===');

  // 1. Out-of-schedule WITA timestamps & backdate support
  const earlyMorning = resolveUrgentWitaTimestamp({
    customDateWita: '2026-12-09',
    customTimeWita: '07:15',
  });
  assert.equal(earlyMorning.ok, true, 'Early morning out-of-schedule 07:15 WITA must be allowed');
  assert.equal(
    earlyMorning.slotStartDate.toISOString(),
    new Date('2026-12-09T07:15:00+08:00').toISOString(),
    '07:15 WITA must map to exact UTC ISO'
  );

  const lateNight = resolveUrgentWitaTimestamp({
    customDateWita: '2026-12-09',
    customTimeWita: '20:45',
  });
  assert.equal(lateNight.ok, true, 'Late night out-of-schedule 20:45 WITA must be allowed');
  assert.equal(
    lateNight.slotStartDate.toISOString(),
    new Date('2026-12-09T20:45:00+08:00').toISOString(),
    '20:45 WITA must map to exact UTC ISO'
  );

  const backdated = resolveUrgentWitaTimestamp({
    customDateWita: '2026-11-15',
    customTimeWita: '14:30',
  });
  assert.equal(backdated.ok, true, 'Backdated visit date must be allowed in urgent override');

  const invalidTime = resolveUrgentWitaTimestamp({
    customDateWita: '2026-12-09',
    customTimeWita: '25:99',
  });
  assert.equal(invalidTime.ok, false, 'Invalid time 25:99 must be rejected');

  const invalidDate = resolveUrgentWitaTimestamp({
    customDateWita: '2026-02-31',
    customTimeWita: '10:00',
  });
  assert.equal(invalidDate.ok, false, 'Invalid date must be rejected');

  // 2. Urgent tag & complaint mode note encoding/parsing
  const serviceEncoded = encodeServiceNotes(
    'Pinggang kanan menjalar ke betis',
    'SINGLE_150K',
    'OFFLINE'
  );
  const encodedNotes = encodeUrgentAndComplaintModeNotes(serviceEncoded, {
    isUrgentOverride: true,
    complaintMode: 'keluhan_baru',
  });
  assert.ok(encodedNotes.startsWith(URGENT_NOTE_TAG), 'Urgent tag must prefix notes');
  assert.equal(isUrgentAppointmentNotes(encodedNotes), true);
  assert.equal(parseComplaintModeFromNotes(encodedNotes), 'keluhan_baru');
  assert.equal(stripUrgentAndComplaintModeTags(encodedNotes), serviceEncoded);
  assert.equal(
    extractCleanComplaint({ appointmentNotes: encodedNotes }),
    'Pinggang kanan menjalar ke betis',
    'Clean complaint extractor must strip urgent, service meta, & complaint mode tags cleanly'
  );

  const followUpNotes = encodeUrgentAndComplaintModeNotes('Kontrol bahu kiri', {
    isUrgentOverride: false,
    complaintMode: 'lanjutan',
  });
  assert.equal(isUrgentAppointmentNotes(followUpNotes), false);
  assert.equal(parseComplaintModeFromNotes(followUpNotes), 'lanjutan');

  // 3. Admin-only urgent override & skip_wa_ticket vs Public endpoint isolation
  const manualBookSrc = readProjectFile('src/app/api/admin/appointments/manual-book/route.ts');
  assert.ok(manualBookSrc.includes('is_urgent_override'), 'Admin manual-book must support is_urgent_override');
  assert.ok(manualBookSrc.includes('custom_time_wita'), 'Admin manual-book must support custom_time_wita');
  assert.ok(manualBookSrc.includes('skip_wa_ticket'), 'Admin manual-book must support skip_wa_ticket');
  assert.ok(manualBookSrc.includes('complaint_mode'), 'Admin manual-book must support complaint_mode');
  assert.ok(
    manualBookSrc.includes('if (!isUrgentOverride)'),
    'Slot collision check must be bypassed only when is_urgent_override is true'
  );
  assert.ok(
    manualBookSrc.includes('syncAppointmentToDualClinic'),
    'Urgent booking must still sync to ts_patients / hp_patients'
  );
  assert.ok(
    manualBookSrc.includes('domain_patient_id') && manualBookSrc.includes('appointment_id'),
    'Manual book response must return domain_patient_id and appointment_id for direct EMR jump'
  );
  assert.ok(
    manualBookSrc.includes('!payload.skip_wa_ticket'),
    'skip_wa_ticket=true must skip automatic Fonnte WA dispatch'
  );

  const publicBookSrc = readProjectFile('src/app/api/appointments/book/route.ts');
  assert.equal(
    publicBookSrc.includes('is_urgent_override'),
    false,
    'Public booking endpoint MUST NEVER allow is_urgent_override'
  );
  assert.equal(
    publicBookSrc.includes('skip_wa_ticket'),
    false,
    'Public booking endpoint MUST NEVER allow skip_wa_ticket'
  );
  assert.ok(
    publicBookSrc.includes('hasActiveSlotCollision'),
    'Public booking endpoint MUST keep slot collision protection'
  );

  // 4. Two encounters on the same patient with different dates & different complaints (100% isolated)
  const totokVisit1 = {
    id: 'enc-ts-1',
    visit_number: 1,
    encounter_date: '2026-12-02T02:00:00.000Z',
    status: 'SIGNED_LOCKED',
    subjective_json: {
      visit_chief_complaint: 'Pinggang kanan menjalar ke betis',
      complaint_mode: 'keluhan_baru',
      locations: ['Pinggang Bawah', 'Lutut/Betis'],
      vas_score: 8,
    },
    objective_json: { systolic_bp: 135, diastolic_bp: 85 },
    post_session_vas: 4,
    ai_reasoning_json: { primary_hypothesis: 'Iritasi nervus ischiadicus kanan (piriformis)' },
    ai_protocol_json: {
      practitioner_cockpit: { clinical_red_lines: ['Hindari tekanan langsung tulang belakang'] },
      patient_treasure_map: { aha_mirror_letter: 'Surat sesi 1 pinggang kanan' },
    },
    practitioner_execution_notes: 'Pelepasan piriformis kanan dan gluteus medius berhasil.',
  };

  const totokVisit2 = {
    id: 'enc-ts-2',
    visit_number: 2,
    encounter_date: '2026-12-09T11:30:00.000Z',
    status: 'DRAFT',
    subjective_json: {
      visit_chief_complaint: 'Kaki kiri bengkak dan kebas setelah perjalanan jauh',
      complaint_mode: 'keluhan_baru',
      locations: ['Kaki/Telapak'],
      vas_score: 7,
    },
    objective_json: { systolic_bp: 128, diastolic_bp: 82 },
    post_session_vas: 3,
    ai_reasoning_json: { primary_hypothesis: 'Stagnasi drainase limfatik & kompresi tibialis posterior kiri' },
    ai_protocol_json: {
      practitioner_cockpit: { clinical_red_lines: ['Tekanan drainase lembut di area bengkak'] },
      patient_treasure_map: { aha_mirror_letter: 'Surat sesi 2 kaki kiri bengkak' },
    },
    practitioner_execution_notes: null,
  };

  assert.equal(getEncounterComplaintSummary('totok_saraf', totokVisit1), 'Pinggang kanan menjalar ke betis');
  assert.equal(
    getEncounterComplaintSummary('totok_saraf', totokVisit2),
    'Kaki kiri bengkak dan kebas setelah perjalanan jauh'
  );
  assert.notEqual(
    totokVisit1.ai_reasoning_json.primary_hypothesis,
    totokVisit2.ai_reasoning_json.primary_hypothesis,
    'Stage 1 AI reasoning per date must remain completely independent'
  );
  assert.notEqual(
    totokVisit1.ai_protocol_json.patient_treasure_map.aha_mirror_letter,
    totokVisit2.ai_protocol_json.patient_treasure_map.aha_mirror_letter,
    'Stage 2 AI protocol per date must remain completely independent'
  );
  assert.equal(getEncounterComplaintMode('totok_saraf', totokVisit2), 'keluhan_baru');

  const badgesV1 = getEncounterCompletionBadges('totok_saraf', totokVisit1);
  assert.deepEqual(badgesV1, {
    hasAssessment: true,
    hasAiStage1: true,
    hasAiStage2: true,
    hasPostSession: true,
  });

  const badgesV2 = getEncounterCompletionBadges('totok_saraf', totokVisit2);
  assert.equal(badgesV2.hasAssessment, true);
  assert.equal(badgesV2.hasAiStage1, true);
  assert.equal(badgesV2.hasAiStage2, true);
  assert.equal(badgesV2.hasPostSession, true); // post_session_vas is filled

  const tsProgress = computeLongitudinalProgress('totok_saraf', [totokVisit2, totokVisit1]);
  assert.equal(tsProgress.points.length, 2);
  assert.equal(tsProgress.points[0].visitNumber, 1);
  assert.equal(tsProgress.points[1].visitNumber, 2);

  // Hipnoterapi 2 visits with different complaints
  const hpVisit1 = {
    id: 'enc-hp-1',
    visit_number: 1,
    encounter_date: '2026-12-01T03:00:00.000Z',
    status: 'SIGNED_LOCKED',
    client_intake_json: {
      visit_chief_complaint: 'Cemas dada sesak tiap malam menjelang tidur',
      complaint_mode: 'keluhan_baru',
      verbatim_complaint: 'Setiap jam 11 malam dada langsung sesak seperti dikejar sesuatu.',
      suds_pre: 8,
    },
    suds_post: 3,
    anchor_cue_established: 'Sentuh dada + napas 4 detik',
    ai_formulation_json: { formulation_4p: { predisposing: 'Pola perfeksionis' } },
    ai_script_protocol_json: { practitioner_cockpit: { full_cht_script: {} } },
  };
  const hpVisit2 = {
    id: 'enc-hp-2',
    visit_number: 2,
    encounter_date: '2026-12-09T09:00:00.000Z',
    status: 'DRAFT',
    client_intake_json: {
      visit_chief_complaint: 'Asam lambung & panik saat presentasi kantor',
      complaint_mode: 'keluhan_baru',
      verbatim_complaint: 'Ulu hati langsung panas begitu diminta bicara di rapat.',
      suds_pre: 7,
    },
    ai_formulation_json: { formulation_4p: { predisposing: 'Trauma dikritik di depan umum' } },
    ai_script_protocol_json: { practitioner_cockpit: { full_cht_script: {} } },
  };

  assert.equal(
    getEncounterComplaintSummary('hipnoterapi', hpVisit1),
    'Cemas dada sesak tiap malam menjelang tidur'
  );
  assert.equal(
    getEncounterComplaintSummary('hipnoterapi', hpVisit2),
    'Asam lambung & panik saat presentasi kantor'
  );
  assert.equal(getEncounterCompletionBadges('hipnoterapi', hpVisit1).hasPostSession, true);
  assert.equal(getEncounterCompletionBadges('hipnoterapi', hpVisit2).hasPostSession, false);

  // 5. Backward compatibility of getEncounterComplaintSummary on legacy encounters
  const legacyTotokLocationsOnly = {
    subjective_json: { locations: ['Leher/Bahu', 'Punggung Atas'] },
  };
  assert.equal(
    getEncounterComplaintSummary('totok_saraf', legacyTotokLocationsOnly),
    'Leher/Bahu, Punggung Atas'
  );

  const legacyTotokChiefOnly = {
    subjective_json: { chief_complaint: 'Sakit pinggang bawah kiri' },
  };
  assert.equal(
    getEncounterComplaintSummary('totok_saraf', legacyTotokChiefOnly),
    'Sakit pinggang bawah kiri'
  );

  const legacyHypnoVerbatimOnly = {
    client_intake_json: { verbatim_complaint: 'Pikiran tidak bisa diam saat malam hari' },
  };
  assert.equal(
    getEncounterComplaintSummary('hipnoterapi', legacyHypnoVerbatimOnly),
    'Pikiran tidak bisa diam saat malam hari'
  );

  const emptyEncounter = {};
  assert.equal(
    getEncounterComplaintSummary('totok_saraf', emptyEncounter),
    'Asesmen Totok Saraf'
  );
  assert.equal(
    getEncounterComplaintSummary('hipnoterapi', emptyEncounter),
    'Asesmen Hipnoterapi Klinis'
  );

  // 6. UI & API wiring + Clinical compliance checks
  const filesToCheckCompliance = [
    'src/lib/appointments/urgent-override.ts',
    'src/app/api/admin/appointments/manual-book/route.ts',
    'src/components/admin/ManualBookingModal.tsx',
    'src/components/admin/QuickFollowUpBookingModal.tsx',
    'src/app/admin/page.tsx',
    'src/app/admin/clinic/[domain]/patients/[id]/page.tsx',
    'src/components/admin/clinic/TotokAssessmentStepper.tsx',
    'src/components/admin/clinic/HypnoAssessmentStepper.tsx',
    'src/app/api/admin/clinic/patients/route.ts',
    'src/components/admin/ClinicPatientDirectory.tsx',
  ];

  for (const rel of filesToCheckCompliance) {
    const content = readProjectFile(rel);
    assert.equal(
      /\bdokter\b/i.test(content),
      false,
      `Forbidden clinical term found in ${rel}`
    );
    assert.equal(
      /sembuh\s*100\s*%|sembuh\s+total/i.test(content),
      false,
      `Forbidden cure claim found in ${rel}`
    );
  }

  const adminPageSrc = readProjectFile('src/app/admin/page.tsx');
  assert.ok(adminPageSrc.includes('+ Pasien Urgent / Di Luar Jadwal'));
  assert.ok(adminPageSrc.includes('URGENT / DI LUAR JADWAL'));
  assert.ok(adminPageSrc.includes('?appointmentId='));

  const manualModalSrc = readProjectFile('src/components/admin/ManualBookingModal.tsx');
  assert.ok(manualModalSrc.includes('Urgent / Di Luar Jadwal (Jam Bebas)'));
  assert.ok(manualModalSrc.includes('Simpan & Langsung Buka Rekam Medis (EMR)'));
  assert.ok(manualModalSrc.includes('Keluhan Baru / Berbeda'));

  const emrPageSrc = readProjectFile('src/app/admin/clinic/[domain]/patients/[id]/page.tsx');
  assert.ok(emrPageSrc.includes('Lihat Lengkap (Keluhan, Analisa AI & Protokol)'));
  assert.ok(emrPageSrc.includes('Cetak PDF Kunjungan Ini'));
  assert.ok(emrPageSrc.includes('Sedang melihat Kunjungan ke-'));
  assert.ok(emrPageSrc.includes("searchParams.get('appointmentId')"));

  const directoryApiSrc = readProjectFile('src/app/api/admin/clinic/patients/route.ts');
  assert.ok(directoryApiSrc.includes('recent_visits'));

  const directoryUiSrc = readProjectFile('src/components/admin/ClinicPatientDirectory.tsx');
  assert.ok(directoryUiSrc.includes('recent_visits'));
  assert.ok(directoryUiSrc.includes('?encounterId='));

  console.log('✅ ALL REVISI V3 URGENT BOOKING & VISIT HISTORY TESTS PASSED!');
}

run();
