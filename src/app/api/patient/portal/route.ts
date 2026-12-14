import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createAdminClient } from '@/lib/supabase/server';
import { verifyPatientSession } from '@/lib/patient/auth';
import { mapV3EncounterToPortalData } from '@/lib/clinic/portal-v3';
import { isAppointmentCancelled } from '@/lib/appointments/repeat-booking';
import { parseAppointmentServiceMeta } from '@/lib/utils/service-meta';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const token = url.searchParams.get('token');

    if (!token) {
      return NextResponse.json(
        { error: 'Token pasien wajib disertakan.' },
        { status: 400 }
      );
    }

    // Verify session cookie
    const cookieStore = await cookies();
    const sessionCookie = cookieStore.get('rp_patient_session')?.value;
    const isValidSession = verifyPatientSession(token, sessionCookie);

    if (!isValidSession) {
      return NextResponse.json(
        { error: 'Sesi tidak valid atau telah kedaluwarsa. Silakan masukkan PIN 4 digit Anda kembali.', code: 'UNAUTHORIZED' },
        { status: 401 }
      );
    }

    const admin = createAdminClient();

    // 1. Fetch Patient
    const { data: patient, error: patientError } = await admin
      .from('patients')
      .select('id, full_name, whatsapp, magic_token, created_at')
      .eq('magic_token', token)
      .single();

    if (patientError || !patient) {
      return NextResponse.json(
        { error: 'Pasien tidak ditemukan.' },
        { status: 404 }
      );
    }

    // 2. Fetch patient appointments (to identify active schedule + latest completed appointment for star review)
    const { data: allAppointments } = await admin
      .from('appointments')
      .select('id, slot_start, slot_end, package_type, status, notes, amount_paid_idr')
      .eq('patient_id', patient.id)
      .order('slot_start', { ascending: false })
      .limit(15);

    const apptsList = allAppointments || [];
    const activeAppointment =
      apptsList.find(
        (a) =>
          (a.status === 'BOOKED' || a.status === 'CONFIRMED') &&
          !isAppointmentCancelled(a)
      ) || null;
    const latestCompletedAppointment =
      apptsList.find((a) => a.status === 'COMPLETED') || null;
    const displayAppointment = activeAppointment || apptsList[0] || null;

    let reviewStatus: {
      eligible_appointment_id: string | null;
      has_review: boolean;
      rating: number | null;
      service_label: string | null;
    } = {
      eligible_appointment_id: null,
      has_review: false,
      rating: null,
      service_label: null,
    };

    if (latestCompletedAppointment) {
      const { data: existingReview } = await admin
        .from('patient_reviews')
        .select('id, rating')
        .eq('appointment_id', latestCompletedAppointment.id)
        .maybeSingle();

      const meta = parseAppointmentServiceMeta({
        package_type: latestCompletedAppointment.package_type,
        notes: latestCompletedAppointment.notes,
        slot_start: latestCompletedAppointment.slot_start,
      });

      reviewStatus = {
        eligible_appointment_id: latestCompletedAppointment.id,
        has_review: Boolean(existingReview),
        rating: existingReview?.rating ?? null,
        service_label: meta.shortLabel,
      };
    }

    // 3. Try V3 Dual-Clinic SIGNED_LOCKED Encounters FIRST (strictly isolated, never leaks practitioner scripts!)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let protocolData: any = null;
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const [tsPtRes, hpPtRes] = await Promise.all([
        (admin as any)
          .from('ts_patients')
          .select('id')
          .eq('legacy_patient_id', patient.id)
          .maybeSingle(),
        (admin as any)
          .from('hp_patients')
          .select('id')
          .eq('legacy_patient_id', patient.id)
          .maybeSingle(),
      ]);

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const candidateEncounters: Array<{ domain: 'totok_saraf' | 'hipnoterapi'; enc: any; firstBaseline: number | null }> = [];

      if (tsPtRes?.data?.id) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: tsEncs } = await (admin as any)
          .from('ts_encounters')
          .select('*')
          .eq('ts_patient_id', tsPtRes.data.id)
          .eq('status', 'SIGNED_LOCKED')
          .order('visit_number', { ascending: false });

        if (Array.isArray(tsEncs) && tsEncs.length > 0) {
          const oldest = tsEncs[tsEncs.length - 1];
          const baseline =
            typeof oldest?.subjective_json?.vas_score === 'number'
              ? oldest.subjective_json.vas_score
              : null;
          candidateEncounters.push({
            domain: 'totok_saraf',
            enc: tsEncs[0],
            firstBaseline: baseline,
          });
        }
      }

      if (hpPtRes?.data?.id) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: hpEncs } = await (admin as any)
          .from('hp_encounters')
          .select('*')
          .eq('hp_patient_id', hpPtRes.data.id)
          .eq('status', 'SIGNED_LOCKED')
          .order('visit_number', { ascending: false });

        if (Array.isArray(hpEncs) && hpEncs.length > 0) {
          const oldest = hpEncs[hpEncs.length - 1];
          const baseline =
            typeof oldest?.client_intake_json?.suds_pre === 'number'
              ? oldest.client_intake_json.suds_pre
              : null;
          candidateEncounters.push({
            domain: 'hipnoterapi',
            enc: hpEncs[0],
            firstBaseline: baseline,
          });
        }
      }

      if (candidateEncounters.length > 0) {
        candidateEncounters.sort((a, b) => {
          const tA = new Date(a.enc.signed_at || a.enc.encounter_date || 0).getTime();
          const tB = new Date(b.enc.signed_at || b.enc.encounter_date || 0).getTime();
          return tB - tA;
        });
        const newest = candidateEncounters[0];
        protocolData = mapV3EncounterToPortalData({
          domain: newest.domain,
          encounter: newest.enc,
          firstBaselineScore: newest.firstBaseline,
        });
      }
    } catch {
      // If 008 dual-clinic tables aren't present, silently fall back to legacy clinical_protocols
    }

    // 4. Fallback to legacy clinical_protocols (HUMAN-IN-THE-LOOP RULE: ONLY return if PUBLISHED)
    if (!protocolData) {
      const { data: rawProtocol } = await admin
        .from('clinical_protocols')
        .select('id, status, domain_scores_json, final_protocol_json, safety_audit_json, patient_friendly_summary, published_at')
        .eq('patient_id', patient.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const protocolRecord: any = rawProtocol;

      if (protocolRecord && protocolRecord.status === 'PUBLISHED') {
        let protocolPhases = [];
        let patientGuide = null;

        if (Array.isArray(protocolRecord.final_protocol_json)) {
          protocolPhases = protocolRecord.final_protocol_json;
        } else if (protocolRecord.final_protocol_json && typeof protocolRecord.final_protocol_json === 'object') {
          const fp = protocolRecord.final_protocol_json;
          protocolPhases = fp.phases || [];
          patientGuide = fp.patient_guide || null;
        }

        protocolData = {
          status: 'PUBLISHED',
          source_version: 'V2',
          domain_scores: protocolRecord.domain_scores_json,
          protocol_phases: protocolPhases,
          patient_guide: patientGuide,
          safety_audit: protocolRecord.safety_audit_json,
          summary: protocolRecord.patient_friendly_summary,
          published_at: protocolRecord.published_at,
        };
      } else {
        protocolData = {
          status: 'WAITING_REVIEW',
          message:
            'Peta Pemulihan 21 Hari Anda sedang disusun dan diverifikasi langsung oleh Praktisi Ruang Pulih Makassar. Panduan akan otomatis terbuka begitu sesi ditutup oleh praktisi.',
        };
      }
    }

    // 5. Fetch Progress Logs for recovery trends
    const { data: rawLogs } = await admin
      .from('progress_logs')
      .select('id, pain_score, sleep_score, stress_score, adherence_pct, patient_note, ai_adaptation_alert, systolic_bp, diastolic_bp, blood_sugar_mgdl, blood_sugar_context, completed_habits_json, logged_at')
      .eq('patient_id', patient.id)
      .order('logged_at', { ascending: true })
      .limit(30);

    return NextResponse.json(
      {
        success: true,
        patient: {
          id: patient.id,
          full_name: patient.full_name,
          magic_token: patient.magic_token,
        },
        appointment: displayAppointment,
        active_appointment: activeAppointment,
        review_status: reviewStatus,
        protocol: protocolData,
        progress_logs: rawLogs || [],
      },
      {
        headers: {
          'Cache-Control': 'no-store, max-age=0',
        },
      }
    );
  } catch (err) {
    console.error('[Patient Portal API] Error:', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan sistem saat mengambil data portal pasien.' },
      { status: 500 }
    );
  }
}
