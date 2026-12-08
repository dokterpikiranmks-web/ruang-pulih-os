import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import {
  buildPhoneSearchVariants,
  enrichPatientsWithVisitStats,
  type MinimalAppointmentRow,
  type MinimalIntakeRow,
  type MinimalPatientRow,
} from '@/lib/appointments/repeat-booking';
import { resolveClinicDomain } from '@/lib/clinic/dual-clinic';

export const dynamic = 'force-dynamic';

function sanitizePostgrestValue(val: string): string {
  return val.replace(/[,()*%]/g, '').trim();
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const rawQ = (searchParams.get('q') || '').trim();
    const domainFilter = (searchParams.get('domain') || '').trim().toLowerCase();
    const preferredDomain =
      domainFilter === 'hipnoterapi' || domainFilter === 'totok_saraf' ? domainFilter : null;
    const isEmptyQuery = rawQ.length === 0;
    const limitCount = isEmptyQuery ? 8 : 10;

    const admin = createAdminClient();

    let rawPatients: MinimalPatientRow[] = [];

    if (isEmptyQuery) {
      // Fetch recent appointments first to prioritize patients with most recent visits
      const { data: recentAppts } = await admin
        .from('appointments')
        .select('patient_id, slot_start, created_at')
        .order('slot_start', { ascending: false })
        .limit(40);

      const orderedRecentPatientIds: string[] = [];
      const seenIds = new Set<string>();
      for (const row of recentAppts || []) {
        if (row.patient_id && !seenIds.has(row.patient_id)) {
          seenIds.add(row.patient_id);
          orderedRecentPatientIds.push(row.patient_id);
        }
      }

      const [byRecentVisitRes, byCreatedRes] = await Promise.all([
        orderedRecentPatientIds.length > 0
          ? admin
              .from('patients')
              .select('id, full_name, whatsapp, age, address, magic_token, pin_last4, created_at')
              .in('id', orderedRecentPatientIds.slice(0, 16))
          : Promise.resolve({ data: [], error: null }),
        admin
          .from('patients')
          .select('id, full_name, whatsapp, age, address, magic_token, pin_last4, created_at')
          .order('created_at', { ascending: false })
          .limit(16),
      ]);

      if (byCreatedRes.error) {
        console.error('[Admin Patient Search] Recent query error:', byCreatedRes.error);
        return NextResponse.json(
          { error: 'Gagal memuat daftar pasien terbaru.', details: byCreatedRes.error.message },
          { status: 500 }
        );
      }

      const mergedMap = new Map<string, MinimalPatientRow>();
      for (const p of (byRecentVisitRes.data || []) as MinimalPatientRow[]) {
        mergedMap.set(p.id, p);
      }
      for (const p of (byCreatedRes.data || []) as MinimalPatientRow[]) {
        if (!mergedMap.has(p.id)) mergedMap.set(p.id, p);
      }
      rawPatients = Array.from(mergedMap.values());
    } else {
      const safeTerm = sanitizePostgrestValue(rawQ);
      const phoneVariants = buildPhoneSearchVariants(rawQ);

      const orFilters: string[] = [];
      if (safeTerm.length > 0) {
        orFilters.push(`full_name.ilike.%${safeTerm}%`);
        orFilters.push(`whatsapp.ilike.%${safeTerm}%`);
      }
      for (const pv of phoneVariants) {
        if (pv !== safeTerm) {
          orFilters.push(`whatsapp.ilike.%${pv}%`);
        }
      }

      if (orFilters.length === 0) {
        return NextResponse.json({ success: true, patients: [] });
      }

      const { data: patients, error } = await admin
        .from('patients')
        .select('id, full_name, whatsapp, age, address, magic_token, pin_last4, created_at')
        .or(orFilters.join(','))
        .order('created_at', { ascending: false })
        .limit(25);

      if (error) {
        console.error('[Admin Patient Search] Query error:', error);
        return NextResponse.json(
          { error: 'Gagal mencari data pasien.', details: error.message },
          { status: 500 }
        );
      }

      rawPatients = (patients || []) as MinimalPatientRow[];
    }

    if (rawPatients.length === 0) {
      return NextResponse.json({ success: true, patients: [] });
    }

    const patientIds = rawPatients.map((p) => p.id);

    const [apptsRes, intakesRes] = await Promise.all([
      admin
        .from('appointments')
        .select('id, patient_id, slot_start, slot_end, package_type, status, notes, created_at, leads_triage(complaint_category)')
        .in('patient_id', patientIds)
        .order('slot_start', { ascending: false }),
      admin
        .from('patient_intakes')
        .select('patient_id, voice_transcript, practitioner_notes, practitioner_vitals_json, updated_at, created_at')
        .in('patient_id', patientIds)
        .order('updated_at', { ascending: false }),
    ]);

    const allEnriched = enrichPatientsWithVisitStats(
      rawPatients,
      (apptsRes.data || []) as unknown as MinimalAppointmentRow[],
      (intakesRes.data || []) as unknown as MinimalIntakeRow[]
    );

    if (preferredDomain) {
      allEnriched.sort((a, b) => {
        const matchA = resolveClinicDomain(a.last_service_type) === preferredDomain ? 1 : 0;
        const matchB = resolveClinicDomain(b.last_service_type) === preferredDomain ? 1 : 0;
        return matchB - matchA;
      });
    }

    const enriched = allEnriched.slice(0, limitCount);

    return NextResponse.json({
      success: true,
      patients: enriched,
    });
  } catch (err) {
    console.error('[Admin Patient Search] Unexpected error:', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server saat mencari pasien.' },
      { status: 500 }
    );
  }
}
