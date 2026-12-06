'use client';

import { useState, useEffect } from 'react';
import {
  Stethoscope,
  Sparkles,
  Loader2,
  Activity,
  Pill,
  Brain,
  ShieldAlert,
  CheckCircle2,
  User,
  Save,
  RefreshCw,
  AlertTriangle,
  X,
} from 'lucide-react';
import type { ClinicAssessmentData, ClinicServiceType } from '@/lib/ai/clinical-knowledge';

export interface FastClinicAssessmentFormProps {
  initialData: ClinicAssessmentData;
  bookingPrefillNote?: string;
  hasExistingProtocol?: boolean;
  isSaving: boolean;
  isSynthesizing: boolean;
  progressStage?: string | null;
  savedNotice?: string | null;
  errorNotice?: string | null;
  onClearError?: () => void;
  onSaveOnly: (data: ClinicAssessmentData) => Promise<void>;
  onSaveAndRunAI: (data: ClinicAssessmentData) => Promise<void>;
  onRetrySynthesis?: (data: ClinicAssessmentData) => Promise<void>;
}

const OCCUPATION_CHIPS = [
  'Duduk lama (>6 jam)',
  'Angkat beban berat',
  'Berdiri lama',
  'Menyetir jarak jauh',
  'Pekerjaan rumah tangga berulang',
  'Layar HP/Laptop tinggi',
];

const COMPLAINT_AREA_CHIPS = [
  'Leher/Bahu',
  'Punggung Atas',
  'Pinggang Bawah',
  'Menjalar ke Bokong/Paha/Betis (Skiatika)',
  'Kebas/Kesemutan Tangan',
  'Kebas/Kesemutan Kaki',
  'Kepala/Pusing/Vertigo',
  'Tensi Tinggi',
  'Gula Darah',
  'Lambung/GERD',
  'Dada Tertekan/Cemas',
  'Insomnia/Sulit Tidur',
];

const PALPATION_CHIPS = [
  'Spasme otot keras sisi kiri',
  'Spasme otot keras sisi kanan',
  'Spasme kedua sisi (bilateral)',
  'Trigger point aktif nyeri tekan',
  'Keterbatasan gerak membungkuk/menoleh',
  'Ekstremitas tangan/kaki dingin',
  'Napas dangkal dada / diafragma kaku',
  'Kelelahan emosional / ekspresi tegang',
];

const MEDICATION_CATEGORY_CHIPS = [
  'Obat Tensi',
  'Obat Gula/Insulin',
  'Pengencer Darah',
  'Obat Lambung',
  'Pereda Nyeri',
  'Belum Ada Obat Rutin',
  'Hamil',
  'Riwayat Operasi Tulang Belakang/Stroke',
];

const RED_FLAG_CHIPS = [
  'Nyeri dada menjalar / sesak napas berat',
  'Kelemahan separuh badan / bicara pelo mendadak (FAST)',
  'Hilangnya kontrol BAK/BAB (Cauda Equina)',
  'Baal area sadel / selangkangan',
  'Demam tinggi + nyeri tulang belakang',
  'Kecurigaan fraktur / infeksi akut',
];

