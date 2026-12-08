import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/server';
import { crossReferPatient, getClinicDomainLabel } from '@/lib/clinic/dual-clinic';

export const dynamic = 'force-dynamic';

const CrossReferralSchema = z
  .object({
    from_domain: z.enum(['totok_saraf', 'hipnoterapi']),
    from_patient_id: z.string().uuid('ID pasien asal tidak valid.'),
    to_domain: z.enum(['totok_saraf', 'hipnoterapi']),
    referral_reason: z.string().max(500).optional().nullable(),
  })
  .refine((data) => data.from_domain !== data.to_domain, {
    message: 'Klinik asal dan klinik tujuan rujukan harus berbeda.',
    path: ['to_domain'],
  });

export async function POST(request: Request) {
  try {
    const json = await request.json();
    const payload = CrossReferralSchema.parse(json);

    const admin = createAdminClient();
    const result = await crossReferPatient(admin, {
      fromDomain: payload.from_domain,
      fromPatientId: payload.from_patient_id,
      toDomain: payload.to_domain,
      referralReason: payload.referral_reason || null,
    });

    if (result.migrationRequired) {
      return NextResponse.json(
        {
          success: false,
          migration_required: true,
          migration_file: 'supabase/migrations/008_dual_clinic_v3.sql',
          error:
            result.error ||
            'Jalankan migrasi SQL 008_dual_clinic_v3.sql di Supabase SQL Editor untuk mengaktifkan fitur rujukan lintas klinik V3.',
        },
        { status: 409 }
      );
    }

    if (!result.success || !result.targetPatient) {
      return NextResponse.json(
        {
          success: false,
          error: result.error || 'Gagal memproses rujukan lintas klinik.',
        },
        { status: 400 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        referral: {
          id: result.referralId,
          from_domain: result.fromDomain,
          from_domain_label: getClinicDomainLabel(result.fromDomain),
          to_domain: result.toDomain,
          to_domain_label: getClinicDomainLabel(result.toDomain),
          target_patient: result.targetPatient,
          created_new_target_profile: result.createdNewTargetProfile,
          copied_fields: result.copiedFields,
          isolation_guarantee:
            'Hanya identitas dasar (Nama, WA, Usia, Gender) yang disalin. Seluruh catatan klinis, riwayat medis, dan trauma tetap terisolasi penuh di klinik asal.',
        },
      },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.errors[0]?.message || 'Validasi rujukan gagal.', details: err.errors },
        { status: 400 }
      );
    }

    console.error('[Admin Clinic Refer API] Unexpected error:', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server saat merujuk pasien lintas klinik.' },
      { status: 500 }
    );
  }
}
