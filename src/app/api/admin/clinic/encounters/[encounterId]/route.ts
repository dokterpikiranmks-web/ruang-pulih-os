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
  checkEncounterMutationGuard,
} from '@/lib/clinic/encounters';

export const dynamic = 'force-dynamic';

const PatchEncounterSchema = z.object({
  domain: z.enum(['totok_saraf', 'hipnoterapi']),
  action: z.enum(['update', 'unlock']).optional().default('update'),
  unlock_reason: z.string().max(400).optional().nullable(),
  // Totok Saraf fields
  subjective_json: z.record(z.unknown()).optional(),
  objective_json: z.record(z.unknown()).optional(),
  safety_screening_json: z.record(z.unknown()).optional(),
  lifestyle_json: z.record(z.unknown()).optional(),
  practitioner_execution_notes: z.string().optional().nullable(),
  post_session_vas: z.number().int().min(0).max(10).optional().nullable(),
  // Hipnoterapi fields
  client_intake_json: z.record(z.unknown()).optional(),
  mind_profile_json: z.record(z.unknown()).optional(),
  session_response_notes: z.string().optional().nullable(),
  suds_post: z.number().int().min(0).max(10).optional().nullable(),
  anchor_cue_established: z.string().optional().nullable(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ encounterId: string }> }
) {
  try {
    const { encounterId } = await context.params;
    const json = await request.json();
    const payload = PatchEncounterSchema.parse(json);

    const admin = createAdminClient();
    const encounterTable = getDomainEncounterTable(payload.domain);
    const patientTable = getDomainPatientTable(payload.domain);

    // 1. Fetch existing encounter to verify lock state
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: existing, error: fetchErr } = await (admin as any)
      .from(encounterTable)
      .select('*')
      .eq('id', encounterId)
      .maybeSingle();

    if (fetchErr) {
      if (isDualClinicTableMissingError(fetchErr)) {
        return NextResponse.json(
          {
            success: false,
            migration_required: true,
            error: 'Jalankan migrasi SQL 008_dual_clinic_v3.sql di Supabase SQL Editor terlebih dahulu.',
          },
          { status: 409 }
        );
      }
      return NextResponse.json(
        { error: 'Gagal membaca catatan kunjungan.', details: fetchErr.message },
        { status: 500 }
      );
    }

    if (!existing) {
      return NextResponse.json(
        { error: 'Catatan kunjungan tidak ditemukan.' },
        { status: 404 }
      );
    }

    // 2. Enforce SIGNED_LOCKED protection (HTTP 409 unless explicit unlock with reason)
    const guard = checkEncounterMutationGuard({
      currentStatus: existing.status,
      action: payload.action,
      unlockReason: payload.unlock_reason,
    });

    if (!guard.allowed) {
      return NextResponse.json(
        { error: guard.error, code: guard.code },
        { status: guard.statusCode }
      );
    }

    // 3. Handle explicit unlock action
    if (payload.action === 'unlock') {
      const unlockStamp = `[REVISI DIBUKA ${new Date().toISOString()}]: ${(payload.unlock_reason || '').trim()}`;
      const updateUnlock =
        payload.domain === 'totok_saraf'
          ? {
              status: 'DRAFT',
              signed_at: null,
              practitioner_execution_notes: existing.practitioner_execution_notes
                ? `${existing.practitioner_execution_notes}\n${unlockStamp}`
                : unlockStamp,
            }
          : {
              status: 'DRAFT',
              signed_at: null,
              session_response_notes: existing.session_response_notes
                ? `${existing.session_response_notes}\n${unlockStamp}`
                : unlockStamp,
            };

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: unlocked, error: unlockErr } = await (admin as any)
        .from(encounterTable)
        .update(updateUnlock)
        .eq('id', encounterId)
        .select('*')
        .single();

      if (unlockErr) {
        return NextResponse.json(
          { error: 'Gagal membuka kunci catatan kunjungan.', details: unlockErr.message },
          { status: 500 }
        );
      }

      return NextResponse.json({
        success: true,
        domain: payload.domain,
        encounter: unlocked,
        unlocked: true,
      });
    }

    // 4. Build clean domain-isolated update payload
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const updateData: Record<string, any> = {};

    if (payload.domain === 'totok_saraf') {
      if (payload.subjective_json !== undefined) updateData.subjective_json = payload.subjective_json;
      if (payload.objective_json !== undefined) updateData.objective_json = payload.objective_json;
      if (payload.safety_screening_json !== undefined) {
        updateData.safety_screening_json = payload.safety_screening_json;
      }
      if (payload.lifestyle_json !== undefined) updateData.lifestyle_json = payload.lifestyle_json;
      if (payload.practitioner_execution_notes !== undefined) {
        updateData.practitioner_execution_notes = payload.practitioner_execution_notes;
      }
      if (payload.post_session_vas !== undefined) {
        updateData.post_session_vas = payload.post_session_vas;
      }
    } else {
      if (payload.client_intake_json !== undefined) {
        updateData.client_intake_json = payload.client_intake_json;
      }
      if (payload.mind_profile_json !== undefined) {
        updateData.mind_profile_json = payload.mind_profile_json;
      }
      if (payload.safety_screening_json !== undefined) {
        updateData.safety_screening_json = payload.safety_screening_json;
      }
      if (payload.session_response_notes !== undefined) {
        updateData.session_response_notes = payload.session_response_notes;
      }
      if (payload.suds_post !== undefined) {
        updateData.suds_post = payload.suds_post;
      }
      if (payload.anchor_cue_established !== undefined) {
        updateData.anchor_cue_established = payload.anchor_cue_established;
      }
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: updated, error: updateErr } = await (admin as any)
      .from(encounterTable)
      .update(updateData)
      .eq('id', encounterId)
      .select('*')
      .single();

    if (updateErr) {
      return NextResponse.json(
        { error: 'Gagal menyimpan pembaruan catatan kunjungan.', details: updateErr.message },
        { status: 500 }
      );
    }

    // 5. Auto-sync permanent fields back to master patient profile
    const ownerPatientId =
      payload.domain === 'totok_saraf' ? existing.ts_patient_id : existing.hp_patient_id;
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

    if (ownerPatientId && Object.keys(masterPatch).length > 0) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (admin as any).from(patientTable).update(masterPatch).eq('id', ownerPatientId);
    }

    return NextResponse.json({
      success: true,
      domain: payload.domain,
      encounter: updated,
      master_profile_synced: Object.keys(masterPatch).length > 0,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.errors[0]?.message || 'Validasi pembaruan kunjungan gagal.', details: err.errors },
        { status: 400 }
      );
    }
    console.error('[Admin Clinic Encounters PATCH] Unexpected error:', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server saat memperbarui kunjungan.' },
      { status: 500 }
    );
  }
}
