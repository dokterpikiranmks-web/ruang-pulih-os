import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const ClinicalIntakeSchema = z.object({
  appointment_id: z.string().uuid('Appointment ID harus berupa UUID valid'),
  booking_code: z.string().min(4, 'Kode booking tidak valid'),
  clinical_intake: z.object({
    sifat_rasa_waktu: z.array(z.string()).default([]),
    lama_keluhan: z.string().default(''),
    pemicu_keluhan: z.array(z.string()).default([]),
    tidur_pencernaan: z.array(z.string()).default([]),
    kondisi_pikiran: z.array(z.string()).default([]),
    kebiasaan_harian: z.array(z.string()).default([]),
    obat_rutin_kondisi_khusus: z.array(z.string()).default([]),
    tingkat_gangguan: z.string().default(''),
    catatan_tambahan: z.string().optional().default(''),
  }),
});

export async function POST(request: Request) {
  try {
    const json = await request.json();
    const payload = ClinicalIntakeSchema.parse(json);

    const admin = createAdminClient();

    // 1. Verify Appointment existence
    const { data: appointment, error: apptError } = await admin
      .from('appointments')
      .select('id, patient_id, notes')
      .eq('id', payload.appointment_id)
      .maybeSingle();

    if (apptError || !appointment) {
      return NextResponse.json(
        { error: 'Reservasi jadwal tidak ditemukan.' },
        { status: 404 }
      );
    }

    // 2. Verify ownership with booking_code (#RP-XXXXXXXX)
    const expectedPrefix = `#RP-${appointment.id.slice(0, 8).toUpperCase()}`;
    const providedCode = payload.booking_code.trim().toUpperCase();

    if (!providedCode.includes(expectedPrefix.replace('#RP-', '')) && providedCode !== expectedPrefix) {
      return NextResponse.json(
        { error: 'Otorisasi gagal: Kode booking tidak cocok dengan reservasi ini.' },
        { status: 403 }
      );
    }

    // 3. Red Flag Safety Check (Anti-Puncture / Anti-Force Red Flags)
    const redFlagItems = payload.clinical_intake.obat_rutin_kondisi_khusus.filter((item) => {
      const lower = item.toLowerCase();
      return (
        lower.includes('pengencer darah') ||
        lower.includes('operasi tulang belakang') ||
        lower.includes('pasang pen') ||
        lower.includes('hamil')
      );
    });

    const hasRedFlag = redFlagItems.length > 0;

    // 4. Save to patient_intakes
    const { data: existingIntake } = await admin
      .from('patient_intakes')
      .select('id, atm_timeline_json, lifestyle_json, autonomic_mindbody_json, red_flag_checklist')
      .eq('patient_id', appointment.patient_id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    const atmTimeline = {
      ...(typeof existingIntake?.atm_timeline_json === 'object' && existingIntake.atm_timeline_json !== null
        ? existingIntake.atm_timeline_json
        : {}),
      clinical_intake: payload.clinical_intake,
      intake_source: 'post_booking_wizard_6dim',
      completed_at: new Date().toISOString(),
    };

    const lifestyle = {
      ...(typeof existingIntake?.lifestyle_json === 'object' && existingIntake.lifestyle_json !== null
        ? existingIntake.lifestyle_json
        : {}),
      tidur_pencernaan: payload.clinical_intake.tidur_pencernaan,
      kebiasaan_harian: payload.clinical_intake.kebiasaan_harian,
    };

    const autonomic = {
      ...(typeof existingIntake?.autonomic_mindbody_json === 'object' && existingIntake.autonomic_mindbody_json !== null
        ? existingIntake.autonomic_mindbody_json
        : {}),
      kondisi_pikiran: payload.clinical_intake.kondisi_pikiran,
    };

    if (existingIntake) {
      await admin
        .from('patient_intakes')
        .update({
          atm_timeline_json: atmTimeline,
          lifestyle_json: lifestyle,
          autonomic_mindbody_json: autonomic,
          has_red_flag: hasRedFlag,
          red_flag_checklist: redFlagItems,
          confidence_score: 75,
          updated_at: new Date().toISOString(),
        })
        .eq('id', existingIntake.id);
    } else {
      await admin.from('patient_intakes').insert({
        patient_id: appointment.patient_id,
        atm_timeline_json: atmTimeline,
        lifestyle_json: lifestyle,
        autonomic_mindbody_json: autonomic,
        has_red_flag: hasRedFlag,
        red_flag_checklist: redFlagItems,
        confidence_score: 75,
      });
    }

    // 5. Update appointment notes with concise intake marker
    const intakeTag = `[Intake AI Lengkap: ${payload.clinical_intake.lama_keluhan || 'Tercatat'}, Gangguan: ${payload.clinical_intake.tingkat_gangguan || 'Sedang'}]`;
    const updatedNotes = appointment.notes
      ? `${appointment.notes}\n${intakeTag}`
      : intakeTag;

    await admin
      .from('appointments')
      .update({ notes: updatedNotes })
      .eq('id', appointment.id);

    return NextResponse.json({
      success: true,
      message: 'Kuesioner klinis berhasil disimpan untuk persiapan terapis.',
      has_red_flag: hasRedFlag,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Validasi data kuesioner gagal', details: err.errors },
        { status: 400 }
      );
    }
    console.error('[Booking Intake API] Error:', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan sistem saat menyimpan kuesioner.' },
      { status: 500 }
    );
  }
}
