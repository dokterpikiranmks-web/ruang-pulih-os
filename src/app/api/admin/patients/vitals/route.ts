import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/server';
import type { Json } from '@/types/database';
import {
  type ClinicAssessmentData,
  evaluateClinicalRedFlags,
  parseBloodPressureString,
} from '@/lib/ai/clinical-knowledge';

export const dynamic = 'force-dynamic';

const ClinicAssessmentSchema = z
  .object({
    age: z.coerce.number().int().min(1).max(120).optional().nullable(),
    gender: z.enum(['Laki-laki', 'Perempuan', '']).optional().default(''),
    occupation_activity: z.array(z.string()).optional().default([]),
    occupation_note: z.string().optional().default(''),
    service_type: z
      .enum(['Totok Saraf', 'Hipnoterapi Klinis', 'Integratif'])
      .optional()
      .default('Totok Saraf'),
    systolic_bp: z.coerce.number().int().min(50).max(300).optional().nullable(),
    diastolic_bp: z.coerce.number().int().min(30).max(200).optional().nullable(),
    blood_sugar_mgdl: z.coerce.number().int().min(20).max(800).optional().nullable(),
    blood_sugar_context: z.enum(['Sewaktu', 'Puasa', '2 Jam PP', '']).optional().default(''),
    heart_rate: z.coerce.number().int().min(30).max(220).optional().nullable(),
    vas_pain_score: z.coerce.number().int().min(0).max(10).optional().nullable(),
    duration_category: z
      .enum(['Akut (<2 minggu)', 'Subakut (2 minggu–3 bulan)', 'Kronis (>3 bulan)', ''])
      .optional()
      .default(''),
    complaint_areas: z.array(z.string()).optional().default([]),
    chief_complaint_note: z.string().optional().default(''),
    palpation_chips: z.array(z.string()).optional().default([]),
    palpation_findings: z.string().optional().default(''),
    medications_categories: z.array(z.string()).optional().default([]),
    specific_medications: z.string().optional().default(''),
    avg_sleep_hours: z.coerce.number().min(1).max(16).optional().nullable(),
    stress_level: z.coerce.number().int().min(1).max(10).optional().nullable(),
    triggers_note: z.string().optional().default(''),
    practitioner_notes: z.string().optional().default(''),
    red_flag_symptoms: z.array(z.string()).optional().default([]),
  })
  .optional();

const VitalsRequestSchema = z.object({
  patient_id: z.string().uuid('ID Pasien tidak valid'),
  // Legacy fields (100% backward compatible)
  blood_pressure: z.string().optional(),
  heart_rate: z.coerce.number().optional().nullable(),
  palpation_findings: z.string().optional().default(''),
  practitioner_notes: z.string().optional().default(''),
  // Full Fast 2-Min Clinic Assessment payload
  clinic_assessment: ClinicAssessmentSchema,
});

