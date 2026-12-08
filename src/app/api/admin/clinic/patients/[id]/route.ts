import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import {
  resolveClinicDomain,
  type ClinicDomain,
} from '@/lib/clinic/dual-clinic';
import {
  computeLongitudinalProgress,
  resolveDomainPatientRecord,
} from '@/lib/clinic/encounters';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const { searchParams } = new URL(request.url);
    const domainParam = (searchParams.get('domain') || 'totok_saraf').toLowerCase();
    const domain: ClinicDomain =
      domainParam === 'hipnoterapi' ? 'hipnoterapi' : 'totok_saraf';

    const admin = createAdminClient();
    const resolved = await resolveDomainPatientRecord(admin, domain, id);

    if (resolved.migrationRequired) {
      return NextResponse.json(
        {
          success: false,
          migration_required: true,
          migration_file: 'supabase/migrations/008_dual_clinic_v3.sql',
          error:
            'Jalankan migrasi SQL 008_dual_clinic_v3.sql di Supabase SQL Editor untuk membuka rekam medis longitudinal V3.',
        },
        { status: 409 }
      );
    }

    if (!resolved.found || !resolved.patient) {
      return NextResponse.json(
        {
          success: false,
          error: resolved.error || 'Profil pasien tidak ditemukan di klinik ini.',
        },
        { status: 404 }
      );
    }

    const patient = resolved.patient;

    // Fetch domain-isolated encounters (newest -> oldest) + domain appointments
    const [encountersRes, appointmentsRes] = await Promise.all([
      domain === 'hipnoterapi'
        ? admin
            .from('hp_encounters')
            .select('*')
            .eq('hp_patient_id', patient.id)
            .order('visit_number', { ascending: false })
            .order('encounter_date', { ascending: false })
        : admin
            .from('ts_encounters')
            .select('*')
            .eq('ts_patient_id', patient.id)
            .order('visit_number', { ascending: false })
            .order('encounter_date', { ascending: false }),
      patient.legacy_patient_id
        ? admin
            .from('appointments')
            .select(
              'id, patient_id, slot_start, slot_end, package_type, status, amount_paid_idr, notes, created_at'
            )
            .eq('patient_id', patient.legacy_patient_id)
            .order('slot_start', { ascending: false })
        : Promise.resolve({ data: [], error: null }),
    ]);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const encounters = (encountersRes.data || []) as Array<Record<string, any>>;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rawAppts = (appointmentsRes.data || []) as Array<Record<string, any>>;

    const domainAppointments = rawAppts.filter(
      (a) =>
        resolveClinicDomain({
          packageType: a.package_type,
          notes: a.notes,
          slotStart: a.slot_start,
        }) === domain
    );

    const progress = computeLongitudinalProgress(domain, encounters);

    return NextResponse.json({
      success: true,
      domain,
      patient,
      encounters,
      appointments: domainAppointments,
      progress,
    });
  } catch (err) {
    console.error('[Admin Clinic Patient Detail API] Unexpected error:', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server saat memuat rekam medis pasien.' },
      { status: 500 }
    );
  }
}
