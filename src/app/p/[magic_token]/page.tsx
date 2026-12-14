'use client';

import { useState, useEffect, useCallback, use } from 'react';
import Link from 'next/link';
import {
  Heart,
  Brain,
  ShieldCheck,
  Activity,
  Calendar,
  Clock,
  MapPin,
  CheckCircle,
  AlertTriangle,
  RotateCcw,
  Sparkles,
  Lock,
  ArrowRight,
  TrendingDown,
  PhoneCall,
  Loader2,
  FileText,
  ChevronRight,
  ExternalLink,
  ShieldAlert,
  Star,
} from 'lucide-react';
import { formatWITADateTime, formatWITATime } from '@/lib/utils/timezone';
import { buildClinicWaUrl, CLINIC_WA_DISPLAY_COMPACT } from '@/lib/config/clinic';

interface DomainScores {
  nervous_autonomic?: number;
  metabolic_gut?: number;
  recovery_sleep?: number;
  emotional_stress?: number;
}

interface ProtocolPhase {
  phase: number;
  title: string;
  clinic_therapy: string;
  home_care: string[];
  evidence_tier?: string;
}

interface RutinitasWaktu {
  waktu: string;
  aksi: string[];
}

interface PanduanMakanMinum {
  dianjurkan: string[];
  pantangan_sementara: string[];
}

interface LangkahPraktisRumah {
  nama_latihan: string;
  tujuan_singkat: string;
  frekuensi: string;
  langkah_step_by_step: string[];
}

interface Peta3TahapItem {
  tahap: number;
  judul: string;
  yang_dilakukan_di_klinik: string;
  fokus_di_rumah: string;
  tanda_kemajuan_yang_diharapkan: string;
}

interface PatientGuide {
  apa_yang_terjadi: string;
  rutinitas_harian: RutinitasWaktu[];
  panduan_makan_minum: PanduanMakanMinum;
  langkah_praktis_rumah: LangkahPraktisRumah[];
  panduan_saat_kambuh: string[];
  peta_3_tahap: Peta3TahapItem[];
}

interface SafetyAuditItem {
  item: string;
  traffic_light: 'GREEN' | 'YELLOW' | 'RED';
  reason: string;
}

interface ProgressLog {
  id: string;
  pain_score: number;
  sleep_score: number;
  stress_score: number;
  adherence_pct: number;
  patient_note: string | null;
  ai_adaptation_alert: string | null;
  systolic_bp?: number | null;
  diastolic_bp?: number | null;
  blood_sugar_mgdl?: number | null;
  blood_sugar_context?: string | null;
  completed_habits_json?: string[] | null;
  logged_at: string;
}

