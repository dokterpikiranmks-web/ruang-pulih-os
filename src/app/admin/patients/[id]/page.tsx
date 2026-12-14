'use client';

import { useEffect, useState, use } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Activity, Brain, Loader2, ArrowRight, ArrowLeft } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { resolveClinicDomain, type ClinicDomain } from '@/lib/clinic/dual-clinic';

/**
 * Unified V2 -> V3 Redirect Bridge.
 * Any legacy bookmark/link to `/admin/patients/[id]` automatically routes into the
 * single V3 Dual-Clinic EMR (`/admin/clinic/[domain]/patients/[id]`).
 */
export default function LegacyPatientBridgePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const router = useRouter();
  const [resolvedDomain, setResolvedDomain] = useState<ClinicDomain | null>(null);
  const [patientName, setPatientName] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const supabase = createClient();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const [{ data: pt }, { data: latestAppt }] = (await Promise.all([
          supabase.from('patients').select('id, full_name').eq('id', id).maybeSingle(),
          supabase
            .from('appointments')
            .select('package_type, notes, slot_start, clinic_domain')
            .eq('patient_id', id)
            .order('slot_start', { ascending: false })
            .limit(1)
            .maybeSingle(),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ])) as Array<{ data: any }>;

        if (cancelled) return;
        if (pt?.full_name) setPatientName(pt.full_name);

        const targetDomain: ClinicDomain = latestAppt
          ? resolveClinicDomain({
              clinicDomain: latestAppt.clinic_domain,
              packageType: latestAppt.package_type,
              notes: latestAppt.notes,
              slotStart: latestAppt.slot_start,
            })
          : 'totok_saraf';

        setResolvedDomain(targetDomain);
        router.replace(`/admin/clinic/${targetDomain}/patients/${id}`);
      } catch {
        if (!cancelled) {
          setResolvedDomain('totok_saraf');
          router.replace(`/admin/clinic/totok_saraf/patients/${id}`);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [id, router]);

  return (
    <div className="min-h-screen bg-klinik-bg flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl border border-klinik-border bg-white p-6 shadow-sm space-y-5 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>

        <div className="space-y-1">
          <h1 className="text-base font-extrabold text-klinik-primary">
            Mengarahkan ke Ruang Pemeriksaan V3
          </h1>
          <p className="text-xs text-klinik-muted">
            {patientName
              ? `Membuka rekam medis terpadu untuk ${patientName}...`
              : 'Membuka rekam medis terpadu Ruang Pulih OS V3...'}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2 pt-2">
          <Link
            href={`/admin/clinic/totok_saraf/patients/${id}`}
            className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs font-bold transition ${
              resolvedDomain === 'totok_saraf'
                ? 'border-emerald-600 bg-emerald-600 text-white'
                : 'border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <Activity className="h-4 w-4" />
              <span>Buka di Klinik Totok Saraf</span>
            </span>
            <ArrowRight className="h-4 w-4" />
          </Link>

          <Link
            href={`/admin/clinic/hipnoterapi/patients/${id}`}
            className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs font-bold transition ${
              resolvedDomain === 'hipnoterapi'
                ? 'border-indigo-600 bg-indigo-600 text-white'
                : 'border-indigo-200 bg-indigo-50 text-indigo-900 hover:bg-indigo-100'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <Brain className="h-4 w-4" />
              <span>Buka di Klinik Hipnoterapi</span>
            </span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <Link
          href="/admin"
          className="inline-flex items-center gap-1 text-xs font-semibold text-gray-500 hover:text-klinik-primary"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Kembali ke Dashboard</span>
        </Link>
      </div>
    </div>
  );
}
