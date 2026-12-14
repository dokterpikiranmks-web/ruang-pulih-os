import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import {
  formatClinicMrn,
  getDomainEncounterTable,
  getDomainPatientTable,
  isDualClinicTableMissingError,
  resolveClinicDomain,
  type ClinicDomain,
} from '@/lib/clinic/dual-clinic';
import {
  getEncounterComplaintSummary,
  getEncounterCompletionBadges,
} from '@/lib/clinic/encounters';
import {
  buildPhoneSearchVariants,
  extractCleanComplaint,
  isAppointmentNonVisited,
} from '@/lib/appointments/repeat-booking';
import { parseAppointmentServiceMeta } from '@/lib/utils/service-meta';

export const dynamic = 'force-dynamic';

export interface ClinicDirectoryRecentVisit {
  encounter_id: string;
  visit_number: number;
  encounter_date: string;
  complaint_summary: string;
  has_ai_protocol: boolean;
  status: 'DRAFT' | 'SIGNED_LOCKED';
}

export interface ClinicDirectoryPatientItem {
  id: string;
  legacy_patient_id: string | null;
  mrn: string;
  domain: ClinicDomain;
  full_name: string;
  wa_number: string;
  age: number | null;
  gender: string | null;
  visit_count: number;
  last_visit_date: string | null;
  last_summary: string;
  last_progress_label: string | null;
  last_progress_metric: {
    type: 'VAS' | 'SUDS' | 'NONE';
    pre: number | null;
    post: number | null;
    bp?: string | null;
    blood_sugar?: number | null;
    anchor_cue?: string | null;
  };
  latest_encounter_status: 'DRAFT' | 'SIGNED_LOCKED' | null;
  recent_visits: ClinicDirectoryRecentVisit[];
  created_at: string;
  is_fallback_legacy: boolean;
}

function sanitizePostgrestValue(val: string): string {
  return val.replace(/[,()*%]/g, '').trim();
}

function parseNumericField(obj: Record<string, unknown> | null | undefined, keys: string[]): number | null {
  if (!obj || typeof obj !== 'object') return null;
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string' && val.trim() !== '') {
      const num = Number(val);
      if (Number.isFinite(num)) return num;
    }
  }
  return null;
}

function parseStringField(obj: Record<string, unknown> | null | undefined, keys: string[]): string | null {
  if (!obj || typeof obj !== 'object') return null;
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  return null;
}

/**
 * Fallback builder when SQL migration `008_dual_clinic_v3.sql` has not been executed in Supabase yet.
 * Filters existing `patients` + `appointments` strictly by resolved domain so UI never returns HTTP 500.
 */
