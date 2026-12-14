import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/server';
import type { Json } from '@/types/database';
import { runClinicalOrchestrator } from '@/lib/agents/orchestrator';
import type { PatientContext } from '@/lib/agents/agent0-gatekeeper';
import type { ClinicAssessmentData } from '@/lib/ai/clinical-knowledge';
import { stripServiceMetaTag } from '@/lib/utils/service-meta';
import { isAuthenticatedAdminSession } from '@/lib/auth/admin-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60; // Extend Vercel / serverless runtime execution timeout to 60s

const TOTAL_WALL_CLOCK_BUDGET_MS = 42_000;
const DB_SAVE_RESERVE_MS = 4_000;
const MAX_AI_BUDGET_MS = 38_000;

const SynthesizeRequestSchema = z.object({
  patient_id: z.string().uuid('ID Pasien tidak valid'),
  intake_id: z.string().uuid().optional().nullable(),
  clinic_assessment: z.any().optional(),
});

export async function POST(request: Request) {
  const startedAt = Date.now();
  try {
    const isAdmin = await isAuthenticatedAdminSession();
    if (!isAdmin) {
      return NextResponse.json(
        { error: 'Akses ditolak: Autentikasi praktisi diperlukan.', code: 'UNAUTHORIZED' },
        { status: 401 }
      );
    }

    const json = await request.json();
    const payload = SynthesizeRequestSchema.parse(json);

    const admin = createAdminClient();

    // 1. Fetch patient profile, latest intake, and latest appointment/triage in PARALLEL
    let intakeQuery = admin
      .from('patient_intakes')
      .select('*')
      .eq('patient_id', payload.patient_id);

    if (payload.intake_id) {
      intakeQuery = intakeQuery.eq('id', payload.intake_id);
    }

    const [
      { data: patient, error: patientError },
      { data: intake },
      { data: appointment },
    ] = await Promise.all([
      admin
        .from('patients')
        .select('id, full_name, age, whatsapp, address, magic_token, pin_last4')
        .eq('id', payload.patient_id)
        .single(),
      intakeQuery.order('created_at', { ascending: false }).limit(1).maybeSingle(),
      admin
        .from('appointments')
        .select('id, lead_id, package_type, notes, leads_triage(*)')
        .eq('patient_id', payload.patient_id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    if (patientError || !patient) {
      return NextResponse.json(
        { error: 'Data pasien tidak ditemukan.', code: 'PATIENT_NOT_FOUND' },
        { status: 404 }
      );
    }

    const lead = appointment?.leads_triage as unknown as {
      complaint_category?: string;
      duration?: string;
      disrupted_activity?: string;
    } | null;

    // Extract clinical_intake & clinic_assessment if present in JSONB columns
    const atmJson = (intake?.atm_timeline_json as Record<string, unknown>) || {};
    const vitalsJson = (intake?.practitioner_vitals_json as Record<string, unknown>) || {};
    const clinicalIntakeData = (atmJson.clinical_intake as PatientContext['clinical_intake']) || undefined;
    const storedClinicAssessment =
      (payload.clinic_assessment as ClinicAssessmentData | undefined) ||
      (vitalsJson.clinic_assessment as ClinicAssessmentData | undefined) ||
      (atmJson.clinic_assessment as ClinicAssessmentData | undefined) ||
      undefined;

    // Extract complaint text prioritizing clinic assessment, then lead triage, then clean booking notes
    const cleanApptNotes = stripServiceMetaTag(appointment?.notes);
    const resolvedComplaint =
      storedClinicAssessment?.chief_complaint_note ||
      (storedClinicAssessment?.complaint_areas && storedClinicAssessment.complaint_areas.length > 0
        ? storedClinicAssessment.complaint_areas.join(', ')
        : '') ||
      lead?.complaint_category ||
      cleanApptNotes ||
      'Keluhan umum';

    // 4. Construct PatientContext (never blocks when pre-visit intake is absent)
    const ctx: PatientContext = {
      full_name: patient.full_name,
      age: storedClinicAssessment?.age ?? patient.age,
      complaint_category: resolvedComplaint,
      duration:
        storedClinicAssessment?.duration_category ||
        lead?.duration ||
        clinicalIntakeData?.lama_keluhan ||
        'Tidak dicatat',
      disrupted_activity:
        lead?.disrupted_activity ||
        clinicalIntakeData?.tingkat_gangguan ||
        (storedClinicAssessment?.occupation_activity || []).join(', ') ||
        'Aktivitas harian',
      red_flag_checklist: [
        ...((intake?.red_flag_checklist as string[]) || []),
        ...(storedClinicAssessment?.red_flag_symptoms || []),
      ],
      has_red_flag: Boolean(
        intake?.has_red_flag ||
          (storedClinicAssessment?.red_flag_symptoms &&
            storedClinicAssessment.red_flag_symptoms.length > 0)
      ),
      medications_json: (intake?.medications_json as unknown[]) || [],
      lab_results_json: (intake?.lab_results_json as unknown[]) || [],
      atm_timeline_json: atmJson,
      lifestyle_json: (intake?.lifestyle_json as Record<string, unknown>) || {},
      autonomic_mindbody_json: (intake?.autonomic_mindbody_json as Record<string, unknown>) || {},
      somatic_pain_map: (intake?.somatic_pain_map as Record<string, unknown>) || {},
      voice_transcript: intake?.voice_transcript || '',
      practitioner_vitals_json: vitalsJson,
      practitioner_notes: storedClinicAssessment?.practitioner_notes || intake?.practitioner_notes || '',
      clinic_assessment: storedClinicAssessment,
      clinical_intake: clinicalIntakeData,
    };

    const confidenceScore = storedClinicAssessment ? 95 : intake?.confidence_score || 85;

    // 5. Run Single-Pass Clinical Orchestrator (Dewan Pakar AI V2) within strict 42s wall-clock budget
    const elapsedBeforeAi = Date.now() - startedAt;
    const aiBudgetMs = Math.max(
      0,
      Math.min(MAX_AI_BUDGET_MS, TOTAL_WALL_CLOCK_BUDGET_MS - elapsedBeforeAi - DB_SAVE_RESERVE_MS)
    );

    const consensusOutput = await runClinicalOrchestrator(ctx, {
      confidence_score: confidenceScore,
      total_budget_ms: aiBudgetMs,
    });

    const resolvedSource =
      consensusOutput.meta.source ||
      (consensusOutput.meta.generation_source === 'GEMINI_LIVE'
        ? 'gemini_live'
        : 'grounded_fallback');
    const totalElapsedMs = Date.now() - startedAt;
    consensusOutput.meta.source = resolvedSource;
    consensusOutput.meta.elapsed_ms = totalElapsedMs;

    // 6. Save result to clinical_protocols table with status = 'DRAFT_REVIEW'
    // Backward-compatible JSON: store phases, patient_guide, council_v2, and meta inside final_protocol_json
    const storedFinalProtocol = {
      phases: consensusOutput.protocol_phases,
      patient_guide: consensusOutput.patient_guide,
      council_v2: consensusOutput.council_v2 || null,
      meta: {
        generation_source: consensusOutput.meta.generation_source,
        source: resolvedSource,
        model_used: consensusOutput.meta.model_used,
        fallback_reason: consensusOutput.meta.fallback_reason || null,
        elapsed_ms: totalElapsedMs,
      },
    };

    const { data: savedProtocol, error: saveError } = await admin
      .from('clinical_protocols')
      .insert({
        patient_id: payload.patient_id,
        intake_id: intake?.id || null,
        red_flag_status: consensusOutput.red_flag_detected,
        red_flag_message: consensusOutput.red_flag_action,
        domain_scores_json: consensusOutput.domain_scores,
        agent_outputs_json: consensusOutput.root_cause_matrix,
        safety_audit_json: consensusOutput.safety_audit,
        final_protocol_json: storedFinalProtocol as unknown as Json,
        practitioner_summary: consensusOutput.practitioner_summary,
        patient_friendly_summary: consensusOutput.patient_friendly_summary,
        loops_executed: consensusOutput.meta.loops_executed,
        status: 'DRAFT_REVIEW',
      })
      .select('id, status, created_at')
      .single();

    if (saveError) {
      console.error('[Synthesize API] Failed to save protocol:', saveError);
    }

    return NextResponse.json({
      success: true,
      source: resolvedSource,
      elapsed_ms: Date.now() - startedAt,
      protocol_id: savedProtocol?.id || null,
      protocol: consensusOutput,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Validasi form gagal', details: err.errors },
        { status: 400 }
      );
    }
    console.error('[Synthesize API] Unexpected error:', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan sistem saat menjalankan Dewan Pakar AI.' },
      { status: 500 }
    );
  }
}
