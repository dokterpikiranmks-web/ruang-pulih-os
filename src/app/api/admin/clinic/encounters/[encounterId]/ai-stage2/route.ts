import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/server';
import { isDualClinicTableMissingError } from '@/lib/clinic/dual-clinic';
import { checkEncounterMutationGuard } from '@/lib/clinic/encounters';
import {
  HypnoStage1Schema,
  runHypnoStage2ScriptAndMap,
  runTotokStage2Protocol,
  STAGE_WALL_CLOCK_BUDGET_MS,
  TotokStage1Schema,
} from '@/lib/ai/v3/staged-engine';

export const runtime = 'nodejs';
export const maxDuration = 60;
export const dynamic = 'force-dynamic';

const Stage2RequestSchema = z.object({
  domain: z.enum(['totok_saraf', 'hipnoterapi']),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ encounterId: string }> }
) {
  try {
    const { encounterId } = await context.params;
    const json = await request.json();
    const { domain } = Stage2RequestSchema.parse(json);

    const admin = createAdminClient();
    const isHipno = domain === 'hipnoterapi';
    const encounterTable = isHipno ? 'hp_encounters' : 'ts_encounters';
    const patientTable = isHipno ? 'hp_patients' : 'ts_patients';
    const fkCol = isHipno ? 'hp_patient_id' : 'ts_patient_id';

    // 1. Load active encounter
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: encounter, error: encErr } = await (admin as any)
      .from(encounterTable)
      .select('*')
      .eq('id', encounterId)
      .maybeSingle();

    if (encErr) {
      if (isDualClinicTableMissingError(encErr)) {
        return NextResponse.json(
          {
            ok: false,
            migration_required: true,
            error: 'Jalankan migrasi SQL 008_dual_clinic_v3.sql di Supabase SQL Editor terlebih dahulu.',
          },
          { status: 409 }
        );
      }
      return NextResponse.json(
        { ok: false, error: 'Gagal memuat catatan kunjungan.', details: encErr.message },
        { status: 500 }
      );
    }

    if (!encounter) {
      return NextResponse.json(
        { ok: false, error: 'Catatan kunjungan tidak ditemukan.' },
        { status: 404 }
      );
    }

    // 2. Enforce SIGNED_LOCKED protection (HTTP 409)
    const guard = checkEncounterMutationGuard({
      currentStatus: encounter.status,
      action: 'update',
    });
    if (!guard.allowed) {
      return NextResponse.json(
        { ok: false, error: guard.error, code: guard.code },
        { status: guard.statusCode }
      );
    }

    // 3. Verify Stage 1 exists before running Stage 2
    const rawStage1 = isHipno ? encounter.ai_formulation_json : encounter.ai_reasoning_json;
    const parsedStage1 = isHipno
      ? HypnoStage1Schema.safeParse(rawStage1)
      : TotokStage1Schema.safeParse(rawStage1);

    if (!parsedStage1.success) {
      return NextResponse.json(
        {
          ok: false,
          code: 'STAGE1_REQUIRED',
          error:
            'Hasil Analisa AI Tahap 1 belum tersedia pada kunjungan ini. Jalankan Tahap 1 terlebih dahulu sebelum menyusun Tahap 2.',
        },
        { status: 400 }
      );
    }

    const ownerPatientId = encounter[fkCol];
    const visitNumber = Number(encounter.visit_number || 1);

    // 4. Load patient profile & previous encounter in parallel
    const [patientRes, prevEncRes] = await Promise.all([
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (admin as any).from(patientTable).select('*').eq('id', ownerPatientId).maybeSingle(),
      visitNumber > 1
        ? // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (admin as any)
            .from(encounterTable)
            .select('*')
            .eq(fkCol, ownerPatientId)
            .lt('visit_number', visitNumber)
            .order('visit_number', { ascending: false })
            .limit(1)
        : Promise.resolve({ data: [], error: null }),
    ]);

    const patient = patientRes.data || { full_name: 'Pasien Klinik', mrn: null, age: null, gender: null };
    const prevEnc = Array.isArray(prevEncRes.data) ? prevEncRes.data[0] || null : null;

    let longitudinalHomeLogs: Array<{
      pain_score: number;
      sleep_score: number;
      stress_score: number;
      systolic_bp?: number | null;
      diastolic_bp?: number | null;
      blood_sugar_mgdl?: number | null;
      logged_at: string;
    }> = [];
    if (patient.legacy_patient_id) {
      const { data: logs } = await admin
        .from('progress_logs')
        .select('pain_score, sleep_score, stress_score, systolic_bp, diastolic_bp, blood_sugar_mgdl, logged_at')
        .eq('patient_id', patient.legacy_patient_id)
        .order('logged_at', { ascending: false })
        .limit(5);
      longitudinalHomeLogs = logs || [];
    }

    const masterMedHist =
      typeof patient.medical_history_json?.summary === 'string'
        ? patient.medical_history_json.summary
        : null;

    // 5. Execute Domain-Isolated Stage 2 Generator + Quality Critic
    if (isHipno) {
      const stage1Validated = HypnoStage1Schema.parse(rawStage1);
      const result = await runHypnoStage2ScriptAndMap(
        {
          patient: {
            full_name: patient.full_name,
            mrn: patient.mrn,
            age: patient.age,
            gender: patient.gender,
          },
          visitNumber,
          intake: encounter.client_intake_json || {},
          mindProfile: {
            vakog_dominant: patient.vakog_dominant || undefined,
            safe_place_description: patient.safe_place_description || undefined,
            value_preference: patient.value_preference || undefined,
            ...(encounter.mind_profile_json || {}),
          },
          safety: {
            psychiatric_meds_notes: patient.psychiatric_meds_notes || undefined,
            ...(encounter.safety_screening_json || {}),
          },
          previousEncounter: prevEnc
            ? {
                visit_number: prevEnc.visit_number,
                encounter_date: prevEnc.encounter_date,
                suds_pre: prevEnc.client_intake_json?.suds_pre ?? null,
                suds_post: prevEnc.suds_post ?? null,
                anchor_cue_established: prevEnc.anchor_cue_established ?? null,
                session_response_notes: prevEnc.session_response_notes ?? null,
              }
            : null,
          longitudinalHomeLogs,
        },
        stage1Validated,
        { budgetMs: STAGE_WALL_CLOCK_BUDGET_MS }
      );

      const storedPayload = {
        ...result.data,
        quality_audit: result.quality_audit || null,
        _meta: {
          source: result.source,
          model: result.model,
          elapsed_ms: result.elapsed_ms,
          generated_at: new Date().toISOString(),
        },
      };

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (admin as any)
        .from('hp_encounters')
        .update({ ai_script_protocol_json: storedPayload })
        .eq('id', encounterId);

      return NextResponse.json({
        ok: true,
        stage: 2,
        domain,
        source: result.source,
        model: result.model,
        elapsed_ms: result.elapsed_ms,
        quality_audit: result.quality_audit,
        data: result.data,
      });
    } else {
      const stage1Validated = TotokStage1Schema.parse(rawStage1);
      const result = await runTotokStage2Protocol(
        {
          patient: {
            full_name: patient.full_name,
            mrn: patient.mrn,
            age: patient.age,
            gender: patient.gender,
          },
          visitNumber,
          subjective: encounter.subjective_json || {},
          objective: encounter.objective_json || {},
          safety: encounter.safety_screening_json || {},
          lifestyle: encounter.lifestyle_json || {},
          previousEncounter: prevEnc
            ? {
                visit_number: prevEnc.visit_number,
                encounter_date: prevEnc.encounter_date,
                vas_pre: prevEnc.subjective_json?.vas_score ?? null,
                vas_post: prevEnc.post_session_vas ?? null,
                practitioner_execution_notes: prevEnc.practitioner_execution_notes ?? null,
              }
            : null,
          longitudinalHomeLogs,
          masterMedicalHistory: masterMedHist,
        },
        stage1Validated,
        { budgetMs: STAGE_WALL_CLOCK_BUDGET_MS }
      );

      const storedPayload = {
        ...result.data,
        quality_audit: result.quality_audit || null,
        _meta: {
          source: result.source,
          model: result.model,
          elapsed_ms: result.elapsed_ms,
          generated_at: new Date().toISOString(),
        },
      };

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (admin as any)
        .from('ts_encounters')
        .update({ ai_protocol_json: storedPayload })
        .eq('id', encounterId);

      return NextResponse.json({
        ok: true,
        stage: 2,
        domain,
        source: result.source,
        model: result.model,
        elapsed_ms: result.elapsed_ms,
        quality_audit: result.quality_audit,
        data: result.data,
      });
    }
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { ok: false, error: err.errors[0]?.message || 'Payload Stage 2 tidak valid.' },
        { status: 400 }
      );
    }
    console.error('[V3 AI Stage 2 API] Unexpected error:', err);
    return NextResponse.json(
      { ok: false, error: 'Terjadi kesalahan server saat menjalankan Penyusunan Protokol Tahap 2.' },
      { status: 500 }
    );
  }
}