async function buildLegacyFallbackDirectory(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  domain: ClinicDomain,
  query: string
): Promise<ClinicDirectoryPatientItem[]> {
  const [patientsRes, apptsRes, intakesRes] = await Promise.all([
    admin
      .from('patients')
      .select('id, full_name, whatsapp, age, address, created_at')
      .order('created_at', { ascending: false })
      .limit(200),
    admin
      .from('appointments')
      .select('id, patient_id, slot_start, package_type, status, notes, created_at')
      .order('slot_start', { ascending: false })
      .limit(500),
    admin
      .from('patient_intakes')
      .select('patient_id, practitioner_vitals_json, voice_transcript, updated_at, created_at')
      .order('updated_at', { ascending: false })
      .limit(200),
  ]);

  const allPatients = (patientsRes.data || []) as Array<{
    id: string;
    full_name: string;
    whatsapp: string;
    age: number | null;
    address: string | null;
    created_at: string;
  }>;
  const allAppts = (apptsRes.data || []) as Array<{
    id: string;
    patient_id: string;
    slot_start: string;
    package_type: string | null;
    status: string | null;
    notes: string | null;
    created_at: string;
  }>;
  const allIntakes = (intakesRes.data || []) as Array<{
    patient_id: string;
    practitioner_vitals_json: Record<string, unknown> | null;
    voice_transcript: string | null;
    updated_at: string | null;
    created_at: string | null;
  }>;

  const apptsByPatient = new Map<string, typeof allAppts>();
  for (const appt of allAppts) {
    const resolved = resolveClinicDomain({
      packageType: appt.package_type,
      notes: appt.notes,
      slotStart: appt.slot_start,
    });
    if (resolved !== domain) continue;
    const arr = apptsByPatient.get(appt.patient_id) || [];
    arr.push(appt);
    apptsByPatient.set(appt.patient_id, arr);
  }

  const latestIntakeByPatient = new Map<string, (typeof allIntakes)[number]>();
  for (const intake of allIntakes) {
    if (!latestIntakeByPatient.has(intake.patient_id)) {
      latestIntakeByPatient.set(intake.patient_id, intake);
    }
  }

  const lowerQ = query.toLowerCase();
  const phoneVariants = buildPhoneSearchVariants(query);

  const items: ClinicDirectoryPatientItem[] = [];
  let seq = 1;

  for (const pt of allPatients) {
    const domainAppts = apptsByPatient.get(pt.id) || [];
    if (domainAppts.length === 0) continue;

    const activeAppts = domainAppts.filter((a) => !isAppointmentNonVisited(a));
    const latestAppt = activeAppts[0] || domainAppts[0];
    const intake = latestIntakeByPatient.get(pt.id) || null;
    const year = new Date(pt.created_at || Date.now()).getUTCFullYear();
    const previewMrn = `${formatClinicMrn(domain, year, seq++)} (Draft)`;

    const summary =
      extractCleanComplaint({
        appointmentNotes: latestAppt?.notes,
        intakeVoiceTranscript: intake?.voice_transcript,
      }) ||
      parseAppointmentServiceMeta({
        package_type: latestAppt?.package_type,
        notes: latestAppt?.notes,
        slot_start: latestAppt?.slot_start,
      }).shortLabel;

    if (lowerQ) {
      const nameMatch = pt.full_name.toLowerCase().includes(lowerQ);
      const waMatch =
        pt.whatsapp.toLowerCase().includes(lowerQ) ||
        phoneVariants.some((pv) => pt.whatsapp.includes(pv));
      const mrnMatch = previewMrn.toLowerCase().includes(lowerQ);
      if (!nameMatch && !waMatch && !mrnMatch) continue;
    }

    items.push({
      id: pt.id,
      legacy_patient_id: pt.id,
      mrn: previewMrn,
      domain,
      full_name: pt.full_name,
      wa_number: pt.whatsapp,
      age: pt.age,
      gender: null,
      visit_count: activeAppts.length,
      last_visit_date: activeAppts[0]?.slot_start || null,
      last_summary: summary,
      last_progress_label: null,
      last_progress_metric: {
        type: 'NONE',
        pre: null,
        post: null,
      },
      latest_encounter_status: latestAppt?.status === 'COMPLETED' ? 'SIGNED_LOCKED' : 'DRAFT',
      recent_visits: [],
      created_at: pt.created_at,
      is_fallback_legacy: true,
    });
  }

  return items.sort((a, b) => {
    const tA = new Date(a.last_visit_date || a.created_at || 0).getTime();
    const tB = new Date(b.last_visit_date || b.created_at || 0).getTime();
    return tB - tA;
  });
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const domainParam = (searchParams.get('domain') || 'totok_saraf').toLowerCase();
    const domain: ClinicDomain =
      domainParam === 'hipnoterapi' ? 'hipnoterapi' : 'totok_saraf';
    const rawQ = (searchParams.get('q') || '').trim();

    const admin = createAdminClient();
    const patientTable = getDomainPatientTable(domain);
    const encounterTable = getDomainEncounterTable(domain);

    let patientQuery = admin
      .from(patientTable)
      .select(
        domain === 'hipnoterapi'
          ? 'id, mrn, legacy_patient_id, full_name, wa_number, age, gender, life_role_occupation, vakog_dominant, value_preference, created_at, updated_at'
          : 'id, mrn, legacy_patient_id, full_name, wa_number, age, gender, occupation_posture, created_at, updated_at'
      )
      .order('updated_at', { ascending: false })
      .limit(120);

    if (rawQ.length > 0) {
      const safeTerm = sanitizePostgrestValue(rawQ);
      const phoneVariants = buildPhoneSearchVariants(rawQ);
      const orFilters: string[] = [];
      if (safeTerm.length > 0) {
        orFilters.push(`full_name.ilike.%${safeTerm}%`);
        orFilters.push(`mrn.ilike.%${safeTerm}%`);
        orFilters.push(`wa_number.ilike.%${safeTerm}%`);
      }
      for (const pv of phoneVariants) {
        if (pv !== safeTerm) {
          orFilters.push(`wa_number.ilike.%${pv}%`);
        }
      }
      if (orFilters.length > 0) {
        patientQuery = patientQuery.or(orFilters.join(','));
      }
    }

    const { data: domainPatients, error: ptErr } = await patientQuery;

    if (ptErr) {
      if (isDualClinicTableMissingError(ptErr)) {
        const fallbackPatients = await buildLegacyFallbackDirectory(admin, domain, rawQ);
        return NextResponse.json({
          success: true,
          migration_required: true,
          migration_file: 'supabase/migrations/008_dual_clinic_v3.sql',
          domain,
          total: fallbackPatients.length,
          patients: fallbackPatients,
        });
      }

      console.error('[Admin Clinic Patients API] Query error:', ptErr);
      return NextResponse.json(
        { error: 'Gagal memuat direktori pasien klinik.', details: ptErr.message },
        { status: 500 }
      );
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rawList = (domainPatients || []) as any[];
    if (rawList.length === 0) {
      return NextResponse.json({
        success: true,
        migration_required: false,
        domain,
        total: 0,
        patients: [],
      });
    }

    const domainPatientIds = rawList.map((p) => p.id);
    const legacyPatientIds = rawList
      .map((p) => p.legacy_patient_id)
      .filter((id): id is string => Boolean(id));

    const fkColumn = domain === 'hipnoterapi' ? 'hp_patient_id' : 'ts_patient_id';

    const [encountersRes, legacyApptsRes] = await Promise.all([
      admin
        .from(encounterTable)
        .select('*')
        .in(fkColumn, domainPatientIds)
        .order('encounter_date', { ascending: false }),
      legacyPatientIds.length > 0
        ? admin
            .from('appointments')
            .select('id, patient_id, domain_patient_id, clinic_domain, slot_start, package_type, status, notes')
            .in('patient_id', legacyPatientIds)
            .order('slot_start', { ascending: false })
        : Promise.resolve({ data: [], error: null }),
    ]);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const encounters = (encountersRes.data || []) as any[];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const legacyAppts = (legacyApptsRes.data || []) as any[];

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const nonVisitedApptIds = new Set<string>();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const apptsByDomainOrLegacy = new Map<string, any[]>();
    for (const appt of legacyAppts) {
      if (isAppointmentNonVisited(appt)) {
        if (appt.id) nonVisitedApptIds.add(appt.id);
        continue;
      }
      const apptDomain = resolveClinicDomain({
        clinicDomain: appt.clinic_domain,
        packageType: appt.package_type,
        notes: appt.notes,
        slotStart: appt.slot_start,
      });
      if (apptDomain !== domain) continue;

      if (appt.domain_patient_id) {
        const arr = apptsByDomainOrLegacy.get(appt.domain_patient_id) || [];
        arr.push(appt);
        apptsByDomainOrLegacy.set(appt.domain_patient_id, arr);
      } else if (appt.patient_id) {
        const arr = apptsByDomainOrLegacy.get(`legacy:${appt.patient_id}`) || [];
        arr.push(appt);
        apptsByDomainOrLegacy.set(`legacy:${appt.patient_id}`, arr);
      }
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const encByPatient = new Map<string, any[]>();
    for (const enc of encounters) {
      const pid = enc[fkColumn];
      if (!pid) continue;
      if (enc.appointment_id && nonVisitedApptIds.has(enc.appointment_id)) continue;
      const arr = encByPatient.get(pid) || [];
      arr.push(enc);
      encByPatient.set(pid, arr);
    }

    const items: ClinicDirectoryPatientItem[] = rawList.map((pt) => {
      const ptEncs = encByPatient.get(pt.id) || [];
      const ptAppts =
        apptsByDomainOrLegacy.get(pt.id) ||
        (pt.legacy_patient_id ? apptsByDomainOrLegacy.get(`legacy:${pt.legacy_patient_id}`) || [] : []);

      const latestEnc = ptEncs[0] || null;
      const latestAppt = ptAppts[0] || null;
      const visitCount = Math.max(ptEncs.length, ptAppts.length);
      const lastVisitDate = latestEnc?.encounter_date || latestAppt?.slot_start || null;

      let lastSummary = '';
      let lastProgressLabel: string | null = null;
      let metric: ClinicDirectoryPatientItem['last_progress_metric'] = {
        type: 'NONE',
        pre: null,
        post: null,
      };

      if (domain === 'totok_saraf') {
        const subj = (latestEnc?.subjective_json || {}) as Record<string, unknown>;
        const obj = (latestEnc?.objective_json || {}) as Record<string, unknown>;

        const rawEncSummary = latestEnc ? getEncounterComplaintSummary(domain, latestEnc) : '';
        const isGenericPlaceholder =
          !rawEncSummary || rawEncSummary === 'Asesmen Totok Saraf';
        lastSummary =
          (!isGenericPlaceholder ? rawEncSummary : '') ||
          parseStringField(subj, ['visit_chief_complaint', 'chief_complaint', 'keluhan_utama', 'location', 'summary']) ||
          extractCleanComplaint({ appointmentNotes: latestAppt?.notes }) ||
          pt.occupation_posture ||
          'Belum ada catatan kunjungan Totok Saraf';

        const preVas = parseNumericField(subj, ['vas', 'vas_score', 'pain_score']);
        const postVas =
          typeof latestEnc?.post_session_vas === 'number' ? latestEnc.post_session_vas : null;
        const sys = parseNumericField(obj, ['systolic_bp', 'sistolik', 'tensi_sistolik']);
        const dia = parseNumericField(obj, ['diastolic_bp', 'diastolik', 'tensi_diastolik']);
        const bpStr = sys && dia ? `${sys}/${dia} mmHg` : parseStringField(obj, ['blood_pressure', 'tensi']);
        const bloodSugar = parseNumericField(obj, ['blood_sugar_mgdl', 'gula_darah']);

        const parts: string[] = [];
        if (preVas !== null && postVas !== null) {
          parts.push(`VAS ${preVas}→${postVas}`);
        } else if (postVas !== null) {
          parts.push(`VAS Pasca ${postVas}/10`);
        } else if (preVas !== null) {
          parts.push(`VAS ${preVas}/10`);
        }
        if (bpStr) parts.push(`TD ${bpStr}`);
        if (bloodSugar !== null) parts.push(`GDS ${bloodSugar}`);

        if (parts.length > 0) {
          lastProgressLabel = parts.join(' • ');
          metric = {
            type: 'VAS',
            pre: preVas,
            post: postVas,
            bp: bpStr || null,
            blood_sugar: bloodSugar,
          };
        }
      } else {
        const intake = (latestEnc?.client_intake_json || {}) as Record<string, unknown>;
        const rawEncSummary = latestEnc ? getEncounterComplaintSummary(domain, latestEnc) : '';
        const isGenericPlaceholder =
          !rawEncSummary || rawEncSummary === 'Asesmen Hipnoterapi Klinis';
        lastSummary =
          (!isGenericPlaceholder ? rawEncSummary : '') ||
          parseStringField(intake, ['visit_chief_complaint', 'verbatim_complaint', 'keluhan_verbatim', 'category', 'target_outcome']) ||
          extractCleanComplaint({ appointmentNotes: latestAppt?.notes }) ||
          pt.life_role_occupation ||
          'Belum ada catatan kunjungan Hipnoterapi';

        const sudsPre = parseNumericField(intake, ['suds_pre', 'suds']);
        const sudsPost = typeof latestEnc?.suds_post === 'number' ? latestEnc.suds_post : null;
        const anchorCue =
          typeof latestEnc?.anchor_cue_established === 'string' && latestEnc.anchor_cue_established.trim()
            ? latestEnc.anchor_cue_established.trim()
            : null;

        const parts: string[] = [];
        if (sudsPre !== null && sudsPost !== null) {
          parts.push(`SUDS ${sudsPre}→${sudsPost}`);
        } else if (sudsPost !== null) {
          parts.push(`SUDS Pasca ${sudsPost}/10`);
        } else if (sudsPre !== null) {
          parts.push(`SUDS ${sudsPre}/10`);
        }
        if (pt.vakog_dominant) parts.push(`VAKOG: ${pt.vakog_dominant}`);
        if (anchorCue) parts.push(`Anchor aktif`);

        if (parts.length > 0) {
          lastProgressLabel = parts.join(' • ');
          metric = {
            type: 'SUDS',
            pre: sudsPre,
            post: sudsPost,
            anchor_cue: anchorCue,
          };
        }
      }

      const recentVisits: ClinicDirectoryRecentVisit[] = ptEncs.slice(0, 3).map((enc) => {
        const compBadges = getEncounterCompletionBadges(domain, enc);
        return {
          encounter_id: enc.id,
          visit_number: Number(enc.visit_number || 1),
          encounter_date: enc.encounter_date || enc.created_at,
          complaint_summary: getEncounterComplaintSummary(domain, enc),
          has_ai_protocol: compBadges.hasAiStage2 || compBadges.hasAiStage1,
          status: enc.status === 'SIGNED_LOCKED' ? 'SIGNED_LOCKED' : 'DRAFT',
        };
      });

      return {
        id: pt.id,
        legacy_patient_id: pt.legacy_patient_id || null,
        mrn: pt.mrn,
        domain,
        full_name: pt.full_name,
        wa_number: pt.wa_number,
        age: pt.age ?? null,
        gender: pt.gender ?? null,
        visit_count: visitCount,
        last_visit_date: lastVisitDate,
        last_summary: lastSummary,
        last_progress_label: lastProgressLabel,
        last_progress_metric: metric,
        latest_encounter_status: latestEnc?.status || null,
        recent_visits: recentVisits,
        created_at: pt.created_at,
        is_fallback_legacy: false,
      };
    });

    items.sort((a, b) => {
      const tA = new Date(a.last_visit_date || a.created_at || 0).getTime();
      const tB = new Date(b.last_visit_date || b.created_at || 0).getTime();
      return tB - tA;
    });

    return NextResponse.json({
      success: true,
      migration_required: false,
      domain,
      total: items.length,
      patients: items,
    });
  } catch (err) {
    console.error('[Admin Clinic Patients API] Unexpected error:', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server saat memuat database pasien klinik.' },
      { status: 500 }
    );
  }
}
