'use client';

import { useState, useEffect } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Save,
  Sparkles,
  ShieldCheck,
  ShieldAlert,
  Activity,
  Check,
  Loader2,
  Lock,
} from 'lucide-react';
import {
  TOTOK_RED_FLAG_OPTIONS,
  type MovementTestResult,
  type TotokLifestyleData,
  type TotokObjectiveData,
  type TotokSafetyData,
  type TotokSubjectiveData,
} from '@/lib/clinic/encounters';

export interface TotokStepperPayload {
  subjective_json: TotokSubjectiveData;
  objective_json: TotokObjectiveData;
  safety_screening_json: TotokSafetyData;
  lifestyle_json: TotokLifestyleData;
}

interface TotokAssessmentStepperProps {
  initialData?: Partial<TotokStepperPayload> | null;
  appointmentPrefill?: {
    complaint?: string | null;
    complaintMode?: 'keluhan_baru' | 'lanjutan' | null;
  } | null;
  masterProfilePrefill?: {
    occupation_posture?: string | null;
    allergies_json?: unknown;
    medical_history_json?: unknown;
    active_medications_json?: unknown;
  } | null;
  isLocked?: boolean;
  isSaving?: boolean;
  onSaveDraft: (payload: TotokStepperPayload, options?: { silent?: boolean }) => Promise<void>;
  onSaveAndAnalyze?: (payload: TotokStepperPayload) => Promise<void>;
}

const LOCATION_OPTIONS = [
  'Leher/Bahu',
  'Punggung Atas',
  'Pinggang Bawah',
  'Bokong/Paha',
  'Tangan/Lengan',
  'Lutut/Betis',
  'Kaki/Telapak',
  'Kepala/Pusing',
  'Ulu Hati/Dada',
] as const;

const SIDE_OPTIONS = ['Kiri', 'Kanan', 'Keduanya'] as const;

const SENSATION_OPTIONS = [
  'Ngilu/Pegal',
  'Tajam Menusuk',
  'Menjalar/Kesetrum',
  'Kebas/Tebal',
  'Kaku Berat',
  'Bengkak',
] as const;

const TRIGGER_OPTIONS = [
  'Duduk Lama',
  'Berdiri/Jalan',
  'Pagi Bangun Tidur',
  'Malam Hari',
  'Angkat Beban',
  'Saat Stres',
] as const;

const RELIEVER_OPTIONS = ['Istirahat', 'Hangat', 'Jalan Pelan', 'Pijat Ringan'] as const;

const DURATION_OPTIONS = ['< 1 minggu', '1–4 minggu', '1–6 bulan', '> 6 bulan'] as const;

const MOVEMENT_RESULTS: MovementTestResult[] = ['Normal', 'Terbatas', 'Nyeri'];

const PALPATION_OPTIONS = [
  'Spasme Otot Keras',
  'Trigger Point Memantul',
  'Area Dingin/Bengkak',
  'Otot Kiri-Kanan Tidak Simetris',
] as const;

const REGULAR_MED_OPTIONS = [
  'Pengencer Darah',
  'Obat Tensi',
  'Obat Gula/Insulin',
  'Obat Lambung',
  'Pereda Nyeri/Kortikosteroid',
] as const;

const DOMINANT_ACTIVITY_OPTIONS = [
  'Duduk >6 jam',
  'Menyetir',
  'Berdiri/Angkat Berat',
  'Ibu Rumah Tangga',
  'Aktivitas Campuran',
] as const;

const SLEEP_OPTIONS = ['< 5 jam', '5–6 jam', '6–7 jam', '7–8 jam', '> 8 jam'] as const;

const STEP_LABELS = [
  'Keluhan & Pola',
  'Pemeriksaan Cepat',
  'Keamanan Medis',
  'Kebiasaan & Catatan',
] as const;

function toggleArrayItem(arr: string[], item: string): string[] {
  return arr.includes(item) ? arr.filter((x) => x !== item) : [...arr, item];
}

function getVasBadgeStyle(vas: number): string {
  if (vas >= 8) return 'bg-red-600 text-white';
  if (vas >= 5) return 'bg-amber-500 text-white';
  if (vas >= 2) return 'bg-emerald-600 text-white';
  return 'bg-teal-600 text-white';
}

