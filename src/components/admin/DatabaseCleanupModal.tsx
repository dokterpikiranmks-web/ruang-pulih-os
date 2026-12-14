'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  Trash2,
  X,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  Search,
  Database,
} from 'lucide-react';

interface CleanupCounts {
  cancelled_noshow_appointments: number;
  finished_wa_queue: number;
  old_wa_bot_logs: number;
  unconverted_leads: number;
  old_ai_usage_logs: number;
}

interface PatientSummaryItem {
  id: string;
  full_name: string;
  whatsapp: string;
  created_at: string;
  attended_count: number;
  non_visited_count: number;
}

export interface DatabaseCleanupModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCleaned: () => void;
}

const CATEGORY_META: Array<{
  key: keyof CleanupCounts;
  title: string;
  desc: string;
  dangerNote?: string;
}> = [
  {
    key: 'cancelled_noshow_appointments',
    title: 'Jadwal Batal (CANCELLED) & Tidak Hadir (NO_SHOW)',
    desc: 'Menghapus jadwal yang batal atau pasien tidak datang. Data pasien yang pernah terapi tetap aman.',
  },
  {
    key: 'finished_wa_queue',
    title: 'Riwayat Antrean WA Lama (SENT / CANCELLED / FAILED)',
    desc: 'Membersihkan log antrean pesan WA yang sudah selesai dikirim atau dibatalkan.',
  },
  {
    key: 'old_wa_bot_logs',
    title: 'Log Percakapan Bot WA Lama',
    desc: 'Menghapus riwayat chat bot resepsionis lama (sesi yang sedang di-handover ke praktisi dipertahankan).',
  },
  {
    key: 'unconverted_leads',
    title: 'Data Triage Pengunjung yang Tidak Jadi Booking',
    desc: 'Menghapus hasil kuis/triage lama yang tidak pernah berlanjut menjadi reservasi pasien.',
  },
  {
    key: 'old_ai_usage_logs',
    title: 'Catatan Log Biaya Token AI Lama',
    desc: 'Membersihkan log kalkulasi token Gemini lama untuk menghemat ruang tabel.',
    dangerNote: 'Menghapus log ini akan mereset histori grafik biaya AI pada periode yang dihapus.',
  },
];

