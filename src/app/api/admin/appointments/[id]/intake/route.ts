import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const AdminIntakeSchema = z.object({
  package_type: z
    .enum(['SINGLE_150K', 'PACKAGE_3X_400K', 'SINGLE_SESSION', 'PACKAGE_3_SESSIONS'])
    .optional(),
  clinical_intake: z
    .object({
      sifat_rasa_waktu: z.array(z.string()).default([]),
      lama_keluhan: z.string().default(''),
      pemicu_keluhan: z.array(z.string()).default([]),
      tidur_pencernaan: z.array(z.string()).default([]),
      kondisi_pikiran: z.array(z.string()).default([]),
      kebiasaan_harian: z.array(z.string()).default([]),
      obat_rutin_kondisi_khusus: z.array(z.string()).default([]),
      tingkat_gangguan: z.string().default(''),
      catatan_tambahan: z.string().optional().default(''),
    })
    .optional(),
  palpation_findings: z.string().optional().default(''),
  additional_vitals: z.record(z.any()).optional().default({}),
  practitioner_notes: z.string().optional().default(''),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const resolvedParams = await Promise.resolve(params);
    const appointmentId = resolvedParams.id;

    if (!appointmentId) {
      return NextResponse.json(
        { error: 'ID Reservasi tidak valid.' },
        { status: 400 }
      );
    }

    const json = await request.json();
    const payload = AdminIntakeSchema.parse(json);

    const admin = createAdminClient();

    // 1. Fetch appointment
    const { data: appointment, error: apptError } = await admin
      .from('appointments')
      .select('id, patient_id, notes')
      .eq('id', appointmentId)
      .maybeSingle();

    if (apptError || !appointment) {
      return NextResponse.json(
        { error: 'Data reservasi tidak ditemukan.' },
        { status: 404 }
      );
    }

    // 2. Fetch or create patient_intakes
    const { data: existingIntake } = await admin
      .from('patient_intakes')
      .select('id, atm_timeline_json, lifestyle_json, autonomic_mindbody_json, somatic_pain_map, practitioner_vitals_json, practitioner_notes')
      .eq('patient_id', appointment.patient_id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    const currentAtm =
      typeof existingIntake?.atm_timeline_json === 'object' && existingIntake.atm_timeline_json !== null
        ? existingIntake.atm_timeline_json
        : {};

    const updatedAtm = payload.clinical_intake
      ? {
          ...currentAtm,
          clinical_intake: payload.clinical_intake,
          admin_updated_at: new Date().toISOString(),
        }
      : currentAtm;

    const currentLifestyle =
      typeof existingIntake?.lifestyle_json === 'object' && existingIntake.lifestyle_json !== null
        ? existingIntake.lifestyle_json
        : {};

    const updatedLifestyle = payload.clinical_intake
      ? {
          ...currentLifestyle,
          tidur_pencernaan: payload.clinical_intake.tidur_pencernaan,
          kebiasaan_harian: payload.clinical_intake.kebiasaan_harian,
        }
      : currentLifestyle;

    const currentAutonomic =
      typeof existingIntake?.autonomic_mindbody_json === 'object' && existingIntake.autonomic_mindbody_json !== null
        ? existingIntake.autonomic_mindbody_json
        : {};

    const updatedAutonomic = payload.clinical_intake
      ? {
          ...currentAutonomic,
          kondisi_pikiran: payload.clinical_intake.kondisi_pikiran,
        }
      : currentAutonomic;

    const currentSomatic =
      typeof existingIntake?.somatic_pain_map === 'object' && existingIntake.somatic_pain_map !== null
        ? existingIntake.somatic_pain_map
        : {};

    const updatedSomatic = payload.palpation_findings
      ? {
          ...currentSomatic,
          palpation_findings: payload.palpation_findings,
        }
      : currentSomatic;

    const currentVitals =
      typeof existingIntake?.practitioner_vitals_json === 'object' && existingIntake.practitioner_vitals_json !== null
        ? existingIntake.practitioner_vitals_json
        : {};

    const updatedVitals = {
      ...currentVitals,
      ...payload.additional_vitals,
    };

    // Red flag safety check if clinical_intake provided
    let hasRedFlag = false;
    let redFlagList: string[] = [];
    if (payload.clinical_intake?.obat_rutin_kondisi_khusus) {
      redFlagList = payload.clinical_intake.obat_rutin_kondisi_khusus.filter((item) => {
        const lower = item.toLowerCase();
        return (
          lower.includes('pengencer darah') ||
          lower.includes('operasi tulang belakang') ||
          lower.includes('pasang pen') ||
          lower.includes('hamil')
        );
      });
      hasRedFlag = redFlagList.length > 0;
    }

    // Calculate dynamic confidence score (85% for complete Layer 2 intake, 95% if Layer 3 vitals already present)
    const hasVitalsRecorded = Boolean(
      (existingIntake?.practitioner_vitals_json && (existingIntake.practitioner_vitals_json as any).blood_pressure) ||
      payload.additional_vitals?.blood_pressure
    );
    const confidenceScore = hasVitalsRecorded ? 95 : 85;

    if (existingIntake) {
      await admin
        .from('patient_intakes')
        .update({
          atm_timeline_json: updatedAtm,
          lifestyle_json: updatedLifestyle,
          autonomic_mindbody_json: updatedAutonomic,
          somatic_pain_map: updatedSomatic,
          practitioner_vitals_json: updatedVitals,
          practitioner_notes: payload.practitioner_notes || existingIntake.practitioner_notes,
          has_red_flag: hasRedFlag,
          red_flag_checklist: redFlagList,
          confidence_score: confidenceScore,
          updated_at: new Date().toISOString(),
        })
        .eq('id', existingIntake.id);
    } else {
      await admin.from('patient_intakes').insert({
        patient_id: appointment.patient_id,
        atm_timeline_json: updatedAtm,
        lifestyle_json: updatedLifestyle,
        autonomic_mindbody_json: updatedAutonomic,
        somatic_pain_map: updatedSomatic,
        practitioner_vitals_json: updatedVitals,
        practitioner_notes: payload.practitioner_notes,
        has_red_flag: hasRedFlag,
        red_flag_checklist: redFlagList,
        confidence_score: confidenceScore,
      });
    }

    // 3. Update appointment notes & package_type (if provided)
    const intakeTag = '[Intake AI Lengkap (Diperbarui Praktisi)]';
    const currentNotes = appointment.notes || '';
    const updatedNotes = currentNotes.includes('[Intake AI')
      ? currentNotes
      : currentNotes ? `${currentNotes}\n${intakeTag}` : intakeTag;

    const apptUpdate: {
      notes?: string;
      package_type?: 'SINGLE_150K' | 'PACKAGE_3X_400K';
    } = { notes: updatedNotes };
    if (payload.package_type) {
      apptUpdate.package_type =
        payload.package_type === 'PACKAGE_3_SESSIONS' || payload.package_type === 'PACKAGE_3X_400K'
          ? 'PACKAGE_3X_400K'
          : 'SINGLE_150K';
    }

    await admin
      .from('appointments')
      .update(apptUpdate)
      .eq('id', appointment.id);

    return NextResponse.json({
      success: true,
      message: 'Data intake dan catatan praktisi berhasil diperbarui.',
      confidence_score: confidenceScore,
      intake: {
        atm_timeline_json: updatedAtm,
        lifestyle_json: updatedLifestyle,
        autonomic_mindbody_json: updatedAutonomic,
        somatic_pain_map: updatedSomatic,
        practitioner_vitals_json: updatedVitals,
        has_red_flag: hasRedFlag,
        red_flag_checklist: redFlagList,
        confidence_score: confidenceScore,
      },
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Validasi form intake praktisi gagal', details: err.errors },
        { status: 400 }
      );
    }
    console.error('[Admin Intake API] Error:', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan sistem saat menyimpan intake praktisi.' },
      { status: 500 }
    );
  }
}
