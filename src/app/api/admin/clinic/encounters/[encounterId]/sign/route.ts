import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/server';
import {
  getDomainEncounterTable,
  isDualClinicTableMissingError,
} from '@/lib/clinic/dual-clinic';

export const dynamic = 'force-dynamic';

const SignEncounterSchema = z.object({
  domain: z.enum(['totok_saraf', 'hipnoterapi']),
  // Totok Saraf post-session fields
  post_session_vas: z.number().int().min(0).max(10).optional().nullable(),
  practitioner_execution_notes: z.string().max(4000).optional().nullable(),
  // Hipnoterapi post-session fields
  suds_post: z.number().int().min(0).max(10).optional().nullable(),
  anchor_cue_established: z.string().max(400).optional().nullable(),
  session_response_notes: z.string().max(4000).optional().nullable(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ encounterId: string }> }
) {
  try {
    const { encounterId } = await context.params;
    const json = await request.json();
    const payload = SignEncounterSchema.parse(json);

    const admin = createAdminClient();
    const encounterTable = getDomainEncounterTable(payload.domain);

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
        { error: 'Gagal memuat catatan kunjungan.', details: fetchErr.message },
        { status: 500 }
      );
    }

    if (!existing) {
      return NextResponse.json(
        { error: 'Catatan kunjungan tidak ditemukan.' },
        { status: 404 }
      );
    }

    if (existing.status === 'SIGNED_LOCKED') {
      return NextResponse.json(
        {
          error: 'Catatan kunjungan ini sudah dikunci (SIGNED_LOCKED).',
          code: 'ENCOUNTER_ALREADY_SIGNED',
        },
        { status: 409 }
      );
    }

    const signedAt = new Date().toISOString();
    const signPatch =
      payload.domain === 'totok_saraf'
        ? {
            post_session_vas: payload.post_session_vas ?? existing.post_session_vas ?? null,
            practitioner_execution_notes:
              payload.practitioner_execution_notes?.trim() ??
              existing.practitioner_execution_notes ??
              null,
            status: 'SIGNED_LOCKED',
            signed_at: signedAt,
          }
        : {
            suds_post: payload.suds_post ?? existing.suds_post ?? null,
            anchor_cue_established:
              payload.anchor_cue_established?.trim() ??
              existing.anchor_cue_established ??
              null,
            session_response_notes:
              payload.session_response_notes?.trim() ??
              existing.session_response_notes ??
              null,
            status: 'SIGNED_LOCKED',
            signed_at: signedAt,
          };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: signed, error: signErr } = await (admin as any)
      .from(encounterTable)
      .update(signPatch)
      .eq('id', encounterId)
      .select('*')
      .single();

    if (signErr) {
      return NextResponse.json(
        { error: 'Gagal mengunci catatan kunjungan.', details: signErr.message },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      domain: payload.domain,
      encounter: signed,
      signed_by: 'Ahmad Jawahir Zain, CHt',
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.errors[0]?.message || 'Validasi penutupan sesi gagal.', details: err.errors },
        { status: 400 }
      );
    }
    console.error('[Admin Clinic Encounter Sign API] Unexpected error:', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server saat mengunci catatan sesi.' },
      { status: 500 }
    );
  }
}