export default function DatabaseCleanupModal({
  isOpen,
  onClose,
  onCleaned,
}: DatabaseCleanupModalProps) {
  const [olderThanDays, setOlderThanDays] = useState<number>(14);
  const [counts, setCounts] = useState<CleanupCounts | null>(null);
  const [patientsList, setPatientsList] = useState<PatientSummaryItem[]>([]);
  const [selectedCategories, setSelectedCategories] = useState<Record<string, boolean>>({
    cancelled_noshow_appointments: true,
    finished_wa_queue: true,
    old_wa_bot_logs: false,
    unconverted_leads: true,
    old_ai_usage_logs: false,
  });

  const [isLoading, setIsLoading] = useState(false);
  const [isPurging, setIsPurging] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Single test/dummy patient deletion state
  const [activeMode, setActiveMode] = useState<'CATEGORIES' | 'SINGLE_PATIENT'>('CATEGORIES');
  const [patientSearch, setPatientSearch] = useState('');
  const [targetPatient, setTargetPatient] = useState<PatientSummaryItem | null>(null);
  const [confirmText, setConfirmText] = useState('');

  const loadPreview = useCallback(async (days: number) => {
    setIsLoading(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/database/cleanup?older_than_days=${days}`, {
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal memuat pratinjau database.');
      setCounts(data.counts || null);
      setPatientsList(data.patients_summary || []);
    } catch (err) {
      setFeedback({ type: 'error', text: (err as Error).message });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      loadPreview(olderThanDays);
    }
  }, [isOpen, olderThanDays, loadPreview]);

  if (!isOpen) return null;

  const chosenKeys = Object.keys(selectedCategories).filter((k) => selectedCategories[k]);

  const handlePurgeCategories = async () => {
    if (chosenKeys.length === 0) return;
    setIsPurging(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/database/cleanup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'PURGE_CATEGORIES',
          categories: chosenKeys,
          older_than_days: olderThanDays,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal membersihkan database.');

      const totalDeleted = Object.values(data.deleted || {}).reduce<number>(
        (acc, val) => acc + Number(val || 0),
        0
      );
      setFeedback({
        type: 'success',
        text: `Pembersihan selesai: ${totalDeleted} baris data tidak terpakai telah dihapus. Data pasien aktif tetap utuh 100%.`,
      });
      await loadPreview(olderThanDays);
      onCleaned();
    } catch (err) {
      setFeedback({ type: 'error', text: (err as Error).message });
    } finally {
      setIsPurging(false);
    }
  };

  const handleDeleteSinglePatient = async () => {
    if (!targetPatient || confirmText.trim().toUpperCase() !== 'HAPUS') return;
    setIsPurging(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/database/cleanup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'DELETE_SINGLE_PATIENT',
          patient_id: targetPatient.id,
          confirm_text: confirmText.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menghapus data pasien.');

      setFeedback({
        type: 'success',
        text: `Data "${data.deleted_patient_name}" beserta riwayat uji cobanya berhasil dihapus permanen.`,
      });
      setTargetPatient(null);
      setConfirmText('');
      await loadPreview(olderThanDays);
      onCleaned();
    } catch (err) {
      setFeedback({ type: 'error', text: (err as Error).message });
    } finally {
      setIsPurging(false);
    }
  };

  const filteredPatients = patientsList.filter((p) => {
    if (!patientSearch.trim()) return true;
    const q = patientSearch.toLowerCase();
    return p.full_name.toLowerCase().includes(q) || p.whatsapp.toLowerCase().includes(q);
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-gray-200 bg-white p-6 shadow-2xl space-y-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-gray-100 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-50 text-rose-700">
              <Database className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-gray-900">
                Bersihkan Database Tidak Diperlukan
              </h2>
              <p className="text-xs text-gray-500">
                Hapus log lama, jadwal batal/tidak datang, atau data uji coba tanpa mengganggu pasien aktif.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Protection Guarantee Banner */}
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-950 flex items-start gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
          <span>
            <strong>Perlindungan Rekam Medis:</strong> Mode pembersihan kategori tidak pernah menghapus
            rekam medis (V3), pasien yang sedang aktif, atau kunjungan berstatus <strong>COMPLETED</strong>.
          </span>
        </div>

        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-2 rounded-xl bg-gray-100 p-1 text-xs font-bold">
          <button
            type="button"
            onClick={() => setActiveMode('CATEGORIES')}
            className={`rounded-lg py-2 transition ${
              activeMode === 'CATEGORIES'
                ? 'bg-white text-gray-900 shadow-2xs'
                : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            1. Bersihkan Log & Jadwal Batal
          </button>
          <button
            type="button"
            onClick={() => setActiveMode('SINGLE_PATIENT')}
            className={`rounded-lg py-2 transition ${
              activeMode === 'SINGLE_PATIENT'
                ? 'bg-white text-rose-700 shadow-2xs'
                : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            2. Hapus 1 Data Uji Coba / Duplikat
          </button>
        </div>

        {feedback && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-start gap-2 ${
              feedback.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-red-200 bg-red-50 text-red-900'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {activeMode === 'CATEGORIES' ? (
          <div className="space-y-4">
            {/* Age Cutoff Selector */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200 bg-gray-50 px-3.5 py-2.5 text-xs">
              <span className="font-bold text-gray-700">Batas Umur Data yang Dihapus:</span>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: 'Semua (Termasuk Hari Ini)', val: 0 },
                  { label: '> 7 Hari', val: 7 },
                  { label: '> 14 Hari', val: 14 },
                  { label: '> 30 Hari', val: 30 },
                ].map((opt) => (
                  <button
                    key={opt.val}
                    type="button"
                    onClick={() => setOlderThanDays(opt.val)}
                    className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                      olderThanDays === opt.val
                        ? 'bg-klinik-primary text-white'
                        : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {isLoading ? (
              <div className="py-8 text-center text-xs text-gray-500 flex items-center justify-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Menghitung baris data yang bisa dibersihkan...</span>
              </div>
            ) : (
              <div className="space-y-2.5">
                {CATEGORY_META.map((cat) => {
                  const cnt = counts ? counts[cat.key] : 0;
                  const checked = Boolean(selectedCategories[cat.key]);
                  return (
                    <label
                      key={cat.key}
                      className={`flex items-start justify-between gap-3 rounded-xl border p-3.5 cursor-pointer transition ${
                        checked
                          ? 'border-rose-300 bg-rose-50/40'
                          : 'border-gray-200 bg-white hover:bg-gray-50'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setSelectedCategories((prev) => ({
                              ...prev,
                              [cat.key]: e.target.checked,
                            }))
                          }
                          className="mt-0.5 h-4 w-4 rounded accent-rose-600"
                        />
                        <div className="space-y-0.5 text-xs">
                          <div className="font-bold text-gray-900">{cat.title}</div>
                          <p className="text-[11px] text-gray-500">{cat.desc}</p>
                          {cat.dangerNote && (
                            <p className="text-[10px] font-semibold text-amber-700">
                              Catatan: {cat.dangerNote}
                            </p>
                          )}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-extrabold ${
                          cnt > 0
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-gray-100 text-gray-500'
                        }`}
                      >
                        {cnt} baris
                      </span>
                    </label>
                  );
                })}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl bg-gray-100 px-4 py-2 text-xs font-bold text-gray-700 hover:bg-gray-200"
              >
                Tutup
              </button>
              <button
                type="button"
                disabled={isPurging || chosenKeys.length === 0}
                onClick={handlePurgeCategories}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {isPurging ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )}
                <span>Bersihkan Kategori Terpilih</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
              <input
                type="text"
                value={patientSearch}
                onChange={(e) => setPatientSearch(e.target.value)}
                placeholder="Cari nama / nomor WA pasien uji coba yang ingin dihapus..."
                className="w-full rounded-xl border border-gray-200 py-2 pl-9 pr-3 text-xs focus:border-rose-500 focus:outline-hidden"
              />
            </div>

            <div className="max-h-56 overflow-y-auto space-y-2 rounded-xl border border-gray-200 bg-gray-50/50 p-2.5">
              {filteredPatients.length === 0 ? (
                <div className="py-6 text-center text-xs text-gray-400">
                  Tidak ada pasien yang cocok.
                </div>
              ) : (
                filteredPatients.map((p) => {
                  const isPicked = targetPatient?.id === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setTargetPatient(p);
                        setConfirmText('');
                      }}
                      className={`w-full flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                        isPicked
                          ? 'border-rose-500 bg-rose-50'
                          : 'border-gray-200 bg-white hover:border-gray-300'
                      }`}
                    >
                      <div>
                        <div className="font-bold text-gray-900">{p.full_name}</div>
                        <div className="text-[11px] font-mono text-gray-500">{p.whatsapp}</div>
                      </div>
                      <div className="flex items-center gap-1.5 text-[10px]">
                        <span className="rounded-md bg-emerald-100 px-2 py-0.5 font-bold text-emerald-800">
                          {p.attended_count} Kunjungan
                        </span>
                        {p.non_visited_count > 0 && (
                          <span className="rounded-md bg-gray-100 px-2 py-0.5 font-semibold text-gray-600">
                            {p.non_visited_count} Batal/No-Show
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {targetPatient && (
              <div className="rounded-xl border-2 border-rose-300 bg-rose-50 p-4 space-y-3 text-xs">
                <div className="font-extrabold text-rose-950 flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-rose-600" />
                  <span>Konfirmasi Hapus Permanen: {targetPatient.full_name}</span>
                </div>
                <p className="text-rose-800 text-[11px]">
                  Semua jadwal, catatan progres, dan rekam medis V2/V3 khusus milik{' '}
                  <strong>{targetPatient.full_name}</strong> ({targetPatient.whatsapp}) akan dihapus
                  permanen. Pasien lain tidak terpengaruh.
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={confirmText}
                    onChange={(e) => setConfirmText(e.target.value)}
                    placeholder='Ketik "HAPUS" untuk mengonfirmasi'
                    className="flex-1 rounded-xl border border-rose-300 bg-white px-3 py-2 text-xs font-bold uppercase focus:border-rose-600 focus:outline-hidden"
                  />
                  <button
                    type="button"
                    disabled={isPurging || confirmText.trim().toUpperCase() !== 'HAPUS'}
                    onClick={handleDeleteSinglePatient}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-rose-700 disabled:opacity-40"
                  >
                    {isPurging ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Trash2 className="h-4 w-4" />
                    )}
                    <span>Hapus Pasien Ini</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
