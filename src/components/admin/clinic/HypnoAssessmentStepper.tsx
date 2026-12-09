'use client';

import { useState, useEffect } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Save,
  Sparkles,
  ShieldCheck,
  ShieldAlert,
  Brain,
  Check,
  Loader2,
  Lock,
} from 'lucide-react';
import {
  HYPNO_CONTRAINDICATION_OPTIONS,
  type HypnoClientIntakeData,
  type HypnoMindProfileData,
  type HypnoSafetyData,
} from '@/lib/clinic/encounters';
import type { HypnoValuePreference, VakogDominant } from '@/types/database';

export interface HypnoStepperPayload {
  client_intake_json: HypnoClientIntakeData;
  mind_profile_json: HypnoMindProfileData;
  safety_screening_json: HypnoSafetyData;
}

interface HypnoAssessmentStepperProps {
  initialData?: Partial<HypnoStepperPayload> | null;
  appointmentPrefill?: {
    complaint?: string | null;
    complaintMode?: 'keluhan_baru' | 'lanjutan' | null;
  } | null;
  masterProfilePrefill?: {
    vakog_dominant?: VakogDominant | null;
    safe_place_description?: string | null;
    value_preference?: HypnoValuePreference | null;
    psychiatric_meds_notes?: string | null;
  } | null;
  isLocked?: boolean;
  isSaving?: boolean;
  onSaveDraft: (payload: HypnoStepperPayload, options?: { silent?: boolean }) => Promise<void>;
  onSaveAndAnalyze?: (payload: HypnoStepperPayload) => Promise<void>;
}

const HYPNO_CATEGORIES = [
  'Psikosomatis/Lambung',
  'Cemas/Panik',
  'Insomnia/Overthinking',
  'Duka/Trauma',
  'Burnout/Konflik',
  'Kebiasaan',
] as const;

const SOMATIC_SIGNALS = [
  'Ulu Hati Panas/Perih',
  'Dada Terhimpit',
  'Leher Tercekat',
  'Kepala Berputar/Berat',
  'Perut Melilit',
  'Tangan Dingin/Gemetar',
] as const;

const VAKOG_CARDS: ReadonlyArray<{
  value: VakogDominant;
  title: string;
  desc: string;
}> = [
  {
    value: 'VISUAL',
    title: 'Visual',
    desc: 'Mudah membayangkan gambar, warna, cahaya, atau pemandangan',
  },
  {
    value: 'AUDITORI',
    title: 'Auditori',
    desc: 'Peka terhadap nada suara tenang, ritme kata, atau suara alam',
  },
  {
    value: 'KINESTETIK',
    title: 'Kinestetik',
    desc: 'Peka pada rasa hangat, tarikan napas, berat/ringannya tubuh',
  },
  {
    value: 'CAMPURAN',
    title: 'Campuran',
    desc: 'Nyaman memadukan bayangan, suara lembut, dan sensasi tubuh',
  },
];

const HYPNOSIS_CONCERNS = [
  'Baru Pertama Kali',
  'Takut Tidak Sadar',
  'Takut Bongkar Rahasia',
  'Pernah Relaksasi Sebelumnya',
] as const;

const STEP_LABELS = [
  'Suara Klien & SUDS',
  'Peta 4P',
  'VAKOG & Ruang Aman',
  'Keamanan CHt',
] as const;

function toggleArrayItem(arr: string[], item: string): string[] {
  return arr.includes(item) ? arr.filter((x) => x !== item) : [...arr, item];
}

function getSudsBadgeStyle(suds: number): string {
  if (suds >= 8) return 'bg-rose-600 text-white';
  if (suds >= 5) return 'bg-indigo-600 text-white';
  return 'bg-violet-600 text-white';
}

