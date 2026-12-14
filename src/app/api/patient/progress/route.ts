import { NextResponse } from 'next/server';
import { z } from 'zod';
import { cookies } from 'next/headers';
import { createAdminClient } from '@/lib/supabase/server';
import { verifyPatientSession } from '@/lib/patient/auth';
import { runAgent7Monitor, type ProgressLogItem } from '@/lib/agents/agent7-monitor';
import { getPractitionerWaNumber } from '@/lib/wa/receptionist-engine';
import { sendWhatsAppViaFonnte } from '@/lib/wa/fonnte';

export const dynamic = 'force-dynamic';

const ProgressCheckInSchema = z.object({
  magic_token: z.string().min(6, 'Token pasien tidak valid'),
  pain_score: z.number().int().min(1).max(10),
  sleep_score: z.number().int().min(1).max(10),
  stress_score: z.number().int().min(1).max(10),
  adherence_pct: z.number().int().min(0).max(100).default(100),
  patient_note: z.string().max(500).optional().default(''),
  systolic_bp: z.number().int().min(60).max(260).optional().nullable(),
  diastolic_bp: z.number().int().min(40).max(160).optional().nullable(),
  blood_sugar_mgdl: z.number().int().min(30).max(600).optional().nullable(),
  blood_sugar_context: z.enum(['PUASA', 'SEWAKTU', '2_JAM_PP']).optional().nullable(),
  completed_habits_json: z.array(z.string()).optional().default([]),
});

export async function POST(request: Request) {
  try {
    const json = await request.json();
    const payload = ProgressCheckInSchema.parse(json);

    // Verify session
    const cookieStore = await cookies();
    const sessionCookie = cookieStore.get('rp_patient_session')?.value;
    const isValid = verifyPatientSession(payload.magic_token, sessionCookie);

    if (!isValid) {
      return NextResponse.json(
        { error: 'Sesi tidak valid atau telah kedaluwarsa.', code: 'UNAUTHORIZED' },
        { status: 401 }
      );
    }

    const admin = createAdminClient();

    // Fetch patient
    const { data: patient, error: patientErr } = await admin
      .from('patients')
      .select('id, full_name, magic_token')
      .eq('magic_token', payload.magic_token)
      .single();

    if (patientErr || !patient) {
      return NextResponse.json(
        { error: 'Data pasien tidak ditemukan.' },
        { status: 404 }
      );
    }

    // Fetch historical progress logs
    const { data: rawHistory } = await admin
      .from('progress_logs')
      .select('pain_score, sleep_score, stress_score, adherence_pct, patient_note, logged_at')
      .eq('patient_id', patient.id)
      .order('logged_at', { ascending: true });

    const history: ProgressLogItem[] = (rawHistory || []).map((h) => ({
      pain_score: h.pain_score,
      sleep_score: h.sleep_score,
      stress_score: h.stress_score,
      adherence_pct: h.adherence_pct,
      patient_note: h.patient_note,
      logged_at: h.logged_at,
    }));

    // Run Agent 7 Monitor (Hybrid Rule Engine + Gemini Flash)
    const currentItem: ProgressLogItem = {
      pain_score: payload.pain_score,
      sleep_score: payload.sleep_score,
      stress_score: payload.stress_score,
      adherence_pct: payload.adherence_pct,
      patient_note: payload.patient_note,
      systolic_bp: payload.systolic_bp,
      diastolic_bp: payload.diastolic_bp,
      blood_sugar_mgdl: payload.blood_sugar_mgdl,
      blood_sugar_context: payload.blood_sugar_context,
      completed_habits_json: payload.completed_habits_json,
      logged_at: new Date().toISOString(),
    };

    const adaptationResult = await runAgent7Monitor({
      currentLog: currentItem,
      history,
      patientName: patient.full_name,
    });

    // Save to progress_logs
    const { data: insertedLog, error: insertErr } = await admin
      .from('progress_logs')
      .insert({
        patient_id: patient.id,
        pain_score: payload.pain_score,
        sleep_score: payload.sleep_score,
        stress_score: payload.stress_score,
        adherence_pct: payload.adherence_pct,
        patient_note: payload.patient_note || null,
        ai_adaptation_alert: adaptationResult.alert_message || null,
        alert_acknowledged: false,
        systolic_bp: payload.systolic_bp || null,
        diastolic_bp: payload.diastolic_bp || null,
        blood_sugar_mgdl: payload.blood_sugar_mgdl || null,
        blood_sugar_context: payload.blood_sugar_context || null,
        completed_habits_json: payload.completed_habits_json || [],
      })
      .select('id, logged_at')
      .single();

    if (insertErr) {
      console.error('[Progress Check-in API] Insert error:', insertErr);
      return NextResponse.json(
        { error: 'Gagal menyimpan check-in harian.' },
        { status: 500 }
      );
    }

    // Immediate WA notification to practitioner if Agent 7 flags a RED alert (pain >= 8, BP >= 180/120, BS critical)
    if (adaptationResult.alert_level === 'RED' && process.env.FONNTE_TOKEN) {
      const practitionerPhone = getPractitionerWaNumber();
      if (practitionerPhone) {
        const bpStr =
          payload.systolic_bp && payload.diastolic_bp
            ? `${payload.systolic_bp}/${payload.diastolic_bp} mmHg`
            : '-';
        const bsStr = payload.blood_sugar_mgdl ? `${payload.blood_sugar_mgdl} mg/dL` : '-';
        const alertMsg = `🚨 *ALERT DARURAT PASIEN (AGENT 7)*\n\nNama: *${patient.full_name}*\nSkala Nyeri: ${payload.pain_score}/10 | Tidur: ${payload.sleep_score}/10 | Stres: ${payload.stress_score}/10\nTensi: ${bpStr} | Gula Darah: ${bsStr}\nCatatan Pasien: ${payload.patient_note || '-'}\n\nRingkasan Alert: ${adaptationResult.alert_message || 'Butuh evaluasi segera'}\n\nMohon segera hubungi pasien atau pantau via dashboard admin Ruang Pulih.`;
        try {
          await sendWhatsAppViaFonnte({
            target: practitionerPhone,
            message: alertMsg,
            timeoutMs: 4000,
          });
        } catch (waErr) {
          console.warn('[Progress API] Failed to notify practitioner on RED alert:', waErr);
        }
      }
    }

    return NextResponse.json({
      success: true,
      log_id: insertedLog.id,
      logged_at: insertedLog.logged_at,
      adaptation_alert: adaptationResult.alert_message,
      alert_level: adaptationResult.alert_level,
      urgent_patient_warning: adaptationResult.urgent_patient_warning || null,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Format data check-in tidak valid', details: err.errors },
        { status: 400 }
      );
    }
    console.error('[Progress Check-in API] Unexpected error:', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan sistem saat menyimpan progres.' },
      { status: 500 }
    );
  }
}