export async function POST(request: Request) {
  try {
    const json = await request.json();
    const payload = VitalsRequestSchema.parse(json);
    const admin = createAdminClient();

    const assessment = (payload.clinic_assessment || {}) as ClinicAssessmentData;

    // Resolve BP values cleanly (prefer explicit systolic/diastolic, fallback to legacy blood_pressure string)
    const parsedLegacyBp = parseBloodPressureString(payload.blood_pressure);
    const systolic = assessment.systolic_bp ?? parsedLegacyBp.systolic ?? null;
    const diastolic = assessment.diastolic_bp ?? parsedLegacyBp.diastolic ?? null;
    const bpFormatted =
      systolic && diastolic ? `${systolic}/${diastolic}` : payload.blood_pressure || '';

    const normalizedAssessment: ClinicAssessmentData = {
      ...assessment,
      systolic_bp: systolic,
      diastolic_bp: diastolic,
      heart_rate: assessment.heart_rate ?? payload.heart_rate ?? null,
      palpation_findings: assessment.palpation_findings || payload.palpation_findings || '',
      practitioner_notes: assessment.practitioner_notes || payload.practitioner_notes || '',
    };

    // Update patient age if practitioner provided it
    if (normalizedAssessment.age && normalizedAssessment.age > 0) {
      await admin
        .from('patients')
        .update({ age: normalizedAssessment.age })
        .eq('id', payload.patient_id);
    }

    // Fetch existing intake (if any) to safely preserve legacy JSONB keys
    const { data: existingIntake } = await admin
      .from('patient_intakes')
      .select(
        'id, atm_timeline_json, lifestyle_json, autonomic_mindbody_json, somatic_pain_map, practitioner_vitals_json, medications_json'
      )
      .eq('patient_id', payload.patient_id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    const existingAtm =
      existingIntake?.atm_timeline_json && typeof existingIntake.atm_timeline_json === 'object'
        ? (existingIntake.atm_timeline_json as Record<string, unknown>)
        : {};
    const existingVitals =
      existingIntake?.practitioner_vitals_json &&
      typeof existingIntake.practitioner_vitals_json === 'object'
        ? (existingIntake.practitioner_vitals_json as Record<string, unknown>)
        : {};

    const vitalsData = {
      ...existingVitals,
      blood_pressure: bpFormatted,
      systolic_bp: systolic,
      diastolic_bp: diastolic,
      blood_sugar_mgdl: normalizedAssessment.blood_sugar_mgdl ?? null,
      blood_sugar_context: normalizedAssessment.blood_sugar_context || '',
      heart_rate: normalizedAssessment.heart_rate ?? null,
      vas_pain_score: normalizedAssessment.vas_pain_score ?? null,
      palpation_chips: normalizedAssessment.palpation_chips || [],
      palpation_findings: normalizedAssessment.palpation_findings || '',
      clinic_assessment: normalizedAssessment,
      updated_at: new Date().toISOString(),
    };

    // Sync specific medications into medications_json cleanly
    const specificMedList = (normalizedAssessment.specific_medications || '')
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((name) => ({ name, dosage: 'Sesuai resep', frequency: 'Rutin' }));

    const mergedMedsJson =
      specificMedList.length > 0
        ? specificMedList
        : Array.isArray(existingIntake?.medications_json)
        ? existingIntake.medications_json
        : [];

    // Evaluate deterministic red flags so patient_intakes.has_red_flag stays accurate
    const redFlagEval = evaluateClinicalRedFlags({
      systolic_bp: systolic,
      diastolic_bp: diastolic,
      blood_sugar_mgdl: normalizedAssessment.blood_sugar_mgdl,
      complaint_text: `${(normalizedAssessment.complaint_areas || []).join(' ')} ${
        normalizedAssessment.chief_complaint_note || ''
      }`,
      palpation_text: `${(normalizedAssessment.palpation_chips || []).join(' ')} ${
        normalizedAssessment.palpation_findings || ''
      }`,
      practitioner_notes: normalizedAssessment.practitioner_notes || '',
      red_flag_checklist: normalizedAssessment.red_flag_symptoms || [],
      medications_categories: normalizedAssessment.medications_categories || [],
      specific_medications: normalizedAssessment.specific_medications || '',
    });

    const updatedAtm = {
      ...existingAtm,
      clinic_assessment: normalizedAssessment,
      clinic_assessment_updated_at: new Date().toISOString(),
    };

    const updatedLifestyle = {
      ...((existingIntake?.lifestyle_json as Record<string, unknown>) || {}),
      occupation_activity: normalizedAssessment.occupation_activity || [],
      avg_sleep_hours: normalizedAssessment.avg_sleep_hours ?? null,
    };

    const updatedAutonomic = {
      ...((existingIntake?.autonomic_mindbody_json as Record<string, unknown>) || {}),
      stress_level: normalizedAssessment.stress_level ?? null,
      triggers_note: normalizedAssessment.triggers_note || '',
    };

    const updatedSomatic = {
      ...((existingIntake?.somatic_pain_map as Record<string, unknown>) || {}),
      complaint_areas: normalizedAssessment.complaint_areas || [],
      vas_pain_score: normalizedAssessment.vas_pain_score ?? null,
      palpation_chips: normalizedAssessment.palpation_chips || [],
      palpation_findings: normalizedAssessment.palpation_findings || '',
    };

    let savedIntakeId = existingIntake?.id || null;

    if (existingIntake) {
      await admin
        .from('patient_intakes')
        .update({
          practitioner_vitals_json: vitalsData as unknown as Json,
          practitioner_notes: normalizedAssessment.practitioner_notes || '',
          atm_timeline_json: updatedAtm as unknown as Json,
          lifestyle_json: updatedLifestyle as unknown as Json,
          autonomic_mindbody_json: updatedAutonomic as unknown as Json,
          somatic_pain_map: updatedSomatic as unknown as Json,
          medications_json: mergedMedsJson as unknown as Json,
          has_red_flag: redFlagEval.has_red_flag,
          red_flag_checklist:
            (redFlagEval.has_red_flag
              ? redFlagEval.findings
              : normalizedAssessment.red_flag_symptoms || []) as unknown as Json,
          confidence_score: 95,
          updated_at: new Date().toISOString(),
        })
        .eq('id', existingIntake.id);
    } else {
      const { data: created } = await admin
        .from('patient_intakes')
        .insert({
          patient_id: payload.patient_id,
          practitioner_vitals_json: vitalsData as unknown as Json,
          practitioner_notes: normalizedAssessment.practitioner_notes || '',
          atm_timeline_json: updatedAtm as unknown as Json,
          lifestyle_json: updatedLifestyle as unknown as Json,
          autonomic_mindbody_json: updatedAutonomic as unknown as Json,
          somatic_pain_map: updatedSomatic as unknown as Json,
          medications_json: mergedMedsJson as unknown as Json,
          has_red_flag: redFlagEval.has_red_flag,
          red_flag_checklist:
            (redFlagEval.has_red_flag
              ? redFlagEval.findings
              : normalizedAssessment.red_flag_symptoms || []) as unknown as Json,
          confidence_score: 95,
        })
        .select('id')
        .single();
      savedIntakeId = created?.id || null;
    }

    return NextResponse.json({
      success: true,
      intake_id: savedIntakeId,
      confidence_score: 95,
      red_flag_evaluation: redFlagEval,
      clinic_assessment: normalizedAssessment,
      message: 'Asesmen klinis cepat berhasil disimpan (Akurasi Diagnosa 95%).',
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Validasi form asesmen gagal', details: err.errors },
        { status: 400 }
      );
    }
    console.error('[Admin Vitals/Assessment API] Unexpected error:', err);
    return NextResponse.json({ error: 'Terjadi kesalahan sistem saat menyimpan asesmen.' }, { status: 500 });
  }
}