function parseMasterMeds(raw: unknown): { chips: string[]; details: string } {
  if (!Array.isArray(raw)) return { chips: [], details: '' };
  const chips: string[] = [];
  const extras: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    if (item.startsWith('Detail:')) {
      extras.push(item.replace(/^Detail:\s*/i, '').trim());
    } else if ((REGULAR_MED_OPTIONS as readonly string[]).includes(item)) {
      chips.push(item);
    } else if (item.trim()) {
      extras.push(item.trim());
    }
  }
  return { chips, details: extras.join(', ') };
}

function parseMasterAllergies(raw: unknown): string {
  if (Array.isArray(raw)) {
    return raw.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).join(', ');
  }
  if (typeof raw === 'string') return raw;
  return '';
}

function parseMasterMedicalHistory(raw: unknown): string {
  if (raw && typeof raw === 'object' && 'summary' in raw) {
    const s = (raw as { summary?: unknown }).summary;
    return typeof s === 'string' ? s : '';
  }
  return '';
}

export default function TotokAssessmentStepper({
  initialData,
  appointmentPrefill,
  masterProfilePrefill,
  isLocked = false,
  isSaving = false,
  onSaveDraft,
  onSaveAndAnalyze,
}: TotokAssessmentStepperProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [autoSaveMsg, setAutoSaveMsg] = useState<string | null>(null);

  // Step 1: Subjective
  const [visitChiefComplaint, setVisitChiefComplaint] = useState<string>('');
  const [complaintMode, setComplaintMode] = useState<'keluhan_baru' | 'lanjutan'>('keluhan_baru');
  const [locations, setLocations] = useState<string[]>([]);
  const [side, setSide] = useState<'Kiri' | 'Kanan' | 'Keduanya'>('Keduanya');
  const [sensations, setSensations] = useState<string[]>([]);
  const [triggers, setTriggers] = useState<string[]>([]);
  const [relievers, setRelievers] = useState<string[]>([]);
  const [vasScore, setVasScore] = useState<number>(5);
  const [duration, setDuration] = useState<string>('1–4 minggu');

  // Step 2: Objective
  const [systolicBp, setSystolicBp] = useState<string>('');
  const [diastolicBp, setDiastolicBp] = useState<string>('');
  const [bloodSugar, setBloodSugar] = useState<string>('');
  const [neckShoulder, setNeckShoulder] = useState<MovementTestResult>('Normal');
  const [forwardBend, setForwardBend] = useState<MovementTestResult>('Normal');
  const [legRaiseSquat, setLegRaiseSquat] = useState<MovementTestResult>('Normal');
  const [palpationFindings, setPalpationFindings] = useState<string[]>([]);
  const [palpationNote, setPalpationNote] = useState<string>('');

  // Step 3: Safety Screening
  const [regularMeds, setRegularMeds] = useState<string[]>([]);
  const [medDetails, setMedDetails] = useState<string>('');
  const [allergiesNote, setAllergiesNote] = useState<string>('');
  const [medicalHistoryNote, setMedicalHistoryNote] = useState<string>('');
  const [allClearConfirmed, setAllClearConfirmed] = useState<boolean>(true);
  const [redFlags, setRedFlags] = useState<string[]>([]);

  // Step 4: Lifestyle & Practitioner Note
  const [dominantActivity, setDominantActivity] = useState<string>('Duduk >6 jam');
  const [avgSleepHours, setAvgSleepHours] = useState<string>('6–7 jam');
  const [practitionerNote, setPractitionerNote] = useState<string>('');

  // Hydrate from encounter draft or master profile prefill
  useEffect(() => {
    const subj = initialData?.subjective_json;
    const obj = initialData?.objective_json;
    const safety = initialData?.safety_screening_json;
    const life = initialData?.lifestyle_json;

    const masterMeds = parseMasterMeds(masterProfilePrefill?.active_medications_json);
    const masterAllergy = parseMasterAllergies(masterProfilePrefill?.allergies_json);
    const masterHist = parseMasterMedicalHistory(masterProfilePrefill?.medical_history_json);

    setVisitChiefComplaint(
      subj?.visit_chief_complaint || appointmentPrefill?.complaint || ''
    );
    setComplaintMode(
      subj?.complaint_mode || appointmentPrefill?.complaintMode || 'keluhan_baru'
    );
    setLocations(Array.isArray(subj?.locations) ? subj.locations : []);
    setSide(subj?.side || 'Keduanya');
    setSensations(Array.isArray(subj?.sensations) ? subj.sensations : []);
    setTriggers(Array.isArray(subj?.triggers) ? subj.triggers : []);
    setRelievers(Array.isArray(subj?.relievers) ? subj.relievers : []);
    setVasScore(typeof subj?.vas_score === 'number' ? subj.vas_score : 5);
    setDuration(subj?.duration || '1–4 minggu');

    setSystolicBp(obj?.systolic_bp ? String(obj.systolic_bp) : '');
    setDiastolicBp(obj?.diastolic_bp ? String(obj.diastolic_bp) : '');
    setBloodSugar(obj?.blood_sugar_mgdl ? String(obj.blood_sugar_mgdl) : '');
    setNeckShoulder(obj?.movement_tests?.neck_shoulder || 'Normal');
    setForwardBend(obj?.movement_tests?.forward_bend || 'Normal');
    setLegRaiseSquat(obj?.movement_tests?.leg_raise_squat || 'Normal');
    setPalpationFindings(Array.isArray(obj?.palpation_findings) ? obj.palpation_findings : []);
    setPalpationNote(obj?.palpation_note || '');

    setRegularMeds(
      Array.isArray(safety?.regular_medications) ? safety.regular_medications : masterMeds.chips
    );
    setMedDetails(safety?.medication_details ?? masterMeds.details);
    setAllergiesNote(safety?.allergies_note ?? masterAllergy);
    setMedicalHistoryNote(safety?.medical_history_note ?? masterHist);
    const rfList = Array.isArray(safety?.red_flags) ? safety.red_flags : [];
    setRedFlags(rfList);
    setAllClearConfirmed(rfList.length === 0 ? (safety?.all_clear_confirmed ?? true) : false);

    setDominantActivity(
      life?.dominant_activity || masterProfilePrefill?.occupation_posture || 'Duduk >6 jam'
    );
    setAvgSleepHours(life?.avg_sleep_hours || '6–7 jam');
    setPractitionerNote(life?.practitioner_note || '');
  }, [initialData, appointmentPrefill, masterProfilePrefill]);

  const buildPayload = (): TotokStepperPayload => {
    const trimmedTitle = visitChiefComplaint.trim();
    const chiefSummary =
      trimmedTitle ||
      [
        locations.length > 0 ? `${locations.join(', ')} (${side})` : null,
        sensations.length > 0 ? sensations.join(', ') : null,
        `VAS ${vasScore}/10`,
      ]
        .filter(Boolean)
        .join(' • ');

    return {
      subjective_json: {
        visit_chief_complaint: trimmedTitle || undefined,
        complaint_mode: complaintMode,
        locations,
        side,
        sensations,
        triggers,
        relievers,
        vas_score: vasScore,
        duration,
        chief_complaint: chiefSummary,
      },
      objective_json: {
        systolic_bp: systolicBp ? Number(systolicBp) || null : null,
        diastolic_bp: diastolicBp ? Number(diastolicBp) || null : null,
        blood_sugar_mgdl: bloodSugar ? Number(bloodSugar) || null : null,
        movement_tests: {
          neck_shoulder: neckShoulder,
          forward_bend: forwardBend,
          leg_raise_squat: legRaiseSquat,
        },
        palpation_findings: palpationFindings,
        palpation_note: palpationNote.trim(),
      },
      safety_screening_json: {
        regular_medications: regularMeds,
        medication_details: medDetails.trim(),
        allergies_note: allergiesNote.trim(),
        medical_history_note: medicalHistoryNote.trim(),
        all_clear_confirmed: redFlags.length === 0 && allClearConfirmed,
        red_flags: redFlags,
        has_red_flag: redFlags.length > 0,
      },
      lifestyle_json: {
        dominant_activity: dominantActivity,
        avg_sleep_hours: avgSleepHours,
        practitioner_note: practitionerNote.trim(),
      },
    };
  };

  const handleStepChange = async (nextStep: 1 | 2 | 3 | 4) => {
    if (!isLocked) {
      try {
        await onSaveDraft(buildPayload(), { silent: true });
        setAutoSaveMsg('Draft tersimpan otomatis');
        setTimeout(() => setAutoSaveMsg(null), 2000);
      } catch {
        // Non-blocking auto-save
      }
    }
    setStep(nextStep);
  };

  const hasRedFlag = redFlags.length > 0;

  return (
    <div className="rounded-2xl border border-emerald-200 bg-white shadow-xs overflow-hidden">
      {/* Header & Stepper Indicator */}
      <div className="border-b border-emerald-100 bg-emerald-50/70 px-5 py-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-700 text-white shadow-xs">
              <Activity className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-emerald-950">
                Asesmen Klinik Totok Saraf (±2 Menit)
              </h3>
              <p className="text-[11px] text-emerald-800">
                Langkah {step} dari 4 — <strong>{STEP_LABELS[step - 1]}</strong>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {autoSaveMsg && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                <Check className="h-3 w-3" />
                <span>{autoSaveMsg}</span>
              </span>
            )}
            {isLocked && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-700 px-2.5 py-1 text-[10px] font-extrabold text-white">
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
                    ? 'border-emerald-600 bg-emerald-600 text-white shadow-2xs'
                    : isPast
                    ? 'border-emerald-200 bg-emerald-100/80 text-emerald-900 hover:bg-emerald-100'
                    : 'border-emerald-100 bg-white text-gray-500 hover:border-emerald-300'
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
        {/* LANGKAH 1 — KELUHAN & PEMBEDA POLA */}
        {step === 1 && (
          <div className="space-y-5">
            {/* 0. Judul Keluhan Spesifik Kunjungan Ini + Mode Keluhan Baru vs Lanjutan */}
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-extrabold text-emerald-950">
                  Judul Keluhan Utama Kunjungan Ini
                </label>
                <div className="inline-flex rounded-lg border border-emerald-200 bg-white p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setComplaintMode('keluhan_baru')}
                    className={`rounded-md px-2.5 py-1 font-bold transition ${
                      complaintMode === 'keluhan_baru'
                        ? 'bg-emerald-700 text-white'
                        : 'text-emerald-900 hover:bg-emerald-50'
                    }`}
                  >
                    Kunjungan Keluhan Baru (Berbeda)
                  </button>
                  <button
                    type="button"
                    onClick={() => setComplaintMode('lanjutan')}
                    className={`rounded-md px-2.5 py-1 font-bold transition ${
                      complaintMode === 'lanjutan'
                        ? 'bg-teal-700 text-white'
                        : 'text-emerald-900 hover:bg-emerald-50'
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
                placeholder="Contoh: Pinggang kanan menjalar ke betis / Kaki kiri bengkak kebas"
                className="w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-gray-900 focus:border-emerald-600 focus:outline-hidden"
              />
            </div>

            {/* 1. Lokasi & Sisi */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-extrabold text-gray-800">
                  1. Lokasi Keluhan Utama (bisa pilih lebih dari satu)
                </label>
                <div className="inline-flex rounded-lg border border-emerald-200 bg-emerald-50/50 p-0.5 text-[11px]">
                  {SIDE_OPTIONS.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setSide(opt)}
                      className={`rounded-md px-2.5 py-1 font-bold transition ${
                        side === opt
                          ? 'bg-emerald-700 text-white shadow-2xs'
                          : 'text-emerald-900 hover:bg-emerald-100'
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {LOCATION_OPTIONS.map((loc) => {
                  const active = locations.includes(loc);
                  return (
                    <button
                      key={loc}
                      type="button"
                      onClick={() => setLocations((prev) => toggleArrayItem(prev, loc))}
                      className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                        active
                          ? 'border-emerald-600 bg-emerald-600 text-white shadow-2xs'
                          : 'border-gray-200 bg-white text-gray-700 hover:border-emerald-300 hover:bg-emerald-50/50'
                      }`}
                    >
                      {active ? `✓ ${loc}` : loc}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2. Sifat Rasa */}
            <div className="space-y-2">
              <label className="block text-xs font-extrabold text-gray-800">
                2. Seperti Apa Rasanya?
              </label>
              <div className="flex flex-wrap gap-2">
                {SENSATION_OPTIONS.map((item) => {
                  const active = sensations.includes(item);
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setSensations((prev) => toggleArrayItem(prev, item))}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                        active
                          ? 'border-emerald-600 bg-emerald-100 text-emerald-950'
                          : 'border-gray-200 bg-white text-gray-700 hover:border-emerald-300'
                      }`}
                    >
                      {active ? `✓ ${item}` : item}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. Pemicu & Pereda */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="block text-xs font-extrabold text-gray-800">
                  3. Pemicu Makin Sakit
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {TRIGGER_OPTIONS.map((item) => {
                    const active = triggers.includes(item);
                    return (
                      <button
                        key={item}
                        type="button"
                        onClick={() => setTriggers((prev) => toggleArrayItem(prev, item))}
                        className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition ${
                          active
                            ? 'border-amber-500 bg-amber-50 text-amber-950'
                            : 'border-gray-200 bg-white text-gray-700 hover:border-amber-300'
                        }`}
                      >
                        {item}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-extrabold text-gray-800">
                  4. Hal yang Meredakan
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {RELIEVER_OPTIONS.map((item) => {
                    const active = relievers.includes(item);
                    return (
                      <button
                        key={item}
                        type="button"
                        onClick={() => setRelievers((prev) => toggleArrayItem(prev, item))}
                        className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition ${
                          active
                            ? 'border-teal-600 bg-teal-50 text-teal-950'
                            : 'border-gray-200 bg-white text-gray-700 hover:border-teal-300'
                        }`}
                      >
                        {item}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* 5. Skala Nyeri VAS + Durasi */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 rounded-xl border border-emerald-100 bg-emerald-50/40 p-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-extrabold text-gray-800">
                    5. Skala Nyeri Saat Ini (VAS 0–10)
                  </label>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-black ${getVasBadgeStyle(vasScore)}`}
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
                  onChange={(e) => setVasScore(Number(e.target.value))}
                  className="w-full h-2.5 rounded-lg appearance-none cursor-pointer accent-emerald-700"
                  style={{
                    background:
                      'linear-gradient(to right, #10b981 0%, #f59e0b 50%, #dc2626 100%)',
                  }}
                />
                <div className="flex justify-between text-[10px] font-semibold text-gray-500">
                  <span>0 (Nyaman)</span>
                  <span>5 (Sedang)</span>
                  <span>10 (Sangat Berat)</span>
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-extrabold text-gray-800">
                  Sudah Berapa Lama Dirasakan?
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {DURATION_OPTIONS.map((dur) => (
                    <button
                      key={dur}
                      type="button"
                      onClick={() => setDuration(dur)}
                      className={`rounded-lg border py-1.5 px-2 text-xs font-bold transition ${
                        duration === dur
                          ? 'border-emerald-700 bg-emerald-700 text-white'
                          : 'border-gray-200 bg-white text-gray-700 hover:border-emerald-300'
                      }`}
                    >
                      {dur}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* LANGKAH 2 — PEMERIKSAAN CEPAT DI TEMPAT (OBJEKTIF) */}
        {step === 2 && (
          <div className="space-y-5">
            {/* 1. Tensi & Gula Darah */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-extrabold text-gray-800">
                  1. Tensi & Gula Darah Sewaktu
                </label>
                <span className="text-[11px] font-semibold text-gray-400">
                  Opsional, isi bila diukur
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-gray-600 mb-1">
                    Sistolik (mmHg)
                  </label>
                  <input
                    type="number"
                    min={60}
                    max={260}
                    value={systolicBp}
                    onChange={(e) => setSystolicBp(e.target.value)}
                    placeholder="Contoh: 130"
                    className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs font-mono font-bold focus:border-emerald-600 focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-600 mb-1">
                    Diastolik (mmHg)
                  </label>
                  <input
                    type="number"
                    min={40}
                    max={160}
                    value={diastolicBp}
                    onChange={(e) => setDiastolicBp(e.target.value)}
                    placeholder="Contoh: 85"
                    className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs font-mono font-bold focus:border-emerald-600 focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-600 mb-1">
                    Gula Darah Sewaktu (mg/dL)
                  </label>
                  <input
                    type="number"
                    min={40}
                    max={600}
                    value={bloodSugar}
                    onChange={(e) => setBloodSugar(e.target.value)}
                    placeholder="Contoh: 118"
                    className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs font-mono font-bold focus:border-emerald-600 focus:outline-hidden"
                  />
                </div>
              </div>
            </div>

            {/* 2. 3 Tes Gerak Sederhana */}
            <div className="space-y-2.5">
              <label className="block text-xs font-extrabold text-gray-800">
                2. Tiga Tes Gerak Sederhana di Tempat
              </label>
              <div className="space-y-2">
                {(
                  [
                    {
                      label: 'Menoleh / Angkat Bahu',
                      value: neckShoulder,
                      setter: setNeckShoulder,
                    },
                    {
                      label: 'Membungkuk ke Depan',
                      value: forwardBend,
                      setter: setForwardBend,
                    },
                    {
                      label: 'Angkat Kaki / Jongkok Ringan',
                      value: legRaiseSquat,
                      setter: setLegRaiseSquat,
                    },
                  ] as const
                ).map((test) => (
                  <div
                    key={test.label}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-gray-200 bg-gray-50/50 px-3.5 py-2.5"
                  >
                    <span className="text-xs font-bold text-gray-800">{test.label}</span>
                    <div className="grid grid-cols-3 gap-1.5 sm:w-64">
                      {MOVEMENT_RESULTS.map((res) => (
                        <button
                          key={res}
                          type="button"
                          onClick={() => test.setter(res)}
                          className={`rounded-lg py-1.5 text-[11px] font-extrabold border transition ${
                            test.value === res
                              ? res === 'Normal'
                                ? 'border-emerald-600 bg-emerald-600 text-white'
                                : res === 'Terbatas'
                                ? 'border-amber-500 bg-amber-500 text-white'
                                : 'border-red-600 bg-red-600 text-white'
                              : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-100'
                          }`}
                        >
                          {res}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 3. Temuan Palpasi Praktisi */}
            <div className="space-y-2.5">
              <label className="block text-xs font-extrabold text-gray-800">
                3. Temuan Palpasi Tangan Praktisi
              </label>
              <div className="flex flex-wrap gap-2">
                {PALPATION_OPTIONS.map((item) => {
                  const active = palpationFindings.includes(item);
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setPalpationFindings((prev) => toggleArrayItem(prev, item))}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                        active
                          ? 'border-emerald-600 bg-emerald-600 text-white'
                          : 'border-gray-200 bg-white text-gray-700 hover:border-emerald-300'
                      }`}
                    >
                      {active ? `✓ ${item}` : item}
                    </button>
                  );
                })}
              </div>
              <input
                type="text"
                value={palpationNote}
                onChange={(e) => setPalpationNote(e.target.value)}
                placeholder="Catatan palpasi 1 baris (misal: piriformis kiri keras & bahu kanan lebih tinggi)..."
                className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs focus:border-emerald-600 focus:outline-hidden"
              />
            </div>
          </div>
        )}

        {/* LANGKAH 3 — KEAMANAN MEDIS (LAMPU LALU LINTAS) */}
        {step === 3 && (
          <div className="space-y-5">
            {/* 1. Obat Rutin */}
            <div className="space-y-2.5">
              <label className="block text-xs font-extrabold text-gray-800">
                1. Obat Rutin Saat Ini (otomatis tersimpan ke profil master pasien)
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {REGULAR_MED_OPTIONS.map((med) => {
                  const active = regularMeds.includes(med);
                  return (
                    <button
                      key={med}
                      type="button"
                      onClick={() => setRegularMeds((prev) => toggleArrayItem(prev, med))}
                      className={`rounded-xl border-2 px-3 py-2.5 text-left text-xs font-extrabold transition ${
                        active
                          ? 'border-amber-500 bg-amber-50 text-amber-950'
                          : 'border-gray-200 bg-white text-gray-700 hover:border-gray-300'
                      }`}
                    >
                      {active ? `✓ ${med}` : med}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                <input
                  type="text"
                  value={medDetails}
                  onChange={(e) => setMedDetails(e.target.value)}
                  placeholder="Nama obat singkat (misal: Amlodipine 5mg)"
                  className="rounded-xl border border-gray-200 px-3 py-2 text-xs focus:border-emerald-600 focus:outline-hidden"
                />
                <input
                  type="text"
                  value={allergiesNote}
                  onChange={(e) => setAllergiesNote(e.target.value)}
                  placeholder="Riwayat alergi (obat / minyak gosok / makanan)"
                  className="rounded-xl border border-gray-200 px-3 py-2 text-xs focus:border-emerald-600 focus:outline-hidden"
                />
                <input
                  type="text"
                  value={medicalHistoryNote}
                  onChange={(e) => setMedicalHistoryNote(e.target.value)}
                  placeholder="Riwayat operasi / cedera lama / penyakit penyerta"
                  className="rounded-xl border border-gray-200 px-3 py-2 text-xs focus:border-emerald-600 focus:outline-hidden"
                />
              </div>
            </div>

            {/* 2. 5 Ceklis Cepat Tanda Bahaya (Red Flag) */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-extrabold text-gray-800">
                  2. Ceklis Cepat Tanda Bahaya (Red Flag Medis)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setRedFlags([]);
                    setAllClearConfirmed(true);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition border ${
                    !hasRedFlag && allClearConfirmed
                      ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs'
                      : 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                  }`}
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>Semua Aman (Tidak Ada Tanda Bahaya)</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {TOTOK_RED_FLAG_OPTIONS.map((flag) => {
                  const checked = redFlags.includes(flag);
                  return (
                    <button
                      key={flag}
                      type="button"
                      onClick={() => {
                        const next = toggleArrayItem(redFlags, flag);
                        setRedFlags(next);
                        setAllClearConfirmed(next.length === 0);
                      }}
                      className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-xs font-bold transition ${
                        checked
                          ? 'border-red-500 bg-red-50 text-red-900'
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
                      <span>{flag}</span>
                    </button>
                  );
                })}
              </div>

              {hasRedFlag && (
                <div className="rounded-xl border-2 border-red-500 bg-red-50 p-4 flex items-start gap-3 text-xs text-red-950">
                  <ShieldAlert className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-black text-red-800">
                      PERINGATAN RED FLAG — Rekomendasi Rujuk Medis Terlebih Dahulu
                    </div>
                    <p className="leading-relaxed text-red-900">
                      Ditemukan {redFlags.length} tanda bahaya medis ({redFlags.join('; ')}). Tunda
                      penekanan/manipulasi kuat pada area berisiko dan sarankan pasien segera
                      menjalani evaluasi pemeriksaan medis di fasilitas kesehatan terdekat.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* LANGKAH 4 — KEBIASAAN PENGULANG & CATATAN PRAKTISI */}
        {step === 4 && (
          <div className="space-y-5">
            <div className="space-y-2">
              <label className="block text-xs font-extrabold text-gray-800">
                1. Aktivitas Harian Dominan (Pemicu Postur)
              </label>
              <div className="flex flex-wrap gap-2">
                {DOMINANT_ACTIVITY_OPTIONS.map((act) => (
                  <button
                    key={act}
                    type="button"
                    onClick={() => setDominantActivity(act)}
                    className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                      dominantActivity === act
                        ? 'border-emerald-700 bg-emerald-700 text-white'
                        : 'border-gray-200 bg-white text-gray-700 hover:border-emerald-300'
                    }`}
                  >
                    {act}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-extrabold text-gray-800">
                2. Rata-Rata Jam Tidur Per Malam
              </label>
              <div className="flex flex-wrap gap-2">
                {SLEEP_OPTIONS.map((sl) => (
                  <button
                    key={sl}
                    type="button"
                    onClick={() => setAvgSleepHours(sl)}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                      avgSleepHours === sl
                        ? 'border-emerald-600 bg-emerald-100 text-emerald-950'
                        : 'border-gray-200 bg-white text-gray-700 hover:border-emerald-300'
                    }`}
                  >
                    {sl}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-extrabold text-gray-800">
                3. Catatan Tambahan Praktisi (Opsional)
              </label>
              <textarea
                rows={3}
                value={practitionerNote}
                onChange={(e) => setPractitionerNote(e.target.value)}
                placeholder="Catatan singkat konteks pasien hari ini, target sesi, atau penyesuaian posisi meja terapi..."
                className="w-full rounded-xl border border-gray-200 p-3 text-xs focus:border-emerald-600 focus:outline-hidden"
              />
            </div>
          </div>
        )}
      </fieldset>

      {/* Footer Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-emerald-100 bg-gray-50/70 px-5 py-3.5">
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
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-extrabold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50"
            >
              {isSaving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              <span>Simpan Draft Asesmen</span>
            </button>
          )}

          {step < 4 ? (
            <button
              type="button"
              onClick={() => handleStepChange((step + 1) as 1 | 2 | 3 | 4)}
              disabled={isSaving}
              className="inline-flex items-center gap-1 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-extrabold text-white shadow-xs hover:bg-emerald-800 disabled:opacity-50"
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
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-extrabold text-white shadow-xs hover:bg-emerald-800 disabled:opacity-50"
              >
                {isSaving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                )}
                <span>Simpan & Lanjut ke Analisa AI</span>
              </button>
            )
          )}
        </div>
      </div>
    </div>
  );
}