export default function FastClinicAssessmentForm({
  initialData,
  bookingPrefillNote,
  hasExistingProtocol,
  isSaving,
  isSynthesizing,
  progressStage,
  savedNotice,
  errorNotice,
  onClearError,
  onSaveOnly,
  onSaveAndRunAI,
  onRetrySynthesis,
}: FastClinicAssessmentFormProps) {
  const [form, setForm] = useState<ClinicAssessmentData>(() => ({
    age: initialData.age ?? null,
    gender: initialData.gender || '',
    occupation_activity: initialData.occupation_activity || [],
    occupation_note: initialData.occupation_note || '',
    service_type: initialData.service_type || 'Totok Saraf',
    systolic_bp: initialData.systolic_bp ?? null,
    diastolic_bp: initialData.diastolic_bp ?? null,
    blood_sugar_mgdl: initialData.blood_sugar_mgdl ?? null,
    blood_sugar_context: initialData.blood_sugar_context || 'Sewaktu',
    heart_rate: initialData.heart_rate ?? null,
    vas_pain_score: initialData.vas_pain_score ?? 5,
    duration_category: initialData.duration_category || '',
    complaint_areas: initialData.complaint_areas || [],
    chief_complaint_note: initialData.chief_complaint_note || bookingPrefillNote || '',
    palpation_chips: initialData.palpation_chips || [],
    palpation_findings: initialData.palpation_findings || '',
    medications_categories: initialData.medications_categories || [],
    specific_medications: initialData.specific_medications || '',
    avg_sleep_hours: initialData.avg_sleep_hours ?? null,
    stress_level: initialData.stress_level ?? 5,
    triggers_note: initialData.triggers_note || '',
    practitioner_notes: initialData.practitioner_notes || '',
    red_flag_symptoms: initialData.red_flag_symptoms || [],
  }));

  const [showRedFlagDrawer, setShowRedFlagDrawer] = useState(
    Boolean(initialData.red_flag_symptoms && initialData.red_flag_symptoms.length > 0)
  );

  // Sync when patient data loads asynchronously
  useEffect(() => {
    setForm((prev) => ({
      ...prev,
      age: initialData.age ?? prev.age ?? null,
      gender: initialData.gender || prev.gender || '',
      occupation_activity:
        initialData.occupation_activity && initialData.occupation_activity.length > 0
          ? initialData.occupation_activity
          : prev.occupation_activity,
      occupation_note: initialData.occupation_note || prev.occupation_note || '',
      service_type: initialData.service_type || prev.service_type || 'Totok Saraf',
      systolic_bp: initialData.systolic_bp ?? prev.systolic_bp ?? null,
      diastolic_bp: initialData.diastolic_bp ?? prev.diastolic_bp ?? null,
      blood_sugar_mgdl: initialData.blood_sugar_mgdl ?? prev.blood_sugar_mgdl ?? null,
      blood_sugar_context: initialData.blood_sugar_context || prev.blood_sugar_context || 'Sewaktu',
      heart_rate: initialData.heart_rate ?? prev.heart_rate ?? null,
      vas_pain_score: initialData.vas_pain_score ?? prev.vas_pain_score ?? 5,
      duration_category: initialData.duration_category || prev.duration_category || '',
      complaint_areas:
        initialData.complaint_areas && initialData.complaint_areas.length > 0
          ? initialData.complaint_areas
          : prev.complaint_areas,
      chief_complaint_note:
        initialData.chief_complaint_note || bookingPrefillNote || prev.chief_complaint_note || '',
      palpation_chips:
        initialData.palpation_chips && initialData.palpation_chips.length > 0
          ? initialData.palpation_chips
          : prev.palpation_chips,
      palpation_findings: initialData.palpation_findings || prev.palpation_findings || '',
      medications_categories:
        initialData.medications_categories && initialData.medications_categories.length > 0
          ? initialData.medications_categories
          : prev.medications_categories,
      specific_medications: initialData.specific_medications || prev.specific_medications || '',
      avg_sleep_hours: initialData.avg_sleep_hours ?? prev.avg_sleep_hours ?? null,
      stress_level: initialData.stress_level ?? prev.stress_level ?? 5,
      triggers_note: initialData.triggers_note || prev.triggers_note || '',
      practitioner_notes: initialData.practitioner_notes || prev.practitioner_notes || '',
      red_flag_symptoms:
        initialData.red_flag_symptoms && initialData.red_flag_symptoms.length > 0
          ? initialData.red_flag_symptoms
          : prev.red_flag_symptoms,
    }));
  }, [initialData, bookingPrefillNote]);

  const toggleChip = (
    field:
      | 'occupation_activity'
      | 'complaint_areas'
      | 'palpation_chips'
      | 'medications_categories'
      | 'red_flag_symptoms',
    value: string
  ) => {
    setForm((prev) => {
      const current = prev[field] || [];
      if (field === 'medications_categories') {
        if (value === 'Belum Ada Obat Rutin') {
          return { ...prev, medications_categories: current.includes(value) ? [] : [value] };
        }
        const withoutNone = current.filter((x) => x !== 'Belum Ada Obat Rutin');
        return {
          ...prev,
          medications_categories: withoutNone.includes(value)
            ? withoutNone.filter((x) => x !== value)
            : [...withoutNone, value],
        };
      }
      return {
        ...prev,
        [field]: current.includes(value)
          ? current.filter((x) => x !== value)
          : [...current, value],
      };
    });
  };

  // Live visual BP/BS alert badges
  const isBpCrisis = (form.systolic_bp ?? 0) >= 180 || (form.diastolic_bp ?? 0) >= 110;
  const isBpHigh = !isBpCrisis && ((form.systolic_bp ?? 0) > 160 || (form.diastolic_bp ?? 0) > 100);
  const isBsCrisis =
    (form.blood_sugar_mgdl !== null && form.blood_sugar_mgdl !== undefined && form.blood_sugar_mgdl > 0 && form.blood_sugar_mgdl < 70) ||
    (form.blood_sugar_mgdl ?? 0) > 300;
  const hasAnyRedFlagChip = (form.red_flag_symptoms || []).length > 0;

  const vasScore = form.vas_pain_score ?? 5;
  const stressScore = form.stress_level ?? 5;

  return (
    <div className="rounded-2xl border border-klinik-border bg-white p-5 md:p-6 shadow-xs space-y-6 no-print">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-gray-100 pb-4">
        <div>
          <span className="inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-klinik-gold">
            <Stethoscope className="h-3.5 w-3.5" />
            Form Asesmen Cepat Klinik (≤ 2 Menit • Tanpa Blokir Intake Pra-Kunjungan)
          </span>
          <h2 className="text-base font-black text-klinik-primary mt-0.5">
            Pemeriksaan Langsung di Ruang Terapi — Ahmad Jawahir Zain, CHt
          </h2>
        </div>

        {(isBpCrisis || isBsCrisis || hasAnyRedFlagChip) && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-red-100 border border-red-300 px-3 py-1 text-xs font-extrabold text-red-800 self-start">
            <ShieldAlert className="h-4 w-4 text-red-600" />
            Indikasi Red Flag Terdeteksi!
          </span>
        )}
      </div>

      {/* SECTION 1: IDENTITAS & JENIS SESI */}
      <div className="space-y-3">
        <h3 className="text-xs font-extrabold text-klinik-primary uppercase tracking-wider flex items-center gap-1.5">
          <User className="h-4 w-4 text-klinik-gold" />
          1. Identitas, Layanan & Aktivitas Harian
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div>
            <label className="text-[11px] font-bold text-gray-700">Usia (Tahun)</label>
            <input
              type="number"
              min={1}
              max={120}
              value={form.age ?? ''}
              onChange={(e) =>
                setForm({ ...form, age: e.target.value ? parseInt(e.target.value, 10) : null })
              }
              placeholder="Misal: 46"
              className="mt-1 w-full rounded-xl border border-gray-200 bg-gray-50/50 px-3 py-2 text-xs font-semibold focus:border-klinik-primary focus:bg-white focus:outline-none"
            />
          </div>

          <div>
            <label className="text-[11px] font-bold text-gray-700">Jenis Kelamin</label>
            <div className="mt-1 grid grid-cols-2 gap-1.5">
              {(['Laki-laki', 'Perempuan'] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setForm({ ...form, gender: g })}
                  className={`rounded-xl border py-2 text-xs font-bold transition ${
                    form.gender === g
                      ? 'border-klinik-primary bg-klinik-primary text-white'
                      : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-white'
                  }`}
                >
                  {g === 'Laki-laki' ? 'Pria' : 'Wanita'}
                </button>
              ))}
            </div>
          </div>

          <div className="sm:col-span-2">
            <label className="text-[11px] font-bold text-gray-700">Jenis Layanan Hari Ini</label>
            <div className="mt-1 grid grid-cols-3 gap-1.5">
              {(['Totok Saraf', 'Hipnoterapi Klinis', 'Integratif'] as ClinicServiceType[]).map((srv) => (
                <button
                  key={srv}
                  type="button"
                  onClick={() => setForm({ ...form, service_type: srv })}
                  className={`rounded-xl border py-2 px-2 text-[11px] font-bold transition ${
                    form.service_type === srv
                      ? 'border-emerald-700 bg-emerald-700 text-white shadow-xs'
                      : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-white'
                  }`}
                >
                  {srv}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div>
          <label className="text-[11px] font-bold text-gray-700 block mb-1.5">
            Pekerjaan / Pola Aktivitas Harian (Klik cepat)
          </label>
          <div className="flex flex-wrap gap-1.5">
            {OCCUPATION_CHIPS.map((chip) => {
              const active = (form.occupation_activity || []).includes(chip);
              return (
                <button
                  key={chip}
                  type="button"
                  onClick={() => toggleChip('occupation_activity', chip)}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'border-klinik-primary bg-emerald-50 text-klinik-primary ring-1 ring-klinik-primary/40'
                      : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-white'
                  }`}
                >
                  {active ? '✓ ' : ''}{chip}
                </button>
              );
            })}
          </div>
          <input
            type="text"
            value={form.occupation_note || ''}
            onChange={(e) => setForm({ ...form, occupation_note: e.target.value })}
            placeholder="Catatan pekerjaan spesifik (opsional, misal: pegawai bank duduk 9 jam, sopir antar kota, ibu rumah tangga)..."
            className="mt-2 w-full rounded-xl border border-gray-200 bg-gray-50/40 px-3 py-2 text-xs focus:border-klinik-primary focus:bg-white focus:outline-none"
          />
        </div>
      </div>

      {/* SECTION 2: TANDA VITAL & PENGUKURAN CEPAT */}
      <div className="space-y-3 border-t border-gray-100 pt-4">
        <h3 className="text-xs font-extrabold text-klinik-primary uppercase tracking-wider flex items-center gap-1.5">
          <Activity className="h-4 w-4 text-klinik-gold" />
          2. Tanda Vital, Skala Nyeri (VAS) & Durasi Keluhan
        </h3>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div>
            <label className="text-[11px] font-bold text-gray-700">Tensi Sistolik</label>
            <div className="relative mt-1">
              <input
                type="number"
                min={60}
                max={280}
                value={form.systolic_bp ?? ''}
                onChange={(e) =>
                  setForm({ ...form, systolic_bp: e.target.value ? parseInt(e.target.value, 10) : null })
                }
                placeholder="120"
                className={`w-full rounded-xl border px-3 py-2 text-xs font-mono font-bold focus:outline-none ${
                  isBpCrisis
                    ? 'border-red-400 bg-red-50 text-red-900'
                    : isBpHigh
                    ? 'border-amber-400 bg-amber-50 text-amber-900'
                    : 'border-gray-200 bg-gray-50/50 focus:border-klinik-primary focus:bg-white'
                }`}
              />
              <span className="absolute right-2.5 top-2 text-[10px] text-gray-400">mmHg</span>
            </div>
          </div>

          <div>
            <label className="text-[11px] font-bold text-gray-700">Tensi Diastolik</label>
            <div className="relative mt-1">
              <input
                type="number"
                min={40}
                max={180}
                value={form.diastolic_bp ?? ''}
                onChange={(e) =>
                  setForm({ ...form, diastolic_bp: e.target.value ? parseInt(e.target.value, 10) : null })
                }
                placeholder="80"
                className={`w-full rounded-xl border px-3 py-2 text-xs font-mono font-bold focus:outline-none ${
                  isBpCrisis
                    ? 'border-red-400 bg-red-50 text-red-900'
                    : isBpHigh
                    ? 'border-amber-400 bg-amber-50 text-amber-900'
                    : 'border-gray-200 bg-gray-50/50 focus:border-klinik-primary focus:bg-white'
                }`}
              />
              <span className="absolute right-2.5 top-2 text-[10px] text-gray-400">mmHg</span>
            </div>
          </div>

          <div>
            <label className="text-[11px] font-bold text-gray-700">Gula Darah</label>
            <div className="relative mt-1">
              <input
                type="number"
                min={20}
                max={700}
                value={form.blood_sugar_mgdl ?? ''}
                onChange={(e) =>
                  setForm({
                    ...form,
                    blood_sugar_mgdl: e.target.value ? parseInt(e.target.value, 10) : null,
                  })
                }
                placeholder="Opsional"
                className={`w-full rounded-xl border px-3 py-2 text-xs font-mono font-bold focus:outline-none ${
                  isBsCrisis
                    ? 'border-red-400 bg-red-50 text-red-900'
                    : 'border-gray-200 bg-gray-50/50 focus:border-klinik-primary focus:bg-white'
                }`}
              />
              <span className="absolute right-2 top-2 text-[10px] text-gray-400">mg/dL</span>
            </div>
          </div>

          <div>
            <label className="text-[11px] font-bold text-gray-700">Konteks Gula</label>
            <select
              value={form.blood_sugar_context || 'Sewaktu'}
              onChange={(e) =>
                setForm({
                  ...form,
                  blood_sugar_context: e.target.value as ClinicAssessmentData['blood_sugar_context'],
                })
              }
              className="mt-1 w-full rounded-xl border border-gray-200 bg-gray-50/50 px-2.5 py-2 text-xs font-semibold focus:border-klinik-primary focus:bg-white focus:outline-none"
            >
              <option value="Sewaktu">Sewaktu (GDS)</option>
              <option value="Puasa">Puasa (GDP)</option>
              <option value="2 Jam PP">2 Jam PP</option>
            </select>
          </div>

          <div>
            <label className="text-[11px] font-bold text-gray-700">Nadi Istirahat</label>
            <div className="relative mt-1">
              <input
                type="number"
                min={40}
                max={180}
                value={form.heart_rate ?? ''}
                onChange={(e) =>
                  setForm({ ...form, heart_rate: e.target.value ? parseInt(e.target.value, 10) : null })
                }
                placeholder="76"
                className="w-full rounded-xl border border-gray-200 bg-gray-50/50 px-3 py-2 text-xs font-mono font-bold focus:border-klinik-primary focus:bg-white focus:outline-none"
              />
              <span className="absolute right-2.5 top-2 text-[10px] text-gray-400">bpm</span>
            </div>
          </div>
        </div>

        {(isBpCrisis || isBpHigh || isBsCrisis) && (
          <div
            className={`rounded-xl border px-3.5 py-2 text-xs font-semibold ${
              isBpCrisis || isBsCrisis
                ? 'border-red-300 bg-red-50 text-red-900'
                : 'border-amber-300 bg-amber-50 text-amber-900'
            }`}
          >
            {isBpCrisis &&
              '⚠️ Tensi krisis ≥180/110 mmHg: AI akan mengaktifkan peringatan RUJUK_MEDIS (tunda manipulasi intensif). '}
            {isBpHigh &&
              '⚠️ Tensi tinggi akut >160/100 mmHg: wajib teknik parasimpatis lembut, hindari stimulasi nyeri tajam. '}
            {isBsCrisis &&
              '⚠️ Gula darah ekstrem (<70 atau >300 mg/dL): AI akan mengaktifkan peringatan RUJUK_MEDIS.'}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
          {/* VAS Slider */}
          <div className="rounded-xl border border-gray-200 bg-gray-50/60 p-3">
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="font-bold text-gray-700">Skala Nyeri / Intensitas Keluhan (VAS)</span>
              <span
                className={`rounded-full px-2.5 py-0.5 font-mono font-black text-xs ${
                  vasScore >= 7
                    ? 'bg-red-100 text-red-800'
                    : vasScore >= 4
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                {vasScore} / 10
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={10}
              step={1}
              value={vasScore}
              onChange={(e) => setForm({ ...form, vas_pain_score: parseInt(e.target.value, 10) })}
              className="w-full accent-klinik-primary cursor-pointer"
            />
            <div className="flex justify-between text-[10px] text-gray-500 mt-0.5">
              <span>0 (Nyaman)</span>
              <span>5 (Sedang)</span>
              <span>10 (Sangat Berat)</span>
            </div>
          </div>

          {/* Duration Category */}
          <div>
            <label className="text-[11px] font-bold text-gray-700 block mb-1.5">Durasi Keluhan</label>
            <div className="grid grid-cols-3 gap-2">
              {(['Akut (<2 minggu)', 'Subakut (2 minggu–3 bulan)', 'Kronis (>3 bulan)'] as const).map(
                (dur) => (
                  <button
                    key={dur}
                    type="button"
                    onClick={() => setForm({ ...form, duration_category: dur })}
                    className={`rounded-xl border px-2 py-2.5 text-[11px] font-bold text-center transition ${
                      form.duration_category === dur
                        ? 'border-klinik-primary bg-klinik-primary text-white shadow-xs'
                        : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-white'
                    }`}
                  >
                    {dur}
                  </button>
                )
              )}
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 3: PETA KELUHAN & LOKASI */}
      <div className="space-y-2.5 border-t border-gray-100 pt-4">
        <h3 className="text-xs font-extrabold text-klinik-primary uppercase tracking-wider">
          3. Peta Keluhan & Lokasi Utama (Multi-select cepat)
        </h3>
        <div className="flex flex-wrap gap-1.5">
          {COMPLAINT_AREA_CHIPS.map((area) => {
            const active = (form.complaint_areas || []).includes(area);
            return (
              <button
                key={area}
                type="button"
                onClick={() => toggleChip('complaint_areas', area)}
                className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'border-emerald-700 bg-emerald-600 text-white shadow-xs'
                    : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-white'
                }`}
              >
                {active ? '✓ ' : ''}{area}
              </button>
            );
          })}
        </div>
        <textarea
          rows={2}
          value={form.chief_complaint_note || ''}
          onChange={(e) => setForm({ ...form, chief_complaint_note: e.target.value })}
          placeholder="Ringkasan keluhan utama pasien hari ini (otomatis terisi dari catatan booking jika ada)..."
          className="w-full rounded-xl border border-gray-200 bg-gray-50/40 p-2.5 text-xs focus:border-klinik-primary focus:bg-white focus:outline-none"
        />
      </div>

      {/* SECTION 4: TEMUAN PEMERIKSAAN PRAKTISI (PALPASI & OBSERVASI) */}
      <div className="space-y-2.5 border-t border-gray-100 pt-4">
        <h3 className="text-xs font-extrabold text-klinik-primary uppercase tracking-wider">
          4. Temuan Pemeriksaan Praktisi (Palpasi & Observasi di Klinik)
        </h3>
        <div className="flex flex-wrap gap-1.5">
          {PALPATION_CHIPS.map((chip) => {
            const active = (form.palpation_chips || []).includes(chip);
            return (
              <button
                key={chip}
                type="button"
                onClick={() => toggleChip('palpation_chips', chip)}
                className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'border-klinik-primary bg-klinik-primary text-white shadow-xs'
                    : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-white'
                }`}
              >
                {active ? '✓ ' : ''}{chip}
              </button>
            );
          })}
        </div>
        <textarea
          rows={2}
          value={form.palpation_findings || ''}
          onChange={(e) => setForm({ ...form, palpation_findings: e.target.value })}
          placeholder="Detail palpasi spesifik (misal: spasme keras m. piriformis kiri & QL L4-L5, tenderness GB20 kanan, diafragma kaku saat tarik napas)..."
          className="w-full rounded-xl border border-gray-200 bg-gray-50/40 p-2.5 text-xs focus:border-klinik-primary focus:bg-white focus:outline-none"
        />
      </div>

      {/* SECTION 5: RIWAYAT OBAT MEDIS, KONDISI KHUSUS & RED FLAGS */}
      <div className="space-y-3 border-t border-gray-100 pt-4">
        <h3 className="text-xs font-extrabold text-klinik-primary uppercase tracking-wider flex items-center gap-1.5">
          <Pill className="h-4 w-4 text-amber-600" />
          5. Riwayat Obat Medis & Kondisi Khusus (Cek Interaksi Herbal & Tekanan)
        </h3>

        <div className="flex flex-wrap gap-1.5">
          {MEDICATION_CATEGORY_CHIPS.map((med) => {
            const active = (form.medications_categories || []).includes(med);
            const isCaution =
              med === 'Pengencer Darah' ||
              med === 'Hamil' ||
              med === 'Riwayat Operasi Tulang Belakang/Stroke';
            return (
              <button
                key={med}
                type="button"
                onClick={() => toggleChip('medications_categories', med)}
                className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? isCaution
                      ? 'border-red-500 bg-red-50 text-red-900 ring-1 ring-red-400'
                      : 'border-amber-600 bg-amber-50 text-amber-950 ring-1 ring-amber-400'
                    : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-white'
                }`}
              >
                {active ? '✓ ' : ''}{med}
              </button>
            );
          })}
        </div>

        <input
          type="text"
          value={form.specific_medications || ''}
          onChange={(e) => setForm({ ...form, specific_medications: e.target.value })}
          placeholder="Nama obat medis spesifik yang rutin diminum (misal: Amlodipine 5mg, Metformin 500mg, Miniaspi 80mg, Omeprazole)..."
          className="w-full rounded-xl border border-gray-200 bg-gray-50/40 px-3 py-2 text-xs focus:border-klinik-primary focus:bg-white focus:outline-none"
        />

        {/* Quick Red Flag Screening Toggle */}
        <div className="rounded-xl border border-red-100 bg-red-50/40 p-3">
          <button
            type="button"
            onClick={() => setShowRedFlagDrawer(!showRedFlagDrawer)}
            className="flex w-full items-center justify-between text-xs font-bold text-red-900"
          >
            <span className="flex items-center gap-1.5">
              <ShieldAlert className="h-4 w-4 text-red-600" />
              Skrining Cepat Tanda Bahaya Medis (Red Flags) —{' '}
              {hasAnyRedFlagChip
                ? `${form.red_flag_symptoms?.length} Terpilih`
                : 'Klik jika ada gejala bahaya'}
            </span>
            <span className="text-[11px] underline">{showRedFlagDrawer ? 'Tutup' : 'Buka'}</span>
          </button>

          {showRedFlagDrawer && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {RED_FLAG_CHIPS.map((rf) => {
                const active = (form.red_flag_symptoms || []).includes(rf);
                return (
                  <button
                    key={rf}
                    type="button"
                    onClick={() => toggleChip('red_flag_symptoms', rf)}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                      active
                        ? 'border-red-600 bg-red-600 text-white'
                        : 'border-red-200 bg-white text-red-900 hover:bg-red-50'
                    }`}
                  >
                    {active ? '⚠️ ' : ''}{rf}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* SECTION 6: POLA HIDUP & PSIKOSOMATIS RINGKAS */}
      <div className="space-y-3 border-t border-gray-100 pt-4">
        <h3 className="text-xs font-extrabold text-klinik-primary uppercase tracking-wider flex items-center gap-1.5">
          <Brain className="h-4 w-4 text-indigo-600" />
          6. Pola Tidur, Beban Pikiran (Psikosomatis) & Catatan Praktisi
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="text-[11px] font-bold text-gray-700">Jam Tidur Rata-rata / Malam</label>
            <div className="relative mt-1">
              <input
                type="number"
                step="0.5"
                min={1}
                max={14}
                value={form.avg_sleep_hours ?? ''}
                onChange={(e) =>
                  setForm({
                    ...form,
                    avg_sleep_hours: e.target.value ? parseFloat(e.target.value) : null,
                  })
                }
                placeholder="Misal: 5.5"
                className="w-full rounded-xl border border-gray-200 bg-gray-50/50 px-3 py-2 text-xs font-mono font-bold focus:border-klinik-primary focus:bg-white focus:outline-none"
              />
              <span className="absolute right-3 top-2 text-[10px] text-gray-400">jam</span>
            </div>
          </div>

          <div className="md:col-span-2 rounded-xl border border-gray-200 bg-gray-50/60 p-2.5 px-3">
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="font-bold text-gray-700">Tingkat Beban Pikiran / Stres (1–10)</span>
              <span
                className={`rounded-full px-2.5 py-0.5 font-mono font-black text-xs ${
                  stressScore >= 7
                    ? 'bg-purple-100 text-purple-900'
                    : stressScore >= 4
                    ? 'bg-indigo-100 text-indigo-800'
                    : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                {stressScore} / 10
              </span>
            </div>
            <input
              type="range"
              min={1}
              max={10}
              step={1}
              value={stressScore}
              onChange={(e) => setForm({ ...form, stress_level: parseInt(e.target.value, 10) })}
              className="w-full accent-indigo-600 cursor-pointer"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="text-[11px] font-bold text-gray-700">
              Pemicu Keluhan yang Paling Dirasakan Pasien
            </label>
            <input
              type="text"
              value={form.triggers_note || ''}
              onChange={(e) => setForm({ ...form, triggers_note: e.target.value })}
              placeholder="Misal: Duduk >2 jam, telat makan, pikiran kerjaan menumpuk, cuaca dingin..."
              className="mt-1 w-full rounded-xl border border-gray-200 bg-gray-50/40 px-3 py-2 text-xs focus:border-klinik-primary focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold text-gray-700">
              Catatan Klinis Prioritas Praktisi (Opsional)
            </label>
            <input
              type="text"
              value={form.practitioner_notes || ''}
              onChange={(e) => setForm({ ...form, practitioner_notes: e.target.value })}
              placeholder="Misal: Fokus dekompresi piriformis kiri dulu, tambahkan relaksasi CHt tidur..."
              className="mt-1 w-full rounded-xl border border-gray-200 bg-gray-50/40 px-3 py-2 text-xs focus:border-klinik-primary focus:bg-white focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Notices & Progress */}
      {savedNotice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>{savedNotice}</span>
        </div>
      )}

      {progressStage && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-xs font-bold text-indigo-900 flex items-center gap-2.5">
          <Loader2 className="h-4 w-4 animate-spin text-indigo-600 shrink-0" />
          <span>{progressStage}</span>
        </div>
      )}

      {errorNotice && (
        <div
          role="alert"
          className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-950 space-y-2.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2 font-semibold">
              <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{errorNotice}</span>
            </div>
            {onClearError && (
              <button
                type="button"
                onClick={onClearError}
                aria-label="Tutup pesan error"
                className="text-red-500 hover:text-red-800 p-0.5 rounded-md"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isSaving || isSynthesizing}
              onClick={() => (onRetrySynthesis ? onRetrySynthesis(form) : onSaveAndRunAI(form))}
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-2 text-xs font-extrabold text-white shadow-2xs hover:bg-red-700 transition disabled:opacity-50"
            >
              {isSynthesizing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              <span>Coba Susun Ulang Protokol</span>
            </button>
            <span className="text-[11px] text-red-800/80">
              Seluruh isian form asesmen Anda tetap tersimpan utuh di atas.
            </span>
          </div>
        </div>
      )}

      {/* Action Buttons */}
      <div className="flex flex-col sm:flex-row gap-3 pt-2 border-t border-gray-100">
        <button
          type="button"
          disabled={isSaving || isSynthesizing}
          onClick={() => onSaveOnly(form)}
          className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-klinik-primary bg-white px-5 text-xs font-bold text-klinik-primary hover:bg-klinik-bg transition disabled:opacity-50"
        >
          {isSaving && !isSynthesizing ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Save className="h-4 w-4" />
          )}
          <span>Simpan Asesmen Saja</span>
        </button>

        <button
          type="button"
          disabled={isSaving || isSynthesizing}
          onClick={() => onSaveAndRunAI(form)}
          className="flex-1 inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-klinik-primary px-6 text-xs sm:text-sm font-extrabold text-white shadow-md hover:bg-klinik-primaryLight transition active:scale-[0.99] disabled:opacity-60"
        >
          {isSynthesizing ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin text-klinik-gold" />
              <span>Menyusun Protokol Dewan Pakar AI...</span>
            </>
          ) : hasExistingProtocol ? (
            <>
              <RefreshCw className="h-4 w-4 text-klinik-gold" />
              <span>Simpan Perubahan & Regenerasi Dewan Pakar AI</span>
            </>
          ) : (
            <>
              <Sparkles className="h-4 w-4 text-klinik-gold" />
              <span>Simpan Asesmen + Jalankan Dewan Pakar AI</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