export default function HypnoAssessmentStepper({
  initialData,
  appointmentPrefill,
  masterProfilePrefill,
  isLocked = false,
  isSaving = false,
  onSaveDraft,
  onSaveAndAnalyze,
}: HypnoAssessmentStepperProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [autoSaveMsg, setAutoSaveMsg] = useState<string | null>(null);

  // Step 1: Client Verbatim & Target
  const [visitChiefComplaint, setVisitChiefComplaint] = useState('');
  const [complaintMode, setComplaintMode] = useState<'keluhan_baru' | 'lanjutan'>('keluhan_baru');
  const [verbatimComplaint, setVerbatimComplaint] = useState('');
  const [categories, setCategories] = useState<string[]>([]);
  const [sudsPre, setSudsPre] = useState<number>(7);
  const [concreteTarget, setConcreteTarget] = useState('');

  // Step 2: 4P Map (Everyday Language)
  const [fourPPrecipitating, setFourPPrecipitating] = useState('');
  const [fourPPerpetuating, setFourPPerpetuating] = useState('');
  const [somaticSignals, setSomaticSignals] = useState<string[]>([]);
  const [fourPProtective, setFourPProtective] = useState('');

  // Step 3: Mind Profile & Safe Place (CHt Script Material)
  const [vakogDominant, setVakogDominant] = useState<VakogDominant>('KINESTETIK');
  const [safePlace, setSafePlace] = useState('');
  const [valuePreference, setValuePreference] = useState<HypnoValuePreference>('ISLAMI_DOA');
  const [hypnosisConcerns, setHypnosisConcerns] = useState<string[]>([]);
  const [hypnosisExperienceNote, setHypnosisExperienceNote] = useState('');

  // Step 4: Clinical Safety CHt
  const [psychiatricMeds, setPsychiatricMeds] = useState('');
  const [safeForChtConfirmed, setSafeForChtConfirmed] = useState<boolean>(true);
  const [contraindications, setContraindications] = useState<string[]>([]);

  useEffect(() => {
    const intake = initialData?.client_intake_json;
    const mind = initialData?.mind_profile_json;
    const safety = initialData?.safety_screening_json;

    setVisitChiefComplaint(
      intake?.visit_chief_complaint || appointmentPrefill?.complaint || ''
    );
    setComplaintMode(
      intake?.complaint_mode || appointmentPrefill?.complaintMode || 'keluhan_baru'
    );
    setVerbatimComplaint(intake?.verbatim_complaint || '');
    setCategories(Array.isArray(intake?.categories) ? intake.categories : []);
    setSudsPre(typeof intake?.suds_pre === 'number' ? intake.suds_pre : 7);
    setConcreteTarget(intake?.concrete_target || '');
    setFourPPrecipitating(intake?.four_p_precipitating || '');
    setFourPPerpetuating(intake?.four_p_perpetuating || '');
    setSomaticSignals(Array.isArray(intake?.somatic_signals) ? intake.somatic_signals : []);
    setFourPProtective(intake?.four_p_protective || '');

    setVakogDominant(
      mind?.vakog_dominant || masterProfilePrefill?.vakog_dominant || 'KINESTETIK'
    );
    setSafePlace(
      mind?.safe_place_description ?? masterProfilePrefill?.safe_place_description ?? ''
    );
    setValuePreference(
      mind?.value_preference || masterProfilePrefill?.value_preference || 'ISLAMI_DOA'
    );
    setHypnosisConcerns(Array.isArray(mind?.hypnosis_concerns) ? mind.hypnosis_concerns : []);
    setHypnosisExperienceNote(mind?.hypnosis_experience_note || '');

    setPsychiatricMeds(
      safety?.psychiatric_meds_notes ?? masterProfilePrefill?.psychiatric_meds_notes ?? ''
    );
    const contraList = Array.isArray(safety?.contraindications) ? safety.contraindications : [];
    setContraindications(contraList);
    setSafeForChtConfirmed(
      contraList.length === 0 ? (safety?.safe_for_cht_confirmed ?? true) : false
    );
  }, [initialData, appointmentPrefill, masterProfilePrefill]);

  const buildPayload = (): HypnoStepperPayload => ({
    client_intake_json: {
      visit_chief_complaint: visitChiefComplaint.trim() || undefined,
      complaint_mode: complaintMode,
      verbatim_complaint: verbatimComplaint.trim(),
      categories,
      suds_pre: sudsPre,
      concrete_target: concreteTarget.trim(),
      four_p_precipitating: fourPPrecipitating.trim(),
      four_p_perpetuating: fourPPerpetuating.trim(),
      somatic_signals: somaticSignals,
      four_p_protective: fourPProtective.trim(),
    },
    mind_profile_json: {
      vakog_dominant: vakogDominant,
      safe_place_description: safePlace.trim(),
      value_preference: valuePreference,
      hypnosis_concerns: hypnosisConcerns,
      hypnosis_experience_note: hypnosisExperienceNote.trim(),
    },
    safety_screening_json: {
      psychiatric_meds_notes: psychiatricMeds.trim(),
      safe_for_cht_confirmed: contraindications.length === 0 && safeForChtConfirmed,
      contraindications,
      contraindicated: contraindications.length > 0,
    },
  });

  const handleStepChange = async (nextStep: 1 | 2 | 3 | 4) => {
    if (!isLocked) {
      try {
        await onSaveDraft(buildPayload(), { silent: true });
        setAutoSaveMsg('Draft CHt tersimpan otomatis');
        setTimeout(() => setAutoSaveMsg(null), 2000);
      } catch {
        // Non-blocking auto-save
      }
    }
    setStep(nextStep);
  };

  const isContraindicated = contraindications.length > 0;

  return (
    <div className="rounded-2xl border border-indigo-200 bg-white shadow-xs overflow-hidden">
      {/* Header & Stepper Indicator */}
      <div className="border-b border-indigo-100 bg-indigo-50/70 px-5 py-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-700 text-white shadow-xs">
              <Brain className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-indigo-950">
                Asesmen Hipnoterapi Klinis — Standar CHt (±3 Menit)
              </h3>
              <p className="text-[11px] text-indigo-800">
                Langkah {step} dari 4 — <strong>{STEP_LABELS[step - 1]}</strong>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {autoSaveMsg && (
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2.5 py-0.5 text-[10px] font-bold text-indigo-800">
                <Check className="h-3 w-3" />
                <span>{autoSaveMsg}</span>
              </span>
            )}
            {isLocked && (
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-700 px-2.5 py-1 text-[10px] font-extrabold text-white">
                <Lock className="h-3 w-3" />
                <span>Terkunci (Read-Only)</span>
              </span>
            )}
          </div>
        </div>

        {/* 4-Step Progress Bar */}
        <div className="grid grid-cols-4 gap-1.5">
          {STEP_LABELS.map((label, idx) => {
            const stepNum = (idx + 1) as 1 | 2 | 3 | 4;
            const isCurrent = step === stepNum;
            const isPast = step > stepNum;
            return (
              <button
                key={label}
                type="button"
                onClick={() => handleStepChange(stepNum)}
                className={`rounded-xl px-2.5 py-2 text-left transition border ${
                  isCurrent
                    ? 'border-indigo-600 bg-indigo-600 text-white shadow-2xs'
                    : isPast
                    ? 'border-indigo-200 bg-indigo-100/80 text-indigo-950 hover:bg-indigo-100'
                    : 'border-indigo-100 bg-white text-gray-500 hover:border-indigo-300'
                }`}
              >
                <div className="text-[10px] font-extrabold opacity-80">Langkah {stepNum}</div>
                <div className="text-[11px] font-bold truncate">{label}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Step Content */}
      <fieldset disabled={isLocked} className="p-5 space-y-5 disabled:opacity-90">
        {/* LANGKAH 1 — SUARA ASLI KLIEN & TARGET HASIL */}
        {step === 1 && (
          <div className="space-y-4">
            {/* 0. Judul Keluhan Spesifik Kunjungan Ini + Mode Keluhan Baru vs Lanjutan */}
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-extrabold text-indigo-950">
                  Judul Keluhan Utama Kunjungan Ini
                </label>
                <div className="inline-flex rounded-lg border border-indigo-200 bg-white p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setComplaintMode('keluhan_baru')}
                    className={`rounded-md px-2.5 py-1 font-bold transition ${
                      complaintMode === 'keluhan_baru'
                        ? 'bg-indigo-700 text-white'
                        : 'text-indigo-900 hover:bg-indigo-50'
                    }`}
                  >
                    Kunjungan Keluhan Baru (Berbeda)
                  </button>
                  <button
                    type="button"
                    onClick={() => setComplaintMode('lanjutan')}
                    className={`rounded-md px-2.5 py-1 font-bold transition ${
                      complaintMode === 'lanjutan'
                        ? 'bg-violet-700 text-white'
                        : 'text-indigo-900 hover:bg-indigo-50'
                    }`}
                  >
                    Lanjutan Keluhan Sebelumnya
                  </button>
                </div>
              </div>
              <input
                type="text"
                value={visitChiefComplaint}
                onChange={(e) => setVisitChiefComplaint(e.target.value)}
                placeholder="Contoh: Asam lambung & susah tidur pasca beban kerja / Cemas naik pesawat"
                className="w-full rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs font-semibold text-gray-900 focus:border-indigo-600 focus:outline-hidden"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-extrabold text-gray-800">
                1. Keluhan Inti dalam Kata-Kata Klien Sendiri (Verbatim)
              </label>
              <textarea
                rows={2}
                value={verbatimComplaint}
                onChange={(e) => setVerbatimComplaint(e.target.value)}
                placeholder='Contoh: "Setiap malam dada saya seperti terhimpit, pikiran muter terus takut kejadian buruk menimpa keluarga..."'
                className="w-full rounded-xl border border-indigo-200 p-3 text-xs focus:border-indigo-600 focus:outline-hidden"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-extrabold text-gray-800">
                2. Kategori Utama Keluhan
              </label>
              <div className="flex flex-wrap gap-2">
                {HYPNO_CATEGORIES.map((cat) => {
                  const active = categories.includes(cat);
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategories((prev) => toggleArrayItem(prev, cat))}
                      className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                        active
                          ? 'border-indigo-600 bg-indigo-600 text-white shadow-2xs'
                          : 'border-gray-200 bg-white text-gray-700 hover:border-indigo-300 hover:bg-indigo-50/50'
                      }`}
                    >
                      {active ? `✓ ${cat}` : cat}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* SUDS 0-10 Slider */}
            <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-4 space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-extrabold text-indigo-950">
                  3. Skor Beban Emosi Saat Ini (SUDS 0–10)
                </label>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-black ${getSudsBadgeStyle(sudsPre)}`}
                >
                  SUDS {sudsPre} / 10
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={10}
                step={1}
                value={sudsPre}
                onChange={(e) => setSudsPre(Number(e.target.value))}
                className="w-full h-2.5 rounded-lg appearance-none cursor-pointer accent-indigo-700"
                style={{
                  background:
                    'linear-gradient(to right, #6366f1 0%, #8b5cf6 50%, #e11d48 100%)',
                }}
              />
              <div className="flex justify-between text-[10px] font-semibold text-gray-500">
                <span>0 (Tenang & Plong)</span>
                <span>5 (Terbebani)</span>
                <span>10 (Sangat Sesak / Berat)</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-extrabold text-gray-800">
                4. Target Konkret Klien: &ldquo;Jika beban ini terurai, hal nyata apa yang ingin
                Bapak/Ibu rasakan minggu ini?&rdquo;
              </label>
              <input
                type="text"
                value={concreteTarget}
                onChange={(e) => setConcreteTarget(e.target.value)}
                placeholder="Contoh: Bisa tidur nyenyak sebelum jam 11 malam tanpa jantung berdebar & lebih tenang saat bicara di kantor."
                className="w-full rounded-xl border border-gray-200 px-3 py-2.5 text-xs focus:border-indigo-600 focus:outline-hidden"
              />
            </div>
          </div>
        )}

        {/* LANGKAH 2 — PETA 4P (BAHASA PERCAKAPAN SEHARI-HARI) */}
        {step === 2 && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-extrabold text-gray-800">
                1. Sejak Kapan & Kejadian Pemicunya (Precipitating)
              </label>
              <textarea
                rows={2}
                value={fourPPrecipitating}
                onChange={(e) => setFourPPrecipitating(e.target.value)}
                placeholder="Contoh: Dimulai 6 bulan lalu setelah kehilangan orang tua / tekanan berat di pekerjaan..."
                className="w-full rounded-xl border border-gray-200 p-3 text-xs focus:border-indigo-600 focus:outline-hidden"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-extrabold text-gray-800">
                2. Lingkaran Pengulang Hari Ini (Perpetuating)
              </label>
              <textarea
                rows={2}
                value={fourPPerpetuating}
                onChange={(e) => setFourPPerpetuating(e.target.value)}
                placeholder="Pikiran, jam tertentu, atau situasi harian apa yang terus memicu rasa tidak nyaman itu kambuh?"
                className="w-full rounded-xl border border-gray-200 p-3 text-xs focus:border-indigo-600 focus:outline-hidden"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-extrabold text-gray-800">
                3. Lokasi Rasa di Tubuh Saat Emosi Muncul (Somatic Signal)
              </label>
              <div className="flex flex-wrap gap-2">
                {SOMATIC_SIGNALS.map((sig) => {
                  const active = somaticSignals.includes(sig);
                  return (
                    <button
                      key={sig}
                      type="button"
                      onClick={() => setSomaticSignals((prev) => toggleArrayItem(prev, sig))}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                        active
                          ? 'border-violet-600 bg-violet-600 text-white'
                          : 'border-gray-200 bg-white text-gray-700 hover:border-violet-300'
                      }`}
                    >
                      {active ? `✓ ${sig}` : sig}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-extrabold text-gray-800">
                4. Sumber Kekuatan Klien (Protective)
              </label>
              <input
                type="text"
                value={fourPProtective}
                onChange={(e) => setFourPProtective(e.target.value)}
                placeholder="Hal, orang terdekat, atau keyakinan apa yang membuat klien tetap kuat bertahan sampai hari ini?"
                className="w-full rounded-xl border border-gray-200 px-3 py-2.5 text-xs focus:border-indigo-600 focus:outline-hidden"
              />
            </div>
          </div>
        )}

        {/* LANGKAH 3 — PROFIL PIKIRAN & RUANG AMAN (BAHAN BAKU SKRIP CHT) */}
        {step === 3 && (
          <div className="space-y-5">
            {/* 1. VAKOG */}
            <div className="space-y-2">
              <label className="block text-xs font-extrabold text-gray-800">
                1. Gaya Imajinasi Dominan (VAKOG — otomatis tersimpan ke profil master)
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {VAKOG_CARDS.map((card) => {
                  const active = vakogDominant === card.value;
                  return (
                    <button
                      key={card.value}
                      type="button"
                      onClick={() => setVakogDominant(card.value)}
                      className={`rounded-xl border-2 p-3 text-left transition ${
                        active
                          ? 'border-indigo-600 bg-indigo-50/90 text-indigo-950 shadow-2xs'
                          : 'border-gray-200 bg-white text-gray-700 hover:border-indigo-300'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-extrabold">{card.title}</span>
                        {active && (
                          <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[9px] font-bold text-white">
                            Dipilih
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] opacity-80 leading-snug">{card.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2. Safe Place */}
            <div className="space-y-1.5">
              <label className="block text-xs font-extrabold text-gray-800">
                2. Tempat / Momen Paling Tenang Menurut Klien (Safe Place)
              </label>
              <input
                type="text"
                value={safePlace}
                onChange={(e) => setSafePlace(e.target.value)}
                placeholder="Contoh: Pantai sore yang sejuk, suasana masjid sepi setelah Subuh, atau kebun kampung yang asri"
                className="w-full rounded-xl border border-indigo-200 px-3 py-2.5 text-xs focus:border-indigo-600 focus:outline-hidden"
              />
            </div>

            {/* 3. Pendekatan Nilai */}
            <div className="space-y-2">
              <label className="block text-xs font-extrabold text-gray-800">
                3. Pendekatan Nilai dalam Kalimat Sugesti
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setValuePreference('ISLAMI_DOA')}
                  className={`rounded-xl border-2 p-3 text-left transition ${
                    valuePreference === 'ISLAMI_DOA'
                      ? 'border-indigo-600 bg-indigo-600 text-white shadow-2xs'
                      : 'border-gray-200 bg-white text-gray-700 hover:border-indigo-300'
                  }`}
                >
                  <div className="text-xs font-extrabold">Nuansa Islami & Doa</div>
                  <div className="text-[11px] opacity-85 mt-0.5">
                    Menyertakan ketenangan zikir, ikhlas, dan tawakal yang menenangkan
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setValuePreference('NETRAL_UNIVERSAL')}
                  className={`rounded-xl border-2 p-3 text-left transition ${
                    valuePreference === 'NETRAL_UNIVERSAL'
                      ? 'border-indigo-600 bg-indigo-600 text-white shadow-2xs'
                      : 'border-gray-200 bg-white text-gray-700 hover:border-indigo-300'
                  }`}
                >
                  <div className="text-xs font-extrabold">Netral / Universal</div>
                  <div className="text-[11px] opacity-85 mt-0.5">
                    Bahasa psikologis klinis yang tenang, hangat, dan universal
                  </div>
                </button>
              </div>
            </div>

            {/* 4. Pengalaman & Kekhawatiran Hipnosis */}
            <div className="space-y-2">
              <label className="block text-xs font-extrabold text-gray-800">
                4. Pengalaman & Kekhawatiran Klien Tentang Hipnosis (Bahan Pre-Talk)
              </label>
              <div className="flex flex-wrap gap-2">
                {HYPNOSIS_CONCERNS.map((item) => {
                  const active = hypnosisConcerns.includes(item);
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setHypnosisConcerns((prev) => toggleArrayItem(prev, item))}
                      className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition ${
                        active
                          ? 'border-indigo-600 bg-indigo-100 text-indigo-950'
                          : 'border-gray-200 bg-white text-gray-700 hover:border-indigo-300'
                      }`}
                    >
                      {active ? `✓ ${item}` : item}
                    </button>
                  );
                })}
              </div>
              <input
                type="text"
                value={hypnosisExperienceNote}
                onChange={(e) => setHypnosisExperienceNote(e.target.value)}
                placeholder="Catatan singkat pre-talk (opsional)..."
                className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs focus:border-indigo-600 focus:outline-hidden"
              />
            </div>
          </div>
        )}

        {/* LANGKAH 4 — SKRINING KEAMANAN KLINIS CHT */}
        {step === 4 && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <label className="block text-xs font-extrabold text-gray-800">
                1. Obat Psikiatri / Penenang / Tidur yang Sedang Dikonsumsi (Opsional)
              </label>
              <input
                type="text"
                value={psychiatricMeds}
                onChange={(e) => setPsychiatricMeds(e.target.value)}
                placeholder="Contoh: Tidak ada / Alprazolam 0.25mg dari psikiater (tidak dihentikan sepihak)"
                className="w-full rounded-xl border border-gray-200 px-3 py-2.5 text-xs focus:border-indigo-600 focus:outline-hidden"
              />
            </div>

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-extrabold text-gray-800">
                  2. Tiga Ceklis Kontraindikasi Hipnoterapi Klinis (CHt)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setContraindications([]);
                    setSafeForChtConfirmed(true);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition border ${
                    !isContraindicated && safeForChtConfirmed
                      ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs'
                      : 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                  }`}
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>Aman untuk Sesi Hipnoterapi</span>
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2">
                {HYPNO_CONTRAINDICATION_OPTIONS.map((item) => {
                  const checked = contraindications.includes(item);
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => {
                        const next = toggleArrayItem(contraindications, item);
                        setContraindications(next);
                        setSafeForChtConfirmed(next.length === 0);
                      }}
                      className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-left text-xs font-bold transition ${
                        checked
                          ? 'border-red-500 bg-red-50 text-red-950'
                          : 'border-gray-200 bg-white text-gray-700 hover:border-red-200'
                      }`}
                    >
                      <span
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] ${
                          checked
                            ? 'border-red-600 bg-red-600 text-white'
                            : 'border-gray-300 bg-white'
                        }`}
                      >
                        {checked ? '✓' : ''}
                      </span>
                      <span>{item}</span>
                    </button>
                  );
                })}
              </div>

              {isContraindicated && (
                <div className="rounded-xl border-2 border-red-500 bg-red-50 p-4 flex items-start gap-3 text-xs text-red-950">
                  <ShieldAlert className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-black text-red-800">
                      KONTRAINDIKASI CHT TERDETEKSI — Rujuk ke Psikiater / Layanan Medis
                    </div>
                    <p className="leading-relaxed text-red-900">
                      Flag <code className="font-mono font-bold">contraindicated = true</code>{' '}
                      aktif ({contraindications.join('; ')}). Hindari induksi trance mendalam atau
                      regresi trauma. Fokuskan dukungan stabilisasi aman & arahkan rujukan psikiater
                      / fasilitas kesehatan jiwa terlebih dahulu.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </fieldset>

      {/* Footer Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-indigo-100 bg-gray-50/70 px-5 py-3.5">
        <button
          type="button"
          onClick={() => step > 1 && handleStepChange((step - 1) as 1 | 2 | 3 | 4)}
          disabled={step === 1 || isSaving}
          className="inline-flex items-center gap-1 rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-xs font-bold text-gray-700 hover:bg-gray-100 disabled:opacity-40"
        >
          <ChevronLeft className="h-4 w-4" />
          <span>Kembali</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {!isLocked && (
            <button
              type="button"
              onClick={() => onSaveDraft(buildPayload())}
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-indigo-50 px-3.5 py-2 text-xs font-extrabold text-indigo-900 hover:bg-indigo-100 disabled:opacity-50"
            >
              {isSaving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              <span>Simpan Draft Asesmen CHt</span>
            </button>
          )}

          {step < 4 ? (
            <button
              type="button"
              onClick={() => handleStepChange((step + 1) as 1 | 2 | 3 | 4)}
              disabled={isSaving}
              className="inline-flex items-center gap-1 rounded-xl bg-indigo-700 px-4 py-2 text-xs font-extrabold text-white shadow-xs hover:bg-indigo-800 disabled:opacity-50"
            >
              <span>Lanjut</span>
              <ChevronRight className="h-4 w-4" />
            </button>
          ) : (
            !isLocked &&
            onSaveAndAnalyze && (
              <button
                type="button"
                onClick={() => onSaveAndAnalyze(buildPayload())}
                disabled={isSaving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-700 px-4 py-2 text-xs font-extrabold text-white shadow-xs hover:bg-indigo-800 disabled:opacity-50"
              >
                {isSaving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                )}
                <span>Simpan & Lanjut ke Blueprint AI</span>
              </button>
            )
          )}
        </div>
      </div>
    </div>
  );
}
