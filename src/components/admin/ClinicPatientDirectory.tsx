'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  Search,
  Loader2,
  FolderOpen,
  CalendarPlus,
  ArrowRightLeft,
  ShieldCheck,
  AlertTriangle,
  X,
  CheckCircle2,
  Activity,
  Brain,
  RefreshCw,
} from 'lucide-react';
import type { ClinicDomain } from '@/types/database';
import type { ClinicDirectoryPatientItem } from '@/app/api/admin/clinic/patients/route';
import type { PreselectedRepeatPatient } from '@/components/admin/QuickFollowUpBookingModal';

interface ClinicPatientDirectoryProps {
  domain: ClinicDomain;
  onScheduleFollowUp: (patient: PreselectedRepeatPatient) => void;
  onSwitchWorkspace?: (targetDomain: ClinicDomain) => void;
  onMigrationStatusChange?: (required: boolean) => void;
}

export default function ClinicPatientDirectory({
  domain,
  onScheduleFollowUp,
  onSwitchWorkspace,
  onMigrationStatusChange,
}: ClinicPatientDirectoryProps) {
  const [patients, setPatients] = useState<ClinicDirectoryPatientItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [migrationRequired, setMigrationRequired] = useState(false);

  // Cross-referral modal state
  const [referringPatient, setReferringPatient] = useState<ClinicDirectoryPatientItem | null>(null);
  const [referralReason, setReferralReason] = useState('');
  const [isSubmittingReferral, setIsSubmittingReferral] = useState(false);
  const [referralError, setReferralError] = useState<string | null>(null);
  const [referralSuccess, setReferralSuccess] = useState<{
    targetMrn: string;
    targetName: string;
    toDomain: ClinicDomain;
    createdNew: boolean;
  } | null>(null);

  const isHipno = domain === 'hipnoterapi';
  const targetDomain: ClinicDomain = isHipno ? 'totok_saraf' : 'hipnoterapi';
  const currentClinicLabel = isHipno
    ? 'Klinik Hipnoterapi Klinis'
    : 'Klinik Totok Saraf & Metabolik';
  const targetClinicLabel = isHipno
    ? 'Klinik Totok Saraf & Metabolik'
    : 'Klinik Hipnoterapi Klinis';

  const fetchDirectory = useCallback(
    async (queryText: string) => {
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const params = new URLSearchParams({ domain });
        if (queryText.trim()) params.set('q', queryText.trim());

        const res = await fetch(`/api/admin/clinic/patients?${params.toString()}`, {
          cache: 'no-store',
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Gagal memuat database pasien klinik.');
        }

        const isMigReq = Boolean(data.migration_required);
        setMigrationRequired(isMigReq);
        onMigrationStatusChange?.(isMigReq);
        setPatients(Array.isArray(data.patients) ? data.patients : []);
      } catch (err) {
        setErrorMsg((err as Error).message);
      } finally {
        setIsLoading(false);
      }
    },
    [domain, onMigrationStatusChange]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchDirectory(searchQuery);
    }, searchQuery.trim() ? 250 : 0);
    return () => clearTimeout(timer);
  }, [domain, searchQuery, fetchDirectory]);

  const handleOpenReferModal = (pt: ClinicDirectoryPatientItem) => {
    setReferringPatient(pt);
    setReferralReason('');
    setReferralError(null);
    setReferralSuccess(null);
  };

  const handleConfirmReferral = async () => {
    if (!referringPatient) return;
    setIsSubmittingReferral(true);
    setReferralError(null);
    try {
      const res = await fetch('/api/admin/clinic/refer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from_domain: domain,
          from_patient_id: referringPatient.id,
          to_domain: targetDomain,
          referral_reason: referralReason.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal merujuk pasien ke klinik lain.');
      }

      setReferralSuccess({
        targetMrn: data.referral?.target_patient?.mrn || '-',
        targetName: data.referral?.target_patient?.full_name || referringPatient.full_name,
        toDomain: targetDomain,
        createdNew: Boolean(data.referral?.created_new_target_profile),
      });
    } catch (err) {
      setReferralError((err as Error).message);
    } finally {
      setIsSubmittingReferral(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Migration Banner if SQL 008 not yet applied */}
      {migrationRequired && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 flex items-start gap-3 text-xs text-amber-950">
          <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-extrabold">
              Mode Kompatibilitas Aktif — Migrasi SQL V3 Belum Dijalankan
            </div>
            <p className="leading-relaxed text-amber-900">
              Jalankan migrasi SQL{' '}
              <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono font-bold">
                008_dual_clinic_v3.sql
              </code>{' '}
              di Supabase SQL Editor untuk mengaktifkan penyimpanan tabel terpisah V3 (
              <code className="font-mono">ts_patients</code> /{' '}
              <code className="font-mono">hp_patients</code>), generator No. RM permanen, dan
              rujukan lintas klinik terisolasi. Saat ini direktori menampilkan pratinjau aman dari
              data produksi eksisting tanpa gangguan.
            </p>
          </div>
        </div>
      )}

      {/* Header & Search Card */}
      <div
        className={`rounded-2xl border bg-white p-5 shadow-xs space-y-4 ${
          isHipno ? 'border-indigo-200' : 'border-emerald-200'
        }`}
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white shadow-xs ${
                isHipno ? 'bg-indigo-600' : 'bg-emerald-700'
              }`}
            >
              {isHipno ? <Brain className="h-5 w-5" /> : <Activity className="h-5 w-5" />}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  className={`text-base font-extrabold ${
                    isHipno ? 'text-indigo-950' : 'text-emerald-950'
                  }`}
                >
                  Database Pasien — {currentClinicLabel}
                </h2>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold font-mono ${
                    isHipno
                      ? 'bg-indigo-100 text-indigo-800 border border-indigo-200'
                      : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                  }`}
                >
                  {isHipno ? 'RM-HP-* • Isolasi Privasi Tinggi' : 'RM-TS-* • Medis Somatik & Metabolik'}
                </span>
              </div>
              <p className="text-xs text-klinik-muted mt-0.5">
                Rekam medis terisolasi penuh untuk {currentClinicLabel}. Total ditampilkan:{' '}
                <strong>{patients.length}</strong> pasien.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 w-full md:w-auto">
            <div className="relative flex-1 md:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  isHipno
                    ? 'Cari Nama, RM-HP-..., atau WA...'
                    : 'Cari Nama, RM-TS-..., atau WA...'
                }
                className="w-full rounded-xl border border-gray-200 py-2 pl-9 pr-3 text-xs focus:border-klinik-primary focus:outline-hidden focus:ring-1 focus:ring-klinik-primary"
              />
            </div>
            <button
              type="button"
              onClick={() => fetchDirectory(searchQuery)}
              disabled={isLoading}
              className="inline-flex items-center gap-1 rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              title="Muat ulang direktori pasien"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Muat Ulang</span>
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
            {errorMsg}
          </div>
        )}

        {/* Directory Table */}
        {isLoading ? (
          <div className="py-12 text-center text-xs text-gray-400 flex items-center justify-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin text-klinik-primary" />
            <span>Memuat direktori rekam medis {currentClinicLabel}...</span>
          </div>
        ) : patients.length === 0 ? (
          <div className="rounded-xl border border-dashed border-gray-200 py-12 text-center space-y-1">
            <p className="text-sm font-bold text-gray-600">
              Belum ada pasien pada direktori {currentClinicLabel}
            </p>
            <p className="text-xs text-gray-400">
              {searchQuery.trim()
                ? `Tidak ditemukan kecocokan untuk kata kunci "${searchQuery}".`
                : 'Pasien baru dari booking layanan ini akan otomatis terdaftar dengan No. RM berurutan.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-gray-100 text-[11px] font-bold uppercase text-gray-400">
                  <th className="py-3 px-2.5 whitespace-nowrap">No. RM</th>
                  <th className="py-3 px-2.5">Nama & WhatsApp</th>
                  <th className="py-3 px-2 whitespace-nowrap">Kunjungan</th>
                  <th className="py-3 px-2.5">Ringkasan Riwayat / Keluhan Terakhir</th>
                  <th className="py-3 px-2 whitespace-nowrap">
                    {isHipno ? 'Progres SUDS / VAKOG' : 'Progres VAS / Tensi'}
                  </th>
                  <th className="py-3 px-2.5 text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 font-medium text-gray-700">
                {patients.map((pt) => {
                  const medicalRecordHref = `/admin/clinic/${domain}/patients/${pt.id}`;
                  const defaultServiceKey = isHipno ? 'HIPNOTERAPI_LENGKAP' : 'SINGLE_150K';

                  return (
                    <tr key={pt.id} className="hover:bg-gray-50/70 align-top">
                      <td className="py-3 px-2.5 whitespace-nowrap">
                        <span
                          className={`inline-block rounded-lg px-2 py-1 font-mono text-[11px] font-extrabold border ${
                            isHipno
                              ? 'bg-indigo-50 text-indigo-900 border-indigo-200'
                              : 'bg-emerald-50 text-emerald-900 border-emerald-200'
                          }`}
                        >
                          {pt.mrn}
                        </span>
                      </td>

                      <td className="py-3 px-2.5 min-w-[210px] max-w-[300px]">
                        <div className="font-bold text-gray-900">{pt.full_name}</div>
                        <div className="font-mono text-[11px] text-gray-500 mt-0.5">
                          {pt.wa_number}
                        </div>
                        {(pt.age || pt.gender) && (
                          <div className="text-[10px] text-gray-400 mt-0.5">
                            {[pt.age ? `${pt.age} thn` : null, pt.gender].filter(Boolean).join(' • ')}
                          </div>
                        )}
                        {Array.isArray(pt.recent_visits) && pt.recent_visits.length > 0 && (
                          <div className="mt-2 flex flex-wrap items-center gap-1">
                            {pt.recent_visits.slice(0, 3).map((visit) => {
                              const shortDate = new Date(visit.encounter_date).toLocaleDateString(
                                'id-ID',
                                {
                                  day: 'numeric',
                                  month: 'short',
                                  timeZone: 'Asia/Makassar',
                                }
                              );
                              const shortComplaint =
                                visit.complaint_summary.length > 26
                                  ? `${visit.complaint_summary.slice(0, 26)}…`
                                  : visit.complaint_summary;
                              return (
                                <Link
                                  key={visit.encounter_id}
                                  href={`/admin/clinic/${domain}/patients/${pt.id}?encounterId=${visit.encounter_id}`}
                                  title={`Buka Kunjungan ke-${visit.visit_number} (${shortDate}): ${visit.complaint_summary}`}
                                  className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition ${
                                    isHipno
                                      ? 'border-indigo-200 bg-indigo-50/70 text-indigo-900 hover:bg-indigo-100'
                                      : 'border-emerald-200 bg-emerald-50/70 text-emerald-900 hover:bg-emerald-100'
                                  }`}
                                >
                                  <span className="font-extrabold">{shortDate}:</span>
                                  <span>{shortComplaint}</span>
                                  {visit.has_ai_protocol && (
                                    <span className="font-extrabold text-emerald-700">[AI ✓]</span>
                                  )}
                                </Link>
                              );
                            })}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-2 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                            isHipno
                              ? 'bg-indigo-100 text-indigo-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {pt.visit_count}x Kunjungan
                        </span>
                        {pt.last_visit_date && (
                          <div className="text-[10px] text-gray-400 mt-1">
                            Terakhir:{' '}
                            {new Date(pt.last_visit_date).toLocaleDateString('id-ID', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-2.5 max-w-[260px]">
                        <p className="text-xs text-gray-700 line-clamp-2 leading-relaxed">
                          {pt.last_summary}
                        </p>
                      </td>

                      <td className="py-3 px-2 whitespace-nowrap">
                        {pt.last_progress_label ? (
                          <span
                            className={`inline-flex items-center rounded-lg border px-2 py-1 text-[10px] font-bold ${
                              isHipno
                                ? 'bg-violet-50 border-violet-200 text-violet-900'
                                : 'bg-teal-50 border-teal-200 text-teal-900'
                            }`}
                          >
                            {pt.last_progress_label}
                          </span>
                        ) : (
                          <span className="text-[10px] text-gray-400 italic">
                            Belum tercatat
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-2.5 text-right whitespace-nowrap">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <Link
                            href={medicalRecordHref}
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-extrabold text-white transition ${
                              isHipno
                                ? 'bg-indigo-600 hover:bg-indigo-700'
                                : 'bg-emerald-700 hover:bg-emerald-800'
                            }`}
                          >
                            <FolderOpen className="h-3 w-3" />
                            <span>Buka Rekam Medis</span>
                          </Link>

                          <button
                            type="button"
                            onClick={() =>
                              onScheduleFollowUp({
                                id: pt.legacy_patient_id || pt.id,
                                full_name: pt.full_name,
                                wa_number: pt.wa_number,
                                age: pt.age,
                                address: null,
                                visit_count: pt.visit_count,
                                last_service_type: defaultServiceKey,
                                last_session_format: 'OFFLINE',
                                last_complaint: pt.last_summary,
                                last_visit_date: pt.last_visit_date,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-teal-300 bg-teal-50 px-2.5 py-1.5 text-[11px] font-bold text-teal-800 hover:bg-teal-100 transition"
                          >
                            <CalendarPlus className="h-3 w-3" />
                            <span>+ Sesi Lagi</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleOpenReferModal(pt)}
                            disabled={pt.is_fallback_legacy}
                            title={
                              pt.is_fallback_legacy
                                ? 'Jalankan migrasi SQL 008_dual_clinic_v3.sql untuk mengaktifkan rujukan lintas klinik'
                                : `Rujuk identitas dasar ke ${targetClinicLabel}`
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-gray-700 hover:bg-gray-50 transition disabled:opacity-45 disabled:cursor-not-allowed"
                          >
                            <ArrowRightLeft className="h-3 w-3 text-gray-500" />
                            <span>Rujuk ke Klinik Lain</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Konfirmasi Rujuk Lintas Klinik (100% Isolasi Catatan) */}
      {referringPatient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={`flex h-9 w-9 items-center justify-center rounded-xl text-white ${
                    targetDomain === 'hipnoterapi' ? 'bg-indigo-600' : 'bg-emerald-700'
                  }`}
                >
                  <ArrowRightLeft className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-gray-900">
                    Rujuk Pasien ke {targetClinicLabel}
                  </h3>
                  <p className="text-[11px] text-gray-500">
                    {referringPatient.full_name} ({referringPatient.mrn})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReferringPatient(null)}
                className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {referralSuccess ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 space-y-1.5 text-xs text-emerald-950">
                  <div className="flex items-center gap-1.5 font-extrabold">
                    <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                    <span>
                      {referralSuccess.createdNew
                        ? 'Profil Rujukan Baru Berhasil Dibuat'
                        : 'Profil di Klinik Tujuan Sudah Ada & Ditautkan'}
                    </span>
                  </div>
                  <p>
                    Pasien <strong>{referralSuccess.targetName}</strong> terdaftar di{' '}
                    <strong>{targetClinicLabel}</strong> dengan No. RM:{' '}
                    <code className="rounded bg-white px-1.5 py-0.5 font-mono font-extrabold">
                      {referralSuccess.targetMrn}
                    </code>
                  </p>
                  <p className="text-[11px] text-emerald-800">
                    Isolasi terjaga: hanya Nama, WA, Usia, dan Gender yang disalin.
                  </p>
                </div>

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setReferringPatient(null)}
                    className="rounded-xl bg-gray-100 px-4 py-2 text-xs font-bold text-gray-700 hover:bg-gray-200"
                  >
                    Tutup
                  </button>
                  {onSwitchWorkspace && (
                    <button
                      type="button"
                      onClick={() => {
                        const dest = referralSuccess.toDomain;
                        setReferringPatient(null);
                        onSwitchWorkspace(dest);
                      }}
                      className={`rounded-xl px-4 py-2 text-xs font-bold text-white ${
                        referralSuccess.toDomain === 'hipnoterapi'
                          ? 'bg-indigo-600 hover:bg-indigo-700'
                          : 'bg-emerald-700 hover:bg-emerald-800'
                      }`}
                    >
                      Buka {targetClinicLabel}
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5 text-xs text-indigo-950 flex items-start gap-2.5">
                  <ShieldCheck className="h-4 w-4 text-indigo-700 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-extrabold">Jaminan Isolasi Rekam Medis 100%</div>
                    <p className="text-[11px] leading-relaxed text-indigo-900">
                      Proses rujukan <strong>HANYA menyalin identitas dasar</strong> (Nama, Nomor
                      WA, Usia, Gender) dan membuat No. RM baru di {targetClinicLabel}.{' '}
                      <strong>
                        Seluruh catatan medis, keluhan fisik, profil VAKOG, maupun catatan trauma
                        TIDAK ikut disalin.
                      </strong>
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Catatan Rujukan Administratif (Opsional)
                  </label>
                  <textarea
                    rows={2}
                    value={referralReason}
                    onChange={(e) => setReferralReason(e.target.value)}
                    placeholder="Contoh: Klien ingin menjadwalkan sesi relaksasi pikiran terpisah."
                    className="w-full rounded-xl border border-gray-200 p-2.5 text-xs focus:border-klinik-primary focus:outline-hidden focus:ring-1 focus:ring-klinik-primary"
                  />
                </div>

                {referralError && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                    {referralError}
                  </div>
                )}

                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setReferringPatient(null)}
                    disabled={isSubmittingReferral}
                    className="flex-1 rounded-xl bg-gray-100 py-2.5 text-xs font-bold text-gray-700 hover:bg-gray-200"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmReferral}
                    disabled={isSubmittingReferral}
                    className={`flex-1 rounded-xl py-2.5 text-xs font-bold text-white flex items-center justify-center gap-1.5 disabled:opacity-50 ${
                      targetDomain === 'hipnoterapi'
                        ? 'bg-indigo-600 hover:bg-indigo-700'
                        : 'bg-emerald-700 hover:bg-emerald-800'
                    }`}
                  >
                    {isSubmittingReferral ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Memproses...</span>
                      </>
                    ) : (
                      <>
                        <ArrowRightLeft className="h-3.5 w-3.5" />
                        <span>Konfirmasi Rujuk</span>
                      </>
                    )}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