export default function PatientPortalPage({
  params,
}: {
  params: Promise<{ magic_token: string }>;
}) {
  const resolvedParams = use(params);
  const magicToken = resolvedParams.magic_token;

  // PIN Lock State
  const [isLocked, setIsLocked] = useState(true);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [isVerifyingPin, setIsVerifyingPin] = useState(false);

  // Portal Data State
  const [isLoading, setIsLoading] = useState(false);
  const [patientData, setPatientData] = useState<{ id: string; full_name: string; magic_token: string } | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [appointment, setAppointment] = useState<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [activeAppointment, setActiveAppointment] = useState<any>(null);
  const [reviewStatus, setReviewStatus] = useState<{
    eligible_appointment_id: string | null;
    has_review: boolean;
    rating: number | null;
    service_label: string | null;
  } | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [protocol, setProtocol] = useState<any>(null);
  const [progressLogs, setProgressLogs] = useState<ProgressLog[]>([]);

  // In-Portal Review Form State
  const [reviewRating, setReviewRating] = useState<number>(5);
  const [reviewText, setReviewText] = useState<string>('');
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);
  const [reviewResult, setReviewResult] = useState<{
    routed_to_gmaps: boolean;
    gmaps_url?: string | null;
  } | null>(null);

  // Navigation Tab State
  const [activeTab, setActiveTab] = useState<'ROOT_CAUSE' | 'PROGRESS' | 'PROTOCOL' | 'APPOINTMENT'>('ROOT_CAUSE');

  // Check-In Form State
  const [painScore, setPainScore] = useState(5);
  const [sleepScore, setSleepScore] = useState(6);
  const [stressScore, setStressScore] = useState(5);
  const [adherencePct, setAdherencePct] = useState(100);
  const [patientNote, setPatientNote] = useState('');
  const [isSubmittingCheckIn, setIsSubmittingCheckIn] = useState(false);
  const [checkInSuccessMsg, setCheckInSuccessMsg] = useState<string | null>(null);

  // Optional Home Vitals State (BP & Blood Sugar)
  const [systolicBp, setSystolicBp] = useState<string>('');
  const [diastolicBp, setDiastolicBp] = useState<string>('');
  const [bloodSugar, setBloodSugar] = useState<string>('');
  const [bloodSugarContext, setBloodSugarContext] = useState<'SEWAKTU' | 'PUASA' | '2_JAM_PP'>('SEWAKTU');
  const [showVitalsForm, setShowVitalsForm] = useState(false);
  const [urgentWarning, setUrgentWarning] = useState<string | null>(null);

  // Home Care Checklist
  const [completedItems, setCompletedItems] = useState<Record<string, boolean>>({});

  // Fetch Portal Data
  const fetchPortalData = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch(`/api/patient/portal?token=${magicToken}`, {
        cache: 'no-store',
      });
      if (res.status === 401) {
        setIsLocked(true);
        return;
      }
      const data = await res.json();
      if (data.success) {
        setPatientData(data.patient);
        setAppointment(data.appointment);
        setActiveAppointment(data.active_appointment || null);
        setReviewStatus(data.review_status || null);
        setProtocol(data.protocol);
        setProgressLogs(data.progress_logs || []);

        // Restore latest completed habits if available
        if (data.progress_logs && data.progress_logs.length > 0) {
          const latestWithHabits = [...data.progress_logs]
            .reverse()
            .find((l: any) => l.completed_habits_json && l.completed_habits_json.length > 0);
          if (latestWithHabits && Array.isArray(latestWithHabits.completed_habits_json)) {
            const hMap: Record<string, boolean> = {};
            latestWithHabits.completed_habits_json.forEach((k: string) => {
              hMap[k] = true;
            });
            setCompletedItems(hMap);
          }
        }

        setIsLocked(false);
      } else {
        setIsLocked(true);
      }
    } catch (err) {
      console.warn('[Patient Portal] Fetch failed:', err);
      setIsLocked(true);
    } finally {
      setIsLoading(false);
    }
  }, [magicToken]);

  // Initial load check
  useEffect(() => {
    fetchPortalData();
  }, [fetchPortalData]);

  // Handle PIN Submission
  const handleVerifyPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pinInput.trim().length !== 4) {
      setPinError('Masukkan 4 digit terakhir nomor WhatsApp Anda.');
      return;
    }

    setIsVerifyingPin(true);
    setPinError(null);

    try {
      const res = await fetch('/api/patient/verify-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          magic_token: magicToken,
          pin_last4: pinInput.trim(),
        }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setIsLocked(false);
        setPatientData(data.patient);
        await fetchPortalData();
      } else {
        setPinError(data.error || 'PIN 4 digit tidak cocok.');
      }
    } catch {
      setPinError('Gagal menghubungi server. Periksa koneksi internet Anda.');
    } finally {
      setIsVerifyingPin(false);
    }
  };

  // Toggle habit checkbox and automatically update adherence %
  const handleToggleHabit = (key: string) => {
    const isCurrentlyDone = !!completedItems[key];
    const updated = { ...completedItems, [key]: !isCurrentlyDone };
    setCompletedItems(updated);

    const protocolPhasesList: ProtocolPhase[] = protocol?.protocol_phases || [];
    let totalHabits = 0;
    protocolPhasesList.forEach((p) => {
      totalHabits += p.home_care?.length || 0;
    });

    if (totalHabits > 0) {
      const doneCount = Object.keys(updated).filter((k) => updated[k]).length;
      const pct = Math.min(100, Math.round((doneCount / totalHabits) * 100));
      setAdherencePct(pct);
    }
  };

  // Handle Progress Check-In Submit
  const handleCheckInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmittingCheckIn(true);
    setCheckInSuccessMsg(null);

    try {
      const activeHabits = Object.keys(completedItems).filter((k) => completedItems[k]);

      const res = await fetch('/api/patient/progress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          magic_token: magicToken,
          pain_score: painScore,
          sleep_score: sleepScore,
          stress_score: stressScore,
          adherence_pct: adherencePct,
          patient_note: patientNote,
          systolic_bp: systolicBp ? parseInt(systolicBp, 10) : null,
          diastolic_bp: diastolicBp ? parseInt(diastolicBp, 10) : null,
          blood_sugar_mgdl: bloodSugar ? parseInt(bloodSugar, 10) : null,
          blood_sugar_context: bloodSugar ? bloodSugarContext : null,
          completed_habits_json: activeHabits,
        }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setCheckInSuccessMsg('Check-in berhasil disimpan! Terima kasih sudah memantau pemulihan Anda.');
        if (data.urgent_patient_warning) {
          setUrgentWarning(data.urgent_patient_warning);
        } else {
          setUrgentWarning(null);
        }
        setPatientNote('');
        await fetchPortalData();
      } else {
        alert(data.error || 'Gagal menyimpan check-in.');
      }
    } catch {
      alert('Terjadi kesalahan jaringan saat menyimpan check-in.');
    } finally {
      setIsSubmittingCheckIn(false);
    }
  };

  // ---------------------------------------------------------------------------
  // VIEW: PIN LOCK SCREEN
  // ---------------------------------------------------------------------------
  if (isLocked) {
    return (
      <div className="min-h-screen bg-klinik-bg flex flex-col justify-center items-center px-4 py-8">
        <div className="w-full max-w-sm bg-white rounded-3xl p-7 shadow-xl border border-gray-100 text-center">
          <div className="w-16 h-16 bg-klinik-primary/10 rounded-2xl flex items-center justify-center mx-auto mb-4 text-klinik-primary">
            <Lock className="w-8 h-8" />
          </div>

          <h1 className="text-2xl font-bold text-klinik-primary font-serif mb-2">
            Portal Pasien
          </h1>
          <p className="text-sm text-gray-500 mb-6">
            Demi keamanan data medis pribadi Anda, masukkan <strong>4 digit terakhir nomor WhatsApp</strong> Anda untuk membuka aplikasi:
          </p>

          <form onSubmit={handleVerifyPin} className="space-y-4">
            <div>
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
                placeholder="• • • •"
                className="w-48 text-center text-3xl font-mono tracking-widest py-3 border-2 border-gray-200 rounded-2xl focus:border-klinik-gold focus:ring-2 focus:ring-klinik-gold/30 outline-none"
                autoFocus
              />
            </div>

            {pinError && (
              <p className="text-sm text-red-600 bg-red-50 p-2.5 rounded-xl font-medium">
                {pinError}
              </p>
            )}

            <button
              type="submit"
              disabled={isVerifyingPin || pinInput.length !== 4}
              className="w-full py-3.5 bg-klinik-primary hover:bg-klinik-primary/95 text-white font-semibold rounded-2xl shadow-lg transition-all disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {isVerifyingPin ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>Memverifikasi...</span>
                </>
              ) : (
                <>
                  <span>Buka Aplikasi Pasien</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-gray-100 text-xs text-gray-400">
            Klinik Ruang Pulih Makassar • Jl. Batua Raya 10B No. 9
          </div>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // VIEW: MAIN PWA PORTAL
  // ---------------------------------------------------------------------------
  const domainScores: DomainScores = protocol?.domain_scores || {};
  const protocolPhases: ProtocolPhase[] = protocol?.protocol_phases || [];
  const safetyAudit: SafetyAuditItem[] = protocol?.safety_audit || [];

  return (
    <div className="min-h-screen bg-klinik-bg pb-24">
      {/* Top App Header */}
      <header className="bg-klinik-primary text-white px-5 pt-7 pb-6 rounded-b-[2rem] shadow-lg">
        <div className="max-w-lg mx-auto flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="text-xs bg-klinik-gold/20 text-klinik-gold px-2.5 py-0.5 rounded-full font-medium">
                Aplikasi Pasien
              </span>
            </div>
            <h1 className="text-xl font-bold font-serif">
              Halo, {patientData?.full_name?.split(' ')[0] || 'Bapak/Ibu'}
            </h1>
            <p className="text-xs text-gray-300">Ruang Pulih • Makassar</p>
          </div>

          <button
            onClick={async () => {
              try {
                await fetch('/api/patient/logout', { method: 'POST' });
              } catch {
                // Ignore network failure on local lock
              }
              setIsLocked(true);
            }}
            className="p-2.5 bg-white/10 hover:bg-white/20 rounded-2xl text-white/80 transition-colors"
            title="Kunci Aplikasi"
          >
            <Lock className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Navigation Tabs */}
      <div className="max-w-lg mx-auto px-4 mt-4">
        <div className="grid grid-cols-4 bg-white/80 backdrop-blur p-1 rounded-2xl shadow-sm border border-gray-200/60 text-xs font-semibold text-gray-500">
          <button
            onClick={() => setActiveTab('ROOT_CAUSE')}
            className={`py-2.5 rounded-xl transition-all ${
              activeTab === 'ROOT_CAUSE'
                ? 'bg-klinik-primary text-white shadow-sm'
                : 'hover:text-klinik-primary'
            }`}
          >
            Akar Masalah
          </button>
          <button
            onClick={() => setActiveTab('PROGRESS')}
            className={`py-2.5 rounded-xl transition-all ${
              activeTab === 'PROGRESS'
                ? 'bg-klinik-primary text-white shadow-sm'
                : 'hover:text-klinik-primary'
            }`}
          >
            Progres
          </button>
          <button
            onClick={() => setActiveTab('PROTOCOL')}
            className={`py-2.5 rounded-xl transition-all ${
              activeTab === 'PROTOCOL'
                ? 'bg-klinik-primary text-white shadow-sm'
                : 'hover:text-klinik-primary'
            }`}
          >
            Peta 21 Hari
          </button>
          <button
            onClick={() => setActiveTab('APPOINTMENT')}
            className={`py-2.5 rounded-xl transition-all ${
              activeTab === 'APPOINTMENT'
                ? 'bg-klinik-primary text-white shadow-sm'
                : 'hover:text-klinik-primary'
            }`}
          >
            Sesi & Jadwal
          </button>
        </div>
      </div>

      {/* Content Container */}
      <main className="max-w-lg mx-auto px-4 mt-4 space-y-4">
        {/* =================================================================== */}
        {/* TAB 1: AKAR MASALAH & 4 DOMAIN                                      */}
        {/* =================================================================== */}
        {activeTab === 'ROOT_CAUSE' && (
          <div className="space-y-4">
            {protocol?.status === 'WAITING_REVIEW' ? (
              <div className="bg-amber-50 border border-amber-200 rounded-3xl p-6 text-center">
                <div className="w-14 h-14 bg-amber-100 rounded-2xl flex items-center justify-center mx-auto mb-3 text-amber-700">
                  <Clock className="w-7 h-7" />
                </div>
                <h3 className="font-bold text-amber-900 font-serif text-lg mb-2">
                  Protokol Sedang Diverifikasi
                </h3>
                <p className="text-sm text-amber-800 leading-relaxed">
                  {protocol.message}
                </p>
                <div className="mt-4 pt-4 border-t border-amber-200/60 text-xs text-amber-700">
                  Admin WhatsApp Klinik: <strong>{CLINIC_WA_DISPLAY_COMPACT}</strong>
                </div>
              </div>
            ) : (
              <>
                {/* 4 Domain Health Scores */}
                <div className="bg-white rounded-3xl p-5 shadow-sm border border-gray-100">
                  <div className="flex items-center gap-2 mb-3">
                    <Sparkles className="w-5 h-5 text-klinik-gold" />
                    <h2 className="font-bold text-klinik-primary font-serif">
                      4 Skor Domain Kesehatan Tubuh
                    </h2>
                  </div>

                  <div className="space-y-3.5">
                    {/* Domain 1: Nervous */}
                    <div>
                      <div className="flex justify-between text-xs font-semibold text-gray-700 mb-1">
                        <span className="flex items-center gap-1.5">
                          <Brain className="w-3.5 h-3.5 text-klinik-primary" />
                          Saraf & Otonom
                        </span>
                        <span>{domainScores.nervous_autonomic ?? 50}/100</span>
                      </div>
                      <div className="w-full bg-gray-100 h-2.5 rounded-full overflow-hidden">
                        <div
                          className="bg-klinik-primary h-full rounded-full transition-all duration-700"
                          style={{ width: `${domainScores.nervous_autonomic ?? 50}%` }}
                        />
                      </div>
                    </div>

                    {/* Domain 2: Metabolic */}
                    <div>
                      <div className="flex justify-between text-xs font-semibold text-gray-700 mb-1">
                        <span className="flex items-center gap-1.5">
                          <Activity className="w-3.5 h-3.5 text-emerald-600" />
                          Usus & Metabolisme
                        </span>
                        <span>{domainScores.metabolic_gut ?? 50}/100</span>
                      </div>
                      <div className="w-full bg-gray-100 h-2.5 rounded-full overflow-hidden">
                        <div
                          className="bg-emerald-600 h-full rounded-full transition-all duration-700"
                          style={{ width: `${domainScores.metabolic_gut ?? 50}%` }}
                        />
                      </div>
                    </div>

                    {/* Domain 3: Sleep */}
                    <div>
                      <div className="flex justify-between text-xs font-semibold text-gray-700 mb-1">
                        <span className="flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-blue-600" />
                          Pemulihan Tidur
                        </span>
                        <span>{domainScores.recovery_sleep ?? 50}/100</span>
                      </div>
                      <div className="w-full bg-gray-100 h-2.5 rounded-full overflow-hidden">
                        <div
                          className="bg-blue-600 h-full rounded-full transition-all duration-700"
                          style={{ width: `${domainScores.recovery_sleep ?? 50}%` }}
                        />
                      </div>
                    </div>

                    {/* Domain 4: Emotional Stress */}
                    <div>
                      <div className="flex justify-between text-xs font-semibold text-gray-700 mb-1">
                        <span className="flex items-center gap-1.5">
                          <Heart className="w-3.5 h-3.5 text-purple-600" />
                          Stres & Emosional
                        </span>
                        <span>{domainScores.emotional_stress ?? 50}/100</span>
                      </div>
                      <div className="w-full bg-gray-100 h-2.5 rounded-full overflow-hidden">
                        <div
                          className="bg-purple-600 h-full rounded-full transition-all duration-700"
                          style={{ width: `${domainScores.emotional_stress ?? 50}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Patient Plain-Language Explanation */}
                {protocol?.summary && (
                  <div className="bg-white rounded-3xl p-5 shadow-sm border border-gray-100 space-y-3">
                    <h3 className="font-bold text-klinik-primary font-serif text-base">
                      Penjelasan Akar Masalah Tubuh Anda
                    </h3>
                    <p className="text-sm text-gray-700 leading-relaxed whitespace-pre-line">
                      {protocol.summary}
                    </p>
                    {protocol?.score_summary && (
                      <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-950 flex items-center justify-between">
                        <span className="font-semibold">
                          {protocol.score_summary.metric_label} (Sesi ke-{protocol.visit_number || 1}):
                        </span>
                        <span className="font-black">
                          {protocol.score_summary.pre ?? '-'} → {protocol.score_summary.post ?? '-'} / 10
                        </span>
                      </div>
                    )}
                    {protocol?.anchor_cue && (
                      <div className="rounded-2xl bg-indigo-50 border border-indigo-200 px-3.5 py-2.5 text-xs text-indigo-950">
                        <span className="font-bold block mb-0.5">Kalimat Jangkar Tenang Anda:</span>
                        <span>"{protocol.anchor_cue}"</span>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* =================================================================== */}
        {/* TAB 2: PROGRES PEMULIHAN & CHECK-IN 30 DETIK                        */}
        {/* =================================================================== */}
        {activeTab === 'PROGRESS' && (
          <div className="space-y-4">
            {/* Urgent Patient Warning Alert (from Agent 7 Guardrail) */}
            {urgentWarning && (
              <div className="bg-red-50 border-2 border-red-300 rounded-3xl p-5 text-red-950 space-y-2 shadow-sm animate-pulse">
                <div className="flex items-center gap-2 font-black text-red-700 text-sm">
                  <ShieldAlert className="w-5 h-5 text-red-600 shrink-0" />
                  <span>PERINGATAN PEMANTAUAN KESEHATAN</span>
                </div>
                <p className="text-xs leading-relaxed font-medium">
                  {urgentWarning}
                </p>
              </div>
            )}

            {/* SVG Trend Chart */}
            <div className="bg-white rounded-3xl p-5 shadow-sm border border-gray-100">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <TrendingDown className="w-5 h-5 text-klinik-primary" />
                  <h3 className="font-bold text-klinik-primary font-serif">
                    Grafik Tren Penurunan Nyeri
                  </h3>
                </div>
                <span className="text-xs bg-emerald-50 text-emerald-700 px-2.5 py-0.5 rounded-full font-medium">
                  {progressLogs.length} Log Tercatat
                </span>
              </div>

              {progressLogs.length < 2 ? (
                <div className="text-center py-6 bg-gray-50 rounded-2xl text-xs text-gray-500">
                  Lakukan check-in minimal 2 hari untuk melihat grafik tren pemulihan tubuh Anda.
                </div>
              ) : (
                <div className="w-full overflow-x-auto py-2">
                  {/* Pure SVG Line Chart (Zero External Dependency) */}
                  <svg viewBox="0 0 360 140" className="w-full h-36">
                    {/* Grid Lines */}
                    <line x1="30" y1="20" x2="350" y2="20" stroke="#f1f5f9" strokeWidth="1" />
                    <line x1="30" y1="60" x2="350" y2="60" stroke="#f1f5f9" strokeWidth="1" />
                    <line x1="30" y1="100" x2="350" y2="100" stroke="#f1f5f9" strokeWidth="1" />

                    <text x="5" y="24" fill="#94a3b8" fontSize="10">10</text>
                    <text x="12" y="64" fill="#94a3b8" fontSize="10">5</text>
                    <text x="12" y="104" fill="#94a3b8" fontSize="10">1</text>

                    {/* Chart Points Calculation */}
                    {(() => {
                      const points = progressLogs.slice(-7).map((log, index, arr) => {
                        const x = 40 + (index * (300 / Math.max(1, arr.length - 1)));
                        // pain 1..10 maps to y 100..20
                        const y = 100 - ((log.pain_score - 1) / 9) * 80;
                        return { x, y, pain: log.pain_score };
                      });

                      const pathD = points.reduce((acc, p, i) => `${acc} ${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`, '');

                      return (
                        <>
                          <path
                            d={pathD}
                            fill="none"
                            stroke="#0D3B2E"
                            strokeWidth="3"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          {points.map((p, i) => (
                            <g key={i}>
                              <circle cx={p.x} cy={p.y} r="5" fill="#D4AF37" stroke="#0D3B2E" strokeWidth="2" />
                              <text x={p.x - 4} y={p.y - 8} fill="#0D3B2E" fontSize="10" fontWeight="bold">
                                {p.pain}
                              </text>
                            </g>
                          ))}
                        </>
                      );
                    })()}
                  </svg>
                </div>
              )}
            </div>

            {/* History of Home Vitals (BP & Blood Sugar) */}
            {(() => {
              const vitalsLogs = progressLogs.filter((l) => l.systolic_bp || l.blood_sugar_mgdl);
              if (vitalsLogs.length === 0) return null;
              return (
                <div className="bg-white rounded-3xl p-4 shadow-sm border border-gray-100 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h4 className="font-bold text-xs text-klinik-primary flex items-center gap-1.5 font-serif">
                      <Activity className="w-3.5 h-3.5 text-klinik-gold" />
                      <span>Riwayat Tensi & Gula Darah Mandiri</span>
                    </h4>
                    <span className="text-[10px] text-gray-400">
                      {vitalsLogs.length} catatan
                    </span>
                  </div>
                  <div className="divide-y divide-gray-100 max-h-40 overflow-y-auto">
                    {vitalsLogs.slice(-5).reverse().map((log) => (
                      <div key={log.id} className="py-2 flex items-center justify-between text-xs">
                        <div>
                          <span className="font-semibold text-gray-800">
                            {new Date(log.logged_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })}
                          </span>
                          <span className="text-[10px] text-gray-400 ml-1.5">
                            {formatWITATime(log.logged_at)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          {log.systolic_bp && (
                            <span className={`px-2 py-0.5 rounded-md font-mono font-bold text-[11px] ${
                              log.systolic_bp >= 180 || (log.diastolic_bp && log.diastolic_bp >= 120)
                                ? 'bg-red-100 text-red-800 border border-red-200'
                                : log.systolic_bp >= 150
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-50 text-emerald-800'
                            }`}>
                              {log.systolic_bp}/{log.diastolic_bp || '-'} mmHg
                            </span>
                          )}
                          {log.blood_sugar_mgdl && (
                            <span className={`px-2 py-0.5 rounded-md font-mono font-bold text-[11px] ${
                              log.blood_sugar_mgdl < 70 || log.blood_sugar_mgdl >= 300
                                ? 'bg-red-100 text-red-800 border border-red-200'
                                : log.blood_sugar_mgdl >= 200
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-blue-50 text-blue-800'
                            }`}>
                              {log.blood_sugar_mgdl} mg/dL ({log.blood_sugar_context ? log.blood_sugar_context.toLowerCase() : 'cek'})
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* Check-In 30 Detik Form */}
            <div className="bg-white rounded-3xl p-5 shadow-sm border border-gray-100">
              <h3 className="font-bold text-klinik-primary font-serif mb-1 text-base">
                Form Check-In Pemulihan 30 Detik
              </h3>
              <p className="text-xs text-gray-500 mb-4">
                Catat respon tubuh Anda secara rutin untuk membantu praktisi memantau adaptasi terapi.
              </p>

              {checkInSuccessMsg && (
                <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm p-3 rounded-2xl mb-4 font-medium flex items-center gap-2">
                  <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0" />
                  <span>{checkInSuccessMsg}</span>
                </div>
              )}

              <form onSubmit={handleCheckInSubmit} className="space-y-4">
                {/* 1. Pain Score Slider */}
                <div>
                  <div className="flex justify-between items-center mb-1">
                    <label className="text-xs font-semibold text-gray-700">
                      Tingkat Nyeri Hari Ini (1–10)
                    </label>
                    <span className="text-sm font-bold text-klinik-primary font-mono bg-klinik-primary/10 px-2 py-0.5 rounded-lg">
                      {painScore} / 10
                    </span>
                  </div>
                  <input
                    type="range"
                    min="1"
                    max="10"
                    value={painScore}
                    onChange={(e) => setPainScore(Number(e.target.value))}
                    className="w-full accent-klinik-primary h-2 bg-gray-200 rounded-lg cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-gray-400 mt-0.5">
                    <span>1 (Sangat Nyaman)</span>
                    <span>5 (Sedang)</span>
                    <span>10 (Sangat Nyeri)</span>
                  </div>
                </div>

                {/* 2. Sleep Quality Slider */}
                <div>
                  <div className="flex justify-between items-center mb-1">
                    <label className="text-xs font-semibold text-gray-700">
                      Kenyamanan Tidur Semalam (1–10)
                    </label>
                    <span className="text-sm font-bold text-blue-600 font-mono bg-blue-50 px-2 py-0.5 rounded-lg">
                      {sleepScore} / 10
                    </span>
                  </div>
                  <input
                    type="range"
                    min="1"
                    max="10"
                    value={sleepScore}
                    onChange={(e) => setSleepScore(Number(e.target.value))}
                    className="w-full accent-blue-600 h-2 bg-gray-200 rounded-lg cursor-pointer"
                  />
                </div>

                {/* 3. Stress Score Slider */}
                <div>
                  <div className="flex justify-between items-center mb-1">
                    <label className="text-xs font-semibold text-gray-700">
                      Beban Stres & Pikiran (1–10)
                    </label>
                    <span className="text-sm font-bold text-purple-600 font-mono bg-purple-50 px-2 py-0.5 rounded-lg">
                      {stressScore} / 10
                    </span>
                  </div>
                  <input
                    type="range"
                    min="1"
                    max="10"
                    value={stressScore}
                    onChange={(e) => setStressScore(Number(e.target.value))}
                    className="w-full accent-purple-600 h-2 bg-gray-200 rounded-lg cursor-pointer"
                  />
                </div>

                {/* 4. Catat Tensi & Gula Darah (Opsional) */}
                <div className="border border-gray-100 rounded-2xl p-3.5 bg-gray-50/70 space-y-3">
                  <div
                    className="flex items-center justify-between cursor-pointer"
                    onClick={() => setShowVitalsForm(!showVitalsForm)}
                  >
                    <div className="flex items-center gap-2">
                      <Heart className="w-4 h-4 text-klinik-primary" />
                      <div>
                        <div className="text-xs font-bold text-gray-800">
                          Catat Tensi & Gula Darah (Opsional)
                        </div>
                        <div className="text-[10px] text-gray-400">
                          Bila Anda memiliki alat ukur mandiri di rumah
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="text-xs font-bold text-klinik-primary bg-white px-2.5 py-1 rounded-lg border border-gray-200 shadow-2xs hover:bg-gray-50"
                    >
                      {showVitalsForm ? 'Tutup' : '+ Buka Form'}
                    </button>
                  </div>

                  {showVitalsForm && (
                    <div className="space-y-3 pt-2 border-t border-gray-200/60">
                      {/* Tensi Input */}
                      <div>
                        <label className="text-xs font-semibold text-gray-700 block mb-1">
                          Tekanan Darah (Tensi)
                        </label>
                        <div className="flex items-center gap-2">
                          <div className="flex-1">
                            <input
                              type="number"
                              min="60"
                              max="260"
                              value={systolicBp}
                              onChange={(e) => setSystolicBp(e.target.value)}
                              placeholder="120"
                              className="w-full text-center font-mono font-bold text-base py-2 border border-gray-200 rounded-xl bg-white focus:border-klinik-primary outline-hidden"
                            />
                            <span className="text-[9px] text-gray-400 block text-center mt-0.5">Sistolik (Atas)</span>
                          </div>
                          <span className="text-gray-400 font-bold text-lg">/</span>
                          <div className="flex-1">
                            <input
                              type="number"
                              min="40"
                              max="160"
                              value={diastolicBp}
                              onChange={(e) => setDiastolicBp(e.target.value)}
                              placeholder="80"
                              className="w-full text-center font-mono font-bold text-base py-2 border border-gray-200 rounded-xl bg-white focus:border-klinik-primary outline-hidden"
                            />
                            <span className="text-[9px] text-gray-400 block text-center mt-0.5">Diastolik (Bawah)</span>
                          </div>
                          <span className="text-xs text-gray-500 font-medium">mmHg</span>
                        </div>
                      </div>

                      {/* Gula Darah Input */}
                      <div>
                        <label className="text-xs font-semibold text-gray-700 block mb-1">
                          Kadar Gula Darah
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min="30"
                            max="600"
                            value={bloodSugar}
                            onChange={(e) => setBloodSugar(e.target.value)}
                            placeholder="110"
                            className="w-24 text-center font-mono font-bold text-base py-2 border border-gray-200 rounded-xl bg-white focus:border-klinik-primary outline-hidden"
                          />
                          <span className="text-xs text-gray-500 font-medium">mg/dL</span>
                          <div className="flex gap-1 ml-auto text-[10px]">
                            {(['SEWAKTU', 'PUASA', '2_JAM_PP'] as const).map((ctx) => (
                              <button
                                key={ctx}
                                type="button"
                                onClick={() => setBloodSugarContext(ctx)}
                                className={`px-2 py-1 rounded-lg font-bold border transition ${
                                  bloodSugarContext === ctx
                                    ? 'border-klinik-primary bg-klinik-primary text-white shadow-2xs'
                                    : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-100'
                                }`}
                              >
                                {ctx === 'PUASA' ? 'Puasa' : ctx === '2_JAM_PP' ? '2 Jam PP' : 'Sewaktu'}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* 4. Notes */}
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Catatan Tubuh / Perubahan Rasa (Opsional)
                  </label>
                  <textarea
                    rows={2}
                    value={patientNote}
                    onChange={(e) => setPatientNote(e.target.value)}
                    placeholder="Contoh: Pinggang lebih enteng, tapi masih agak ngilu saat bangun pagi..."
                    className="w-full text-xs p-3 border border-gray-200 rounded-xl focus:border-klinik-primary outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSubmittingCheckIn}
                  className="w-full py-3 bg-klinik-primary hover:bg-klinik-primary/95 text-white text-xs font-bold rounded-2xl shadow-md transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isSubmittingCheckIn ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Menyimpan Progres...</span>
                    </>
                  ) : (
                    <span>Simpan Check-In Hari Ini</span>
                  )}
                </button>
              </form>
            </div>
          </div>
        )}

        {/* =================================================================== */}
        {/* TAB 3: PROTOKOL RUMAH & KEAMANAN                                   */}
        {/* =================================================================== */}
        {activeTab === 'PROTOCOL' && (
          <div className="space-y-5">
            {/* Mandatory Rx Medication Safety Guardrail */}
            <div className="bg-red-50 border-2 border-red-200 rounded-3xl p-5 text-sm text-red-900 leading-relaxed shadow-sm">
              <div className="flex items-center gap-2 font-bold mb-1.5 text-red-800 text-sm">
                <ShieldCheck className="w-5 h-5 text-red-600 shrink-0" />
                <span>PANDUAN KESELAMATAN OBAT RESEP MEDIS</span>
              </div>
              Pasien <strong>DILARANG KERAS</strong> menghentikan, mengurangi, atau mengubah dosis obat resep medis secara mendadak. Terapi di Ruang Pulih Makassar bersifat komplementer pendamping (integratif), bukan pengganti obat medis esensial.
            </div>

            {/* 1. APA YANG TERJADI (AKAR MASALAH BAHASA AWAM) */}
            <div className="bg-white rounded-3xl p-5 shadow-sm border border-gray-100">
              <div className="flex items-center gap-2 mb-2 font-bold text-base text-klinik-primary font-serif">
                <Brain className="w-5 h-5 text-klinik-gold" />
                <span>1. Apa yang Terjadi pada Tubuh Anda</span>
              </div>
              <p className="text-sm text-gray-700 leading-relaxed">
                {protocol?.patient_guide?.apa_yang_terjadi || protocol?.summary || 'Tubuh Anda sedang dalam proses pemulihan bertahap. Melalui panduan ini, kita mengurai ketegangan saraf dan memulihkan kenyamanan tubuh secara terarah.'}
              </p>
            </div>

            {/* 2. JADWAL PRAKTIS RUTINITAS HARIAN */}
            {protocol?.patient_guide?.rutinitas_harian && protocol.patient_guide.rutinitas_harian.length > 0 && (
              <div className="bg-white rounded-3xl p-5 shadow-sm border border-gray-100">
                <div className="flex items-center gap-2 mb-3 font-bold text-base text-klinik-primary font-serif">
                  <Clock className="w-5 h-5 text-klinik-gold" />
                  <span>2. Jadwal Praktis Rutinitas Harian</span>
                </div>
                <div className="space-y-3">
                  {protocol.patient_guide.rutinitas_harian.map((rut: RutinitasWaktu, rIdx: number) => (
                    <div key={rIdx} className="rounded-2xl border border-gray-100 bg-gray-50/70 p-4">
                      <span className="font-bold text-sm text-klinik-primary block mb-2">
                        ⏰ {rut.waktu}
                      </span>
                      <div className="space-y-2">
                        {rut.aksi.map((ak, aIdx) => {
                          const habitKey = `rut-${rIdx}-${aIdx}`;
                          const isDone = !!completedItems[habitKey];
                          return (
                            <label
                              key={aIdx}
                              className={`flex items-start gap-2.5 p-2 rounded-xl text-xs cursor-pointer transition-colors ${
                                isDone ? 'bg-emerald-50/80 text-emerald-900 font-medium' : 'bg-white text-gray-700'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={isDone}
                                onChange={() => handleToggleHabit(habitKey)}
                                className="mt-0.5 rounded text-klinik-primary accent-klinik-primary w-4 h-4 cursor-pointer"
                              />
                              <span className={isDone ? 'line-through opacity-70' : ''}>
                                {ak}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 3. PANDUAN MAKAN & MINUM (DIANJURKAN VS PANTANGAN) */}
            {protocol?.patient_guide?.panduan_makan_minum && (
              <div className="bg-white rounded-3xl p-5 shadow-sm border border-gray-100">
                <div className="flex items-center gap-2 mb-3 font-bold text-base text-klinik-primary font-serif">
                  <Activity className="w-5 h-5 text-klinik-gold" />
                  <span>3. Panduan Makanan & Minuman</span>
                </div>
                <div className="space-y-3">
                  {/* Hijau: Dianjurkan */}
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
                    <span className="font-bold text-sm text-emerald-950 block mb-2 flex items-center gap-1.5">
                      <CheckCircle className="w-4 h-4 text-emerald-700" />
                      <span>Sangat Dianjurkan (Membantu Pemulihan):</span>
                    </span>
                    <ul className="space-y-2 text-xs text-emerald-950">
                      {protocol.patient_guide.panduan_makan_minum.dianjurkan.map((d: string, dIdx: number) => (
                        <li key={dIdx} className="flex items-start gap-2">
                          <span className="font-bold text-emerald-700">•</span>
                          <span>{d}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Merah: Pantangan Sementara */}
                  <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4">
                    <span className="font-bold text-sm text-rose-950 block mb-2 flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-rose-700" />
                      <span>Pantangan Sementara (Pemicu Kambuh):</span>
                    </span>
                    <ul className="space-y-2 text-xs text-rose-950">
                      {protocol.patient_guide.panduan_makan_minum.pantangan_sementara.map((p: string, pIdx: number) => (
                        <li key={pIdx} className="flex items-start gap-2">
                          <span className="font-bold text-rose-700">•</span>
                          <span>{p}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            )}

            {/* 4. LANGKAH PRAKTIS MANDIRI DI RUMAH (LANGKAH 1-2-3) */}
            {protocol?.patient_guide?.langkah_praktis_rumah && protocol.patient_guide.langkah_praktis_rumah.length > 0 && (
              <div className="bg-white rounded-3xl p-5 shadow-sm border border-gray-100">
                <div className="flex items-center gap-2 mb-3 font-bold text-base text-klinik-primary font-serif">
                  <Heart className="w-5 h-5 text-klinik-gold" />
                  <span>4. Latihan / Perawatan Mandiri di Rumah</span>
                </div>
                <div className="space-y-4">
                  {protocol.patient_guide.langkah_praktis_rumah.map((lp: LangkahPraktisRumah, lpIdx: number) => (
                    <div key={lpIdx} className="rounded-2xl border border-gray-200 bg-gray-50/50 p-4 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-sm text-klinik-primary font-serif">
                          {lp.nama_latihan}
                        </span>
                        <span className="text-[10px] bg-klinik-gold/20 text-amber-900 font-bold px-2 py-0.5 rounded-full">
                          {lp.frekuensi}
                        </span>
                      </div>
                      <p className="text-xs text-gray-600 italic">{lp.tujuan_singkat}</p>
                      <div className="space-y-2 pt-2 border-t border-gray-200/60">
                        {lp.langkah_step_by_step.map((step: string, sIdx: number) => (
                          <div key={sIdx} className="flex items-start gap-2 text-xs">
                            <span className="w-5 h-5 rounded-full bg-klinik-primary text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                              {sIdx + 1}
                            </span>
                            <span className="text-gray-800 leading-relaxed">{step}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 5. PANDUAN PERTOLONGAN CEPAT SAAT KAMBUH */}
            {protocol?.patient_guide?.panduan_saat_kambuh && protocol.patient_guide.panduan_saat_kambuh.length > 0 && (
              <div className="bg-amber-50/80 rounded-3xl p-5 border-2 border-amber-300 shadow-sm">
                <div className="flex items-center gap-2 mb-3 font-bold text-base text-amber-950 font-serif">
                  <AlertTriangle className="w-5 h-5 text-amber-700" />
                  <span>5. Pertolongan Cepat Saat Keluhan Kambuh</span>
                </div>
                <ol className="list-decimal pl-5 space-y-2 text-xs text-amber-950 leading-relaxed font-medium">
                  {protocol.patient_guide.panduan_saat_kambuh.map((pk: string, pkIdx: number) => (
                    <li key={pkIdx}>{pk}</li>
                  ))}
                </ol>
              </div>
            )}

            {/* 6. PETA 3 TAHAP (6 MINGGU) — BEBAS TIER A/B */}
            {protocol?.patient_guide?.peta_3_tahap && protocol.patient_guide.peta_3_tahap.length > 0 && (
              <div className="bg-white rounded-3xl p-5 shadow-sm border border-gray-100">
                <div className="flex items-center gap-2 mb-3 font-bold text-base text-klinik-primary font-serif">
                  <Sparkles className="w-5 h-5 text-klinik-gold" />
                  <span>6. Peta 3 Tahap Pemulihan (Target 6 Minggu)</span>
                </div>
                <div className="space-y-3">
                  {protocol.patient_guide.peta_3_tahap.map((tahap: Peta3TahapItem, tIdx: number) => (
                    <div key={tIdx} className="rounded-2xl border border-gray-200 bg-white p-4 text-xs space-y-2">
                      <span className="font-bold text-sm text-klinik-primary block font-serif">
                        {tahap.judul}
                      </span>
                      <div className="text-gray-700">
                        <strong className="text-gray-900">Di Klinik: </strong>
                        <span>{tahap.yang_dilakukan_di_klinik}</span>
                      </div>
                      <div className="text-gray-700">
                        <strong className="text-gray-900">Di Rumah: </strong>
                        <span>{tahap.fokus_di_rumah}</span>
                      </div>
                      <div className="bg-emerald-50 text-emerald-900 p-2.5 rounded-xl font-medium text-[11px] border border-emerald-100">
                        🎯 <strong>Target Kemajuan:</strong> {tahap.tanda_kemajuan_yang_diharapkan}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* BACKWARD COMPATIBILITY: Classic Protocol Phases Checklist (if patient_guide not yet present) */}
            {(!protocol?.patient_guide || !protocol.patient_guide.rutinitas_harian) && (
              <div className="bg-white rounded-3xl p-5 shadow-sm border border-gray-100">
                <h3 className="font-bold text-klinik-primary font-serif mb-2 text-sm">
                  Checklist Panduan Mandiri di Rumah
                </h3>
                <p className="text-xs text-gray-500 mb-4">
                  Centang setiap panduan yang telah Anda laksanakan hari ini:
                </p>

                {protocolPhases.length === 0 ? (
                  <p className="text-xs text-gray-500 italic">
                    Panduan rumah akan tampil setelah praktisi menyetujui protokol Anda.
                  </p>
                ) : (
                  <div className="space-y-4">
                    {protocolPhases.map((phase) => (
                      <div key={phase.phase} className="border border-gray-100 rounded-2xl p-4">
                        <div className="flex items-center justify-between mb-2">
                          <span className="font-bold text-xs text-klinik-primary font-serif">
                            Fase {phase.phase}: {phase.title}
                          </span>
                        </div>

                        <div className="space-y-2 mt-3">
                          {phase.home_care.map((item, idx) => {
                            const key = `${phase.phase}-${idx}`;
                            const isDone = !!completedItems[key];
                            return (
                              <label
                                key={idx}
                                className={`flex items-start gap-2.5 p-2.5 rounded-xl text-xs cursor-pointer transition-colors ${
                                  isDone ? 'bg-emerald-50/70 text-emerald-900' : 'bg-gray-50 text-gray-700'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={isDone}
                                  onChange={() => handleToggleHabit(key)}
                                  className="mt-0.5 rounded text-klinik-primary accent-klinik-primary w-4 h-4 cursor-pointer"
                                />
                                <span className={isDone ? 'line-through opacity-70' : ''}>
                                  {item}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Safety Traffic Lights */}
            {safetyAudit.length > 0 && (
              <div className="bg-white rounded-3xl p-5 shadow-sm border border-gray-100">
                <h3 className="font-bold text-klinik-primary font-serif mb-3 text-sm">
                  Audit Keamanan Tindakan Mandiri
                </h3>
                <div className="space-y-2.5">
                  {safetyAudit.map((item, idx) => (
                    <div
                      key={idx}
                      className={`p-3 rounded-2xl text-xs border ${
                        item.traffic_light === 'RED'
                          ? 'bg-red-50 border-red-200 text-red-900'
                          : item.traffic_light === 'YELLOW'
                          ? 'bg-amber-50 border-amber-200 text-amber-900'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      }`}
                    >
                      <div className="flex items-center justify-between font-bold mb-0.5">
                        <span>{item.item}</span>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-full ${
                            item.traffic_light === 'RED'
                              ? 'bg-red-600 text-white'
                              : item.traffic_light === 'YELLOW'
                              ? 'bg-amber-500 text-white'
                              : 'bg-emerald-600 text-white'
                          }`}
                        >
                          {item.traffic_light}
                        </span>
                      </div>
                      <p className="opacity-90">{item.reason}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Check-In Action Link */}
            <div className="bg-white rounded-2xl p-4 border border-gray-100 flex items-center justify-between text-xs">
              <span className="text-gray-500">
                Kepatuhan panduan: <strong className="text-klinik-primary font-bold">{adherencePct}%</strong>
              </span>
              <button
                type="button"
                onClick={() => setActiveTab('PROGRESS')}
                className="inline-flex items-center gap-1 text-klinik-primary font-bold hover:underline"
              >
                <span>Buka Form Check-In</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* =================================================================== */}
        {/* TAB 4: SESI & JADWAL BOOKING ULANG                                  */}
        {/* =================================================================== */}
        {activeTab === 'APPOINTMENT' && (
          <div className="space-y-4">
            {/* Active Appointment Card (for Reschedule) */}
            {activeAppointment ? (
              <div className="bg-white rounded-3xl p-5 shadow-sm border border-gray-100">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs bg-klinik-primary/10 text-klinik-primary font-bold px-2.5 py-0.5 rounded-full">
                    Tiket Sesi Aktif
                  </span>
                  <span className="text-xs font-semibold text-gray-500 uppercase">
                    {activeAppointment.status}
                  </span>
                </div>

                <div className="space-y-2.5 text-xs text-gray-700 mb-4">
                  <div className="flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-klinik-gold" />
                    <span>{formatWITADateTime(activeAppointment.slot_start)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-klinik-gold shrink-0" />
                      <span>Jl. Batua Raya 10B No. 9, Makassar</span>
                    </div>
                    <a
                      href={process.env.NEXT_PUBLIC_GOOGLE_MAPS_LOCATION_URL || 'https://maps.google.com/?q=Ruang+Pulih+Makassar'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] font-bold text-klinik-primary hover:text-klinik-gold underline shrink-0 flex items-center gap-1"
                    >
                      <span>Buka Maps</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>

                <Link
                  href={`/reschedule/${activeAppointment.id}?token=${encodeURIComponent(magicToken)}`}
                  className="w-full py-3 bg-amber-50 hover:bg-amber-100 text-amber-900 font-bold rounded-2xl text-xs transition-colors flex items-center justify-center gap-2"
                >
                  <RotateCcw className="w-4 h-4 text-amber-700" />
                  <span>Pindah Jadwal (Reschedule 1-Klik)</span>
                </Link>
              </div>
            ) : appointment ? (
              <div className="bg-white rounded-3xl p-5 shadow-sm border border-gray-100 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs bg-emerald-50 text-emerald-800 font-bold px-2.5 py-0.5 rounded-full">
                    Riwayat Sesi Terakhir
                  </span>
                  <span className="text-xs font-semibold text-gray-500 uppercase">
                    {appointment.status}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs text-gray-700">
                  <Calendar className="w-4 h-4 text-klinik-gold" />
                  <span>{formatWITADateTime(appointment.slot_start)}</span>
                </div>
              </div>
            ) : (
              <div className="bg-white rounded-3xl p-6 shadow-sm border border-gray-100 text-center">
                <p className="text-xs text-gray-500 mb-3">
                  Belum ada jadwal sesi aktif.
                </p>
                <Link
                  href="/"
                  className="inline-block py-2.5 px-5 bg-klinik-primary text-white font-bold text-xs rounded-xl shadow-md"
                >
                  Jadwalkan Sesi Terapi Baru
                </Link>
              </div>
            )}

            {/* In-Portal Post-Session Star Review Card */}
            {reviewStatus?.eligible_appointment_id && !reviewStatus.has_review && !reviewResult && (
              <div className="bg-white rounded-3xl p-5 shadow-sm border border-amber-200 space-y-3">
                <div className="flex items-center gap-2">
                  <Star className="w-5 h-5 text-amber-500 fill-amber-400" />
                  <h3 className="font-bold text-sm text-klinik-primary font-serif">
                    Bagaimana Kenyamanan Sesi Terakhir Anda?
                  </h3>
                </div>
                <p className="text-xs text-gray-600">
                  Masukan Anda sangat berarti untuk meningkatkan pelayanan Ruang Pulih Makassar.
                </p>
                <div className="flex items-center gap-2">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setReviewRating(star)}
                      className="p-1.5 rounded-xl border border-gray-200 hover:bg-amber-50 transition"
                    >
                      <Star
                        className={`w-6 h-6 ${
                          star <= reviewRating
                            ? 'text-amber-500 fill-amber-400'
                            : 'text-gray-300'
                        }`}
                      />
                    </button>
                  ))}
                  <span className="ml-auto text-xs font-bold text-amber-700">
                    {reviewRating} / 5 Bintang
                  </span>
                </div>
                <textarea
                  rows={2}
                  value={reviewText}
                  onChange={(e) => setReviewText(e.target.value)}
                  placeholder="Ceritakan pengalaman atau rasa nyaman tubuh Anda setelah sesi..."
                  className="w-full text-xs p-3 border border-gray-200 rounded-xl focus:border-klinik-primary outline-none"
                />
                <button
                  type="button"
                  disabled={isSubmittingReview}
                  onClick={async () => {
                    if (!reviewStatus?.eligible_appointment_id) return;
                    setIsSubmittingReview(true);
                    try {
                      const res = await fetch('/api/review/submit', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          appointment_id: reviewStatus.eligible_appointment_id,
                          rating: reviewRating,
                          feedback_text: reviewText.trim(),
                        }),
                      });
                      const data = await res.json();
                      if (res.ok && data.success) {
                        setReviewResult({
                          routed_to_gmaps: Boolean(data.routed_to_gmaps),
                          gmaps_url: data.gmaps_url || null,
                        });
                      }
                    } finally {
                      setIsSubmittingReview(false);
                    }
                  }}
                  className="w-full py-2.5 bg-klinik-primary text-white font-bold text-xs rounded-xl hover:bg-klinik-primary/90 transition disabled:opacity-50"
                >
                  {isSubmittingReview ? 'Mengirim Penilaian...' : 'Kirim Penilaian Sesi'}
                </button>
              </div>
            )}

            {reviewResult && (
              <div className="bg-emerald-50 border border-emerald-200 rounded-3xl p-5 space-y-2.5 text-xs text-emerald-950">
                <p className="font-bold">Terima kasih atas penilaian dan kepercayaan Anda!</p>
                {reviewResult.routed_to_gmaps && reviewResult.gmaps_url ? (
                  <div className="space-y-2">
                    <p>
                      Jika berkenan, Anda juga dapat membagikan ulasan singkat Anda di Google Maps agar membantu lebih banyak warga Makassar menemukan Ruang Pulih:
                    </p>
                    <a
                      href={reviewResult.gmaps_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-white font-bold hover:bg-emerald-700"
                    >
                      <span>Tulis Ulasan di Google Maps</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                ) : (
                  <p>
                    Masukan Anda telah diterima langsung oleh praktisi kami sebagai bahan evaluasi pelayanan.
                  </p>
                )}
              </div>
            )}

            {/* Quick Rebook Card */}
            <div className="bg-gradient-to-br from-klinik-primary to-emerald-950 text-white rounded-3xl p-5 shadow-md">
              <h3 className="font-bold text-base font-serif mb-1 text-klinik-gold">
                Lanjutkan Tahap Pemulihan
              </h3>
              <p className="text-xs text-gray-200 leading-relaxed mb-4">
                Pemulihan akar masalah membutuhkan stimulasi bertahap untuk mencegah kompensasi otot berulang.
              </p>

              <Link
                href="/"
                className="w-full py-3 bg-klinik-gold hover:bg-klinik-gold/90 text-klinik-primary font-bold rounded-2xl text-xs transition-all flex items-center justify-center gap-2"
              >
                <span>Jadwalkan Sesi Terapi Berikutnya</span>
                <ChevronRight className="w-4 h-4" />
              </Link>
            </div>

            {/* WhatsApp Contact Hotline */}
            <div className="bg-white rounded-3xl p-4 shadow-sm border border-gray-100 flex items-center justify-between">
              <div>
                <p className="text-xs font-bold text-gray-800">Butuh Bantuan Cepat?</p>
                <p className="text-[11px] text-gray-500">Admin WhatsApp Klinik Ruang Pulih</p>
              </div>
              <a
                href={buildClinicWaUrl('Halo Admin Ruang Pulih, saya ingin bertanya seputar sesi terapi')}
                target="_blank"
                rel="noopener noreferrer"
                className="py-2 px-3 bg-emerald-600 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 shadow-sm"
              >
                <PhoneCall className="w-3.5 h-3.5" />
                <span>{CLINIC_WA_DISPLAY_COMPACT}</span>
              </a>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
