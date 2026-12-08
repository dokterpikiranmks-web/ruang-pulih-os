import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/server';
import {
  getDomainEncounterTable,
  getDomainPatientTable,
  isDualClinicTableMissingError,
} from '@/lib/clinic/dual-clinic';
import {
  buildHypnoMasterProfileSyncPatch,
  buildTotokMasterProfileSyncPatch,
  getNextDomainVisitNumber,
} from '@/lib/clinic/encounters';

export const dynamic = 'force-dynamic';

const CreateEncounterSchema = z.object({
  domain: z.enum(['totok_saraf', 'hipnoterapi']),
  patient_id: z.string().uuid('ID pasien domain tidak valid.'),
  appointment_id: z.string().uuid().optional().nullable(),
  encounter_date: z.string().optional(),
  // Totok Saraf JSON fields
  subjective_json: z.record(z.unknown()).optional(),
  objective_json: z.record(z.unknown()).optional(),
  safety_screening_json: z.record(z.unknown()).optional(),
  lifestyle_json: z.record(z.unknown()).optional(),
  practitioner_execution_notes: z.string().optional().nullable(),
  // Hipnoterapi JSON fields
  client_intake_json: z.record(z.unknown()).optional(),
  mind_profile_json: z.record(z.unknown()).optional(),
  session_response_notes: z.string().optional().nullable(),
});

export async function POST(request: Request) {
  try {
    const json = await request.json();
    const payload = CreateEncounterSchema.parse(json);

    const admin = createAdminClient();
    const encounterTable = getDomainEncounterTable(payload.domain);
    const patientTable = getDomainPatientTable(payload.domain);

    const nextVisitNumber = await getNextDomainVisitNumber(
      admin,
      payload.domain,
      payload.patient_id
    );

    const encounterDate = payload.encounter_date || new Date().toISOString();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const insertPayload: Record<string, any> =
      payload.domain === 'totok_saraf'
        ? {
            ts_patient_id: payload.patient_id,
            appointment_id: payload.appointment_id || null,
            visit_number: nextVisitNumber,
            encounter_date: encounterDate,
            status: 'DRAFT',
            subjective_json: payload.subjective_json || {},
            objective_json: payload.objective_json || {},
            safety_screening_json: payload.safety_screening_json || {},
            lifestyle_json: payload.lifestyle_json || {},
            practitioner_execution_notes: payload.practitioner_execution_notes || null,
          }
        : {
            hp_patient_id: payload.patient_id,
            appointment_id: payload.appointment_id || null,
            visit_number: nextVisitNumber,
            encounter_date: encounterDate,
            status: 'DRAFT',
            client_intake_json: payload.client_intake_json || {},
            mind_profile_json: payload.mind_profile_json || {},
            safety_screening_json: payload.safety_screening_json || {},
            session_response_notes: payload.session_response_notes || null,
          };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: created, error: insertErr } = await (admin as any)
      .from(encounterTable)
      .insert(insertPayload)
      .select('*')
      .single();

    if (insertErr) {
      if (isDualClinicTableMissingError(insertErr)) {
        return NextResponse.json(
          {
            success: false,
            migration_required: true,
            error: 'Jalankan migrasi SQL 008_dual_clinic_v3.sql di Supabase SQL Editor terlebih dahulu.',
          },
          { status: 409 }
        );
      }
      console.error('[Admin Clinic Encounters POST] Insert error:', insertErr);
      return NextResponse.json(
        { error: 'Gagal membuat catatan kunjungan baru.', details: insertErr.message },
        { status: 500 }
      );
    }

    // Auto-sync permanent fields to master patient profile for future Sesi ke-2/3 prefill
    const masterPatch =
      payload.domain === 'totok_saraf'
        ? buildTotokMasterProfileSyncPatch({
            safety: payload.safety_screening_json,
            lifestyle: payload.lifestyle_json,
          })
        : buildHypnoMasterProfileSyncPatch({
            mindProfile: payload.mind_profile_json,
            safety: payload.safety_screening_json,
          });

    if (Object.keys(masterPatch).length > 0) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (admin as any).from(patientTable).update(masterPatch).eq('id', payload.patient_id);
    }

    return NextResponse.json(
      {
        success: true,
        domain: payload.domain,
        encounter: created,
        master_profile_synced: Object.keys(masterPatch).length > 0,
      },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.errors[0]?.message || 'Validasi data kunjungan gagal.', details: err.errors },
        { status: 400 }
      );
    }
    console.error('[Admin Clinic Encounters POST] Unexpected error:', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server saat membuat kunjungan baru.' },
      { status: 500 }
    );
  }
}
