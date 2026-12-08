'use client';

import { useState, useEffect, useCallback, use } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ShieldAlert,
  Copy,
  Loader2,
  Activity,
  Send,
  TrendingDown,
  FileText,
  Sparkles,
  CalendarPlus,
  Calendar,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { formatWITADateTime, formatWITATime } from '@/lib/utils/timezone';
import { parseAppointmentServiceMeta, type ServicePackageKey, type SessionFormat } from '@/lib/utils/service-meta';
import { resolveClinicDomain } from '@/lib/clinic/dual-clinic';
import {
  extractCleanComplaint,
  isAppointmentCancelled,
} from '@/lib/appointments/repeat-booking';
import {
  type ClinicAssessmentData,
  parseBloodPressureString,
} from '@/lib/ai/clinical-knowledge';
import type { ClinicalConsensusOutput } from '@/lib/agents/types';
import type { CouncilV2Payload } from '@/lib/ai/council-engine';
import FastClinicAssessmentForm from '@/components/admin/FastClinicAssessmentForm';
import CouncilResultViewer from '@/components/admin/CouncilResultViewer';
import QuickFollowUpBookingModal, {
  type PreselectedRepeatPatient,
} from '@/components/admin/QuickFollowUpBookingModal';

interface ProgressLogRecord {
  id: string;
  pain_score: number;
  sleep_score: number;
  stress_score: number;
  adherence_pct: number;
  patient_note: string | null;
  ai_adaptation_alert: string | null;
  alert_acknowledged: boolean;
  systolic_bp: number | null;
  diastolic_bp: number | null;
  blood_sugar_mgdl: number | null;
  blood_sugar_context: string | null;
  completed_habits_json: string[] | null;
  logged_at: string;
}

export default function PatientExaminationRoomPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const router = useRouter();
  const resolvedParams = use(params);
  const patientId = resolvedParams.id;

  // Patient, Intake, Appointment & Progress Data
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [patient, setPatient] = useState<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [intake, setIntake] = useState<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [appointment, setAppointment] = useState<any>(null);
  const [activeVisitCount, setActiveVisitCount] = useState<number>(1);
  const [lastServiceKey, setLastServiceKey] = useState<ServicePackageKey>('SINGLE_150K');
  const [lastSessionFormat, setLastSessionFormat] = useState<SessionFormat>('OFFLINE');
  const [isFollowUpModalOpen, setIsFollowUpModalOpen] = useState(false);
  const [confidenceScore, setConfidenceScore] = useState<number>(60);
  const [progressLogs, setProgressLogs] = useState<ProgressLogRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Fast 2-Min Clinic Assessment Initial State
  const [initialAssessment, setInitialAssessment] = useState<ClinicAssessmentData>({});
  const [bookingPrefillNote, setBookingPrefillNote] = useState<string>('');
  const [isSavingAssessment, setIsSavingAssessment] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [formErrorNotice, setFormErrorNotice] = useState<string | null>(null);
  const [progressStage, setProgressStage] = useState<string | null>(null);

  // AI Synthesis State
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [protocolOutput, setProtocolOutput] = useState<ClinicalConsensusOutput | null>(null);
  const [protocolId, setProtocolId] = useState<string | null>(null);
  const [protocolStatus, setProtocolStatus] = useState<string>('DRAFT_REVIEW');

  // Editable summaries (synced for Publish to Patient Portal)
  const [editablePractitionerSummary, setEditablePractitionerSummary] = useState('');
  const [editablePatientSummary, setEditablePatientSummary] = useState('');
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishSuccessNotice, setPublishSuccessNotice] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const fetchPatientData = useCallback(async () => {
    setIsLoading(true);
    const supabase = createClient();

    try {
      // 1. Fetch Patient
      const { data: rawPt } = await supabase
        .from('patients')
        .select('*')
        .eq('id', patientId)
        .single();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const pt: any = rawPt;
      setPatient(pt);

      // 2. Fetch Latest Intake (optional — never blocks!)
      const { data: rawItk } = await supabase
        .from('patient_intakes')
        .select('*')
        .eq('patient_id', patientId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const itk: any = rawItk;
      setIntake(itk);

      // 3. Fetch All Appointments for Patient (to compute accurate visit_count & latest prefill)
      const { data: rawAppts } = await supabase
        .from('appointments')
        .select('*, leads_triage(*)')
        .eq('patient_id', patientId)
        .order('slot_start', { ascending: false });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const allAppts = (rawAppts || []) as any[];
      const nonCancelledAppts = allAppts.filter((a) => !isAppointmentCancelled(a));
      setActiveVisitCount(nonCancelledAppts.length);
      const appt = nonCancelledAppts[0] || allAppts[0] || null;
      setAppointment(appt);

      // Build smart prefilled ClinicAssessmentData from existing DB records
      const serviceMeta = appt
        ? parseAppointmentServiceMeta({
            package_type: appt.package_type,
            notes: appt.notes,
            slot_start: appt.slot_start,
          })
        : null;

      if (serviceMeta) {
        setLastServiceKey(serviceMeta.serviceKey);
        setLastSessionFormat(serviceMeta.format);
      }

      const cleanBookingNote = extractCleanComplaint({
        appointmentNotes: appt?.notes,
        leadComplaint: appt?.leads_triage?.complaint_category,
      });
      setBookingPrefillNote(cleanBookingNote);

      const vitals = (itk?.practitioner_vitals_json || {}) as Record<string, unknown>;
      const atm = (itk?.atm_timeline_json || {}) as Record<string, unknown>;
      const storedAssessment =
        (vitals.clinic_assessment as ClinicAssessmentData | undefined) ||
        (atm.clinic_assessment as ClinicAssessmentData | undefined) ||
        {};
      const legacyCi = (atm.clinical_intake || {}) as Record<string, unknown>;
      const parsedBp = parseBloodPressureString(
        typeof vitals.blood_pressure === 'string' ? vitals.blood_pressure : undefined
      );

      const legacyMedsNames = Array.isArray(itk?.medications_json)
        ? itk.medications_json
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            .map((m: any) => (typeof m === 'object' && m?.name ? String(m.name) : String(m || '')))
            .filter(Boolean)
            .join(', ')
        : '';

      const mergedInitial: ClinicAssessmentData = {
        age: storedAssessment.age ?? pt?.age ?? null,
        gender: storedAssessment.gender || '',
        occupation_activity:
          storedAssessment.occupation_activity && storedAssessment.occupation_activity.length > 0
            ? storedAssessment.occupation_activity
            : [],
        occupation_note: storedAssessment.occupation_note || '',
        service_type:
          storedAssessment.service_type ||
          (serviceMeta?.category === 'HIPNOTERAPI' ? 'Hipnoterapi Klinis' : 'Totok Saraf'),
        systolic_bp:
          storedAssessment.systolic_bp ??
          (typeof vitals.systolic_bp === 'number' ? vitals.systolic_bp : parsedBp.systolic),
        diastolic_bp:
          storedAssessment.diastolic_bp ??
          (typeof vitals.diastolic_bp === 'number' ? vitals.diastolic_bp : parsedBp.diastolic),
        blood_sugar_mgdl:
          storedAssessment.blood_sugar_mgdl ??
          (typeof vitals.blood_sugar_mgdl === 'number' ? vitals.blood_sugar_mgdl : null),
        blood_sugar_context: storedAssessment.blood_sugar_context || 'Sewaktu',
        heart_rate:
          storedAssessment.heart_rate ??
          (typeof vitals.heart_rate === 'number' ? vitals.heart_rate : null),
        vas_pain_score:
          storedAssessment.vas_pain_score ??
          (typeof vitals.vas_pain_score === 'number' ? vitals.vas_pain_score : 5),
        duration_category: storedAssessment.duration_category || '',
        complaint_areas: storedAssessment.complaint_areas || [],
        chief_complaint_note:
          storedAssessment.chief_complaint_note ||
          (typeof legacyCi.catatan_tambahan === 'string' ? legacyCi.catatan_tambahan : '') ||
          cleanBookingNote,
        palpation_chips: storedAssessment.palpation_chips || [],
        palpation_findings:
          storedAssessment.palpation_findings ||
          (typeof vitals.palpation_findings === 'string' ? vitals.palpation_findings : ''),
        medications_categories:
          storedAssessment.medications_categories &&
          storedAssessment.medications_categories.length > 0
            ? storedAssessment.medications_categories
            : Array.isArray(legacyCi.obat_rutin_kondisi_khusus)
            ? (legacyCi.obat_rutin_kondisi_khusus as string[])
            : [],
        specific_medications: storedAssessment.specific_medications || legacyMedsNames,
        avg_sleep_hours: storedAssessment.avg_sleep_hours ?? null,
        stress_level: storedAssessment.stress_level ?? 5,
        triggers_note:
          storedAssessment.triggers_note ||
          (Array.isArray(legacyCi.pemicu_keluhan) ? legacyCi.pemicu_keluhan.join(', ') : ''),
        practitioner_notes: storedAssessment.practitioner_notes || itk?.practitioner_notes || '',
        red_flag_symptoms: storedAssessment.red_flag_symptoms || [],
      };
      setInitialAssessment(mergedInitial);

      if (itk?.confidence_score) {
        setConfidenceScore(itk.confidence_score);
      } else {
        setConfidenceScore(60);
      }

      // 4. Fetch Latest Clinical Protocol (backward-compatible with legacy & V2 records)
      const { data: rawProt } = await supabase
        .from('clinical_protocols')
        .select('*')
        .eq('patient_id', patientId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const existingProt: any = rawProt;

      if (existingProt) {
        setProtocolId(existingProt.id);
        setProtocolStatus(existingProt.status);
        setEditablePractitionerSummary(existingProt.practitioner_summary || '');
        setEditablePatientSummary(existingProt.patient_friendly_summary || '');

        let parsedPhases = [];
        let parsedGuide = undefined;
        let parsedCouncilV2: CouncilV2Payload | undefined = undefined;
        let storedMeta: {
          generation_source?: 'GEMINI_LIVE' | 'LOCAL_FALLBACK';
          source?: 'gemini_live' | 'grounded_fallback';
          model_used?: string;
          fallback_reason?: string | null;
          elapsed_ms?: number;
        } | null = null;

        if (Array.isArray(existingProt.final_protocol_json)) {
          parsedPhases = existingProt.final_protocol_json;
        } else if (
          existingProt.final_protocol_json &&
          typeof existingProt.final_protocol_json === 'object'
        ) {
          parsedPhases = existingProt.final_protocol_json.phases || [];
          parsedGuide = existingProt.final_protocol_json.patient_guide;
          parsedCouncilV2 = existingProt.final_protocol_json.council_v2 || undefined;
          storedMeta = existingProt.final_protocol_json.meta || null;
        }

        const resolvedSource: 'GEMINI_LIVE' | 'LOCAL_FALLBACK' = storedMeta?.generation_source
          ? storedMeta.generation_source
          : 'LOCAL_FALLBACK';

        setProtocolOutput({
          status: existingProt.status,
          red_flag_detected: existingProt.red_flag_status,
          red_flag_action: existingProt.red_flag_message,
          confidence_score: itk?.confidence_score || 95,
          domain_scores: existingProt.domain_scores_json as unknown as ClinicalConsensusOutput['domain_scores'],
          root_cause_matrix: existingProt.agent_outputs_json as unknown as ClinicalConsensusOutput['root_cause_matrix'],
          safety_audit: existingProt.safety_audit_json as unknown as ClinicalConsensusOutput['safety_audit'],
          protocol_phases: parsedPhases,
          practitioner_summary: existingProt.practitioner_summary || '',
          patient_friendly_summary: existingProt.patient_friendly_summary || '',
          patient_guide: parsedGuide,
          council_v2: parsedCouncilV2,
          meta: {
            loops_executed: existingProt.loops_executed || 1,
            model_used: storedMeta?.model_used || 'clinical-grounded-fallback',
            total_cost_idr: 0,
            generation_source: resolvedSource,
            source:
              storedMeta?.source ||
              (resolvedSource === 'GEMINI_LIVE' ? 'gemini_live' : 'grounded_fallback'),
            fallback_reason: storedMeta?.fallback_reason || null,
            elapsed_ms: storedMeta?.elapsed_ms,
          },
        });
      }

      // 5. Fetch Home Progress Logs
      const { data: pLogs } = await supabase
        .from('progress_logs')
        .select('*')
        .eq('patient_id', patientId)
        .order('logged_at', { ascending: false });
      setProgressLogs((pLogs || []) as ProgressLogRecord[]);
    } catch (err) {
      console.warn('[Examination Room] Error fetching data:', err);
    } finally {
      setIsLoading(false);
    }
  }, [patientId]);

  useEffect(() => {
    fetchPatientData();
  }, [fetchPatientData]);

  // Helper: Persist Fast Clinic Assessment via /api/admin/patients/vitals
  const saveAssessmentToDb = async (data: ClinicAssessmentData): Promise<string | null> => {
    const bpString =
      data.systolic_bp && data.diastolic_bp ? `${data.systolic_bp}/${data.diastolic_bp}` : '';

    const res = await fetch('/api/admin/patients/vitals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        patient_id: patientId,
        blood_pressure: bpString,
        heart_rate: data.heart_rate ?? null,
        palpation_findings: data.palpation_findings || '',
        practitioner_notes: data.practitioner_notes || '',
        clinic_assessment: data,
      }),
    });

    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error || 'Gagal menyimpan data asesmen klinik.');
    }

    setConfidenceScore(95);
    setInitialAssessment(data);
    if (data.age) {
      setPatient((prev: Record<string, unknown> | null) =>
        prev ? { ...prev, age: data.age } : prev
      );
    }
    return json.intake_id || intake?.id || null;
  };

  const handleSaveOnly = async (data: ClinicAssessmentData) => {
    setIsSavingAssessment(true);
    setSavedNotice(null);
    setFormErrorNotice(null);
    setProgressStage(null);
    try {
      const savedId = await saveAssessmentToDb(data);
      if (savedId && !intake?.id) {
        setIntake({ id: savedId });
      }
      setSavedNotice('Data asesmen cepat tersimpan di database (Akurasi Diagnosa 95%).');
    } catch (err) {
      setFormErrorNotice((err as Error).message || 'Gagal menyimpan data asesmen klinik.');
    } finally {
      setIsSavingAssessment(false);
    }
  };

  const executeCouncilSynthesis = async (
    assessmentData?: ClinicAssessmentData,
    intakeIdOverride?: string | null
  ) => {
    setIsSynthesizing(true);
    setFormErrorNotice(null);
    setPublishSuccessNotice(null);

    const controller = new AbortController();
    const clientTimeoutId = setTimeout(() => controller.abort(), 52_000);

    try {
      setProgressStage(
        'Tahap 2/2: Mencocokkan 4 pilar referensi klinis & menyusun Protokol Praktisi + Peta Pemulihan Pasien (Dewan Pakar AI)...'
      );

      const res = await fetch('/api/agents/synthesize', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          patient_id: patientId,
          intake_id: intakeIdOverride || intake?.id || null,
          clinic_assessment: assessmentData || initialAssessment,
        }),
      });

      const text = await res.text();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let data: any;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error(
          res.status === 504 || res.status === 502
            ? `Waktu pemrosesan server habis (${res.status}). Silakan klik tombol "Coba Susun Ulang Protokol" di bawah.`
            : `Respon server tidak valid (${res.status}): ${text.slice(0, 100)}`
        );
      }

      if (!res.ok) throw new Error(data.error || 'Gagal menjalankan Dewan Pakar AI.');

      setProtocolId(data.protocol_id);
      setProtocolOutput(data.protocol);
      setProtocolStatus('DRAFT_REVIEW');
      setEditablePractitionerSummary(data.protocol.practitioner_summary || '');
      setEditablePatientSummary(data.protocol.patient_friendly_summary || '');
      setSavedNotice(
        data.source === 'grounded_fallback'
          ? 'Asesmen tersimpan & protokol klinis lokal berbasis 4 pilar berhasil disusun. Anda dapat langsung menggunakan hasil ini atau klik "Perkaya dengan Gemini".'
          : 'Asesmen tersimpan & analisa Dewan Pakar AI V2 berhasil disusun. Silakan tinjau Tab Protokol Praktisi atau Tab Peta Pemulihan Pasien di bawah.'
      );
    } catch (err) {
      const errObj = err as Error;
      const isAbort = errObj.name === 'AbortError';
      setFormErrorNotice(
        isAbort
          ? 'Koneksi ke server melebihi batas tunggu. Data asesmen Anda tetap aman — klik "Coba Susun Ulang Protokol" untuk mencoba lagi.'
          : errObj.message || 'Gagal menyusun protokol Dewan Pakar AI.'
      );
    } finally {
      clearTimeout(clientTimeoutId);
      setIsSynthesizing(false);
      setProgressStage(null);
    }
  };

  const handleSaveAndRunAI = async (data: ClinicAssessmentData) => {
    setIsSavingAssessment(true);
    setSavedNotice(null);
    setFormErrorNotice(null);
    setProgressStage('Tahap 1/2: Menyimpan data asesmen klinik cepat ke Supabase...');

    try {
      const savedIntakeId = await saveAssessmentToDb(data);
      if (savedIntakeId && !intake?.id) {
        setIntake({ id: savedIntakeId });
      }
      setIsSavingAssessment(false);
      await executeCouncilSynthesis(data, savedIntakeId);
    } catch (err) {
      setIsSavingAssessment(false);
      setProgressStage(null);
      setFormErrorNotice((err as Error).message || 'Gagal menyimpan asesmen dan menjalankan Dewan Pakar AI.');
    }
  };

  // Publish Protocol to Patient Portal
  const handlePublishProtocol = async () => {
    if (!protocolId) return;
    setIsPublishing(true);

    try {
      const res = await fetch('/api/admin/protocols/publish', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          protocol_id: protocolId,
          practitioner_summary: editablePractitionerSummary,
          patient_friendly_summary: editablePatientSummary,
          patient_guide: protocolOutput?.patient_guide,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menerbitkan protokol.');

      setProtocolStatus('PUBLISHED');
      setPublishSuccessNotice(
        'Protokol resmi diterbitkan! Pasien kini juga dapat melihat panduan pemulihan di Portal Pasien.'
      );
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setIsPublishing(false);
    }
  };

  const magicLinkUrl = patient?.magic_token
    ? `${typeof window !== 'undefined' ? window.location.origin : ''}/p/${patient.magic_token}`
    : '';

  const pinLast4 = patient?.whatsapp ? patient.whatsapp.slice(-4) : '••••';
  const portalShareText = `Halo Bapak/Ibu ${patient?.full_name || ''}, berikut tautan akses ke Aplikasi Pasien Ruang Pulih Anda:
🔗 ${magicLinkUrl}

*(Gunakan 4 digit terakhir nomor WhatsApp Anda: **${pinLast4}** sebagai PIN masuk)*`;

  const handleCopyMagicLink = () => {
    if (portalShareText) {
      navigator.clipboard.writeText(portalShareText);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    }
  };

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-klinik-bg">
        <Loader2 className="h-8 w-8 animate-spin text-klinik-gold" />
        <span className="ml-3 text-sm text-klinik-muted">Memuat ruang pemeriksaan pasien...</span>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-klinik-bg p-4 md:p-8 text-klinik-text">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Top Header (Hidden on Print) */}
        <div className="flex items-center justify-between border-b border-klinik-border pb-4 no-print">
          <button
            type="button"
            onClick={() => router.push('/admin')}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-klinik-primary hover:text-klinik-gold"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Kembali ke Antrean Jadwal</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const targetDomain = resolveClinicDomain({ serviceKey: lastServiceKey });
                router.push(`/admin/clinic/${targetDomain}/patients/${patientId}`);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-extrabold text-white shadow-xs transition ${
                resolveClinicDomain({ serviceKey: lastServiceKey }) === 'hipnoterapi'
                  ? 'bg-indigo-700 hover:bg-indigo-800'
                  : 'bg-emerald-700 hover:bg-emerald-800'
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              <span>Rekam Medis V3 (4-Langkah & Grafik)</span>
            </button>
            <span className="text-xs text-klinik-muted">Kelengkapan Data Klinis:</span>
            <span className="rounded-full bg-klinik-primary px-3 py-1 text-xs font-bold text-white">
              {confidenceScore}%
            </span>
          </div>
        </div>

        {/* Patient Header Card (Hidden on Print) */}
        <div className="rounded-2xl border border-klinik-border bg-white p-5 md:p-6 shadow-xs space-y-4 no-print">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <span className="text-[10px] font-bold text-klinik-gold uppercase tracking-wider">
                Ruang Pemeriksaan Klinis & Dewan Pakar AI V2
              </span>
              <h1 className="text-xl font-black text-klinik-primary">
                {patient?.full_name} ({patient?.age || '-'} Tahun)
              </h1>
              <p className="text-xs text-klinik-muted">
                WhatsApp: {patient?.whatsapp || '-'} • Alamat: {patient?.address || '-'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
              {patient?.whatsapp && (
                <button
                  type="button"
                  onClick={() => setIsFollowUpModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-extrabold text-white shadow-xs hover:bg-emerald-800 transition"
                >
                  <CalendarPlus className="h-3.5 w-3.5 text-klinik-gold" />
                  <span>+ Jadwal Sesi Berikutnya</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleCopyMagicLink}
                className="inline-flex items-center gap-2 rounded-xl border border-klinik-border bg-gray-50 px-3.5 py-2 text-xs font-bold text-klinik-primary hover:bg-gray-100"
              >
                <Copy className="h-3.5 w-3.5 text-klinik-gold" />
                <span>{copiedLink ? 'Link + PIN Tersalin!' : 'Salin Link Portal + PIN'}</span>
              </button>
            </div>
          </div>

          {/* Optional Booking / Pre-visit Summary Strip (Informational only — never blocks!) */}
          {(bookingPrefillNote || intake?.voice_transcript) && (
            <div className="rounded-xl border border-emerald-100 bg-emerald-50/50 px-4 py-2.5 text-xs text-emerald-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-start gap-2">
                <FileText className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">Catatan Awal Booking / Pra-Kunjungan: </span>
                  <span>{bookingPrefillNote || intake?.voice_transcript}</span>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-white border border-emerald-200 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800 shrink-0">
                <Sparkles className="h-3 w-3 text-emerald-600" />
                Auto-Prefill ke Form
              </span>
            </div>
          )}
        </div>

        {/* FAST 2-MINUTE CLINIC ASSESSMENT FORM (TAHAP 3) */}
        <FastClinicAssessmentForm
          initialData={initialAssessment}
          bookingPrefillNote={bookingPrefillNote}
          hasExistingProtocol={Boolean(protocolOutput)}
          isSaving={isSavingAssessment}
          isSynthesizing={isSynthesizing}
          progressStage={progressStage}
          savedNotice={savedNotice}
          errorNotice={formErrorNotice}
          onClearError={() => setFormErrorNotice(null)}
          onSaveOnly={handleSaveOnly}
          onSaveAndRunAI={handleSaveAndRunAI}
          onRetrySynthesis={handleSaveAndRunAI}
        />

        {/* DEWAN PAKAR AI V2 RESULT VIEWER (TAHAP 5 — PRINTABLE PATIENT GUIDE) */}
        {protocolOutput && patient && (
          <CouncilResultViewer
            patient={patient}
            protocolOutput={protocolOutput}
            protocolStatus={protocolStatus}
            editablePractitionerSummary={editablePractitionerSummary}
            setEditablePractitionerSummary={setEditablePractitionerSummary}
            editablePatientSummary={editablePatientSummary}
            setEditablePatientSummary={setEditablePatientSummary}
            isSynthesizing={isSynthesizing}
            isPublishing={isPublishing}
            publishSuccessNotice={publishSuccessNotice}
            onRegenerate={() => executeCouncilSynthesis(initialAssessment)}
            onPublish={handlePublishProtocol}
          />
        )}

        {/* QUICK FOLLOW-UP BOOKING CTA CARD (Bottom of Examination Result — Hidden on Print) */}
        {patient?.whatsapp && (
          <div className="rounded-2xl border-2 border-emerald-200 bg-gradient-to-r from-emerald-50 via-white to-teal-50 p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Calendar className="h-4 w-4 text-emerald-700" />
                <h3 className="text-sm font-extrabold text-klinik-primary">
                  Sesi Selesai? Kunci Jadwal Kontrol Sesi ke-{activeVisitCount + 1} Sekarang
                </h3>
                <span className="rounded-full bg-teal-100 border border-teal-200 px-2 py-0.5 text-[10px] font-bold text-teal-900">
                  {activeVisitCount}x Kunjungan Tercatat
                </span>
              </div>
              <p className="text-xs text-gray-600">
                Data nama, WA, layanan, dan keluhan <strong>{patient.full_name}</strong> sudah otomatis terisi — tinggal pilih tanggal (+4/+7 hari WITA) & jam kosong dalam 5 detik.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsFollowUpModalOpen(true)}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-klinik-primary px-4 py-2.5 text-xs font-extrabold text-white shadow-sm hover:bg-klinik-primaryLight transition shrink-0"
            >
              <CalendarPlus className="h-4 w-4 text-klinik-gold" />
              <span>+ Jadwal Sesi Berikutnya</span>
            </button>
          </div>
        )}

        {/* HOME PROGRESS MONITORING SECTION (Hidden on Print) */}
        <div className="rounded-2xl border border-klinik-border bg-white p-6 shadow-xs space-y-5 no-print">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-4">
            <div>
              <div className="flex items-center gap-2">
                <Activity className="h-5 w-5 text-klinik-primary" />
                <h3 className="text-base font-bold text-klinik-primary">
                  Pantauan Progres & Kepatuhan di Rumah
                </h3>
              </div>
              <p className="text-xs text-klinik-muted mt-0.5">
                Data check-in mandiri pasien, tren nyeri, riwayat tensi, gula darah, & kepatuhan habit rumah
              </p>
            </div>
            <span className="rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-bold text-emerald-800 self-start sm:self-auto">
              {progressLogs.length} Check-In Tercatat
            </span>
          </div>

          {/* Adaptation Alert Card with 1-Click WhatsApp Follow-up */}
          {(() => {
            const activeAlertLog = progressLogs.find((l) => l.ai_adaptation_alert);
            if (!activeAlertLog || !activeAlertLog.ai_adaptation_alert) return null;

            const isRed = activeAlertLog.ai_adaptation_alert.includes('RED');
            const waPhone = patient?.whatsapp ? patient.whatsapp.replace(/\D/g, '') : '';
            const followUpMsg = `Halo Bapak/Ibu ${patient?.full_name || ''}, kami dari Ruang Pulih Makassar ingin menanyakan kabar dan perkembangan kondisi tubuh Anda setelah check-in mandiri kemarin. Apakah saat ini rasa nyeri atau kondisi tensi/tubuh Anda sudah terasa lebih nyaman?`;
            const waLink = `https://wa.me/${waPhone}?text=${encodeURIComponent(followUpMsg)}`;

            return (
              <div
                className={`rounded-xl border p-4 text-xs space-y-2.5 ${
                  isRed
                    ? 'border-red-300 bg-red-50 text-red-950'
                    : 'border-amber-300 bg-amber-50 text-amber-950'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-bold">
                    <ShieldAlert className={`h-4 w-4 ${isRed ? 'text-red-600' : 'text-amber-600'}`} />
                    <span className={isRed ? 'text-red-800 font-extrabold' : 'text-amber-900 font-bold'}>
                      {isRed
                        ? 'Peringatan Darurat Adaptasi Klinis (RED)'
                        : 'Perhatian Evaluasi Adaptasi (YELLOW)'}
                    </span>
                  </div>
                  <span className="text-[10px] text-gray-500">
                    {formatWITADateTime(activeAlertLog.logged_at)}
                  </span>
                </div>
                <p className="leading-relaxed font-medium">{activeAlertLog.ai_adaptation_alert}</p>
                <div className="pt-1 flex items-center gap-3">
                  <a
                    href={waLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold text-white shadow-2xs transition ${
                      isRed ? 'bg-red-600 hover:bg-red-700' : 'bg-amber-600 hover:bg-amber-700'
                    }`}
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Follow-Up Pasien via WhatsApp (1-Klik)</span>
                  </a>
                </div>
              </div>
            );
          })()}

          {/* SVG Recovery Trends Chart */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-gray-700 uppercase tracking-wider flex items-center gap-1.5">
                <TrendingDown className="h-4 w-4 text-klinik-primary" />
                <span>Grafik Tren Pemulihan (Nyeri, Tidur, & Kepatuhan)</span>
              </h4>
              <div className="flex items-center gap-3 text-[10px] font-semibold">
                <span className="flex items-center gap-1 text-emerald-800">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#0D3B2E]" /> Nyeri (1-10)
                </span>
                <span className="flex items-center gap-1 text-blue-700">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#2563EB]" /> Tidur (1-10)
                </span>
                <span className="flex items-center gap-1 text-amber-700">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#D4AF37]" /> Kepatuhan (%)
                </span>
              </div>
            </div>

            {progressLogs.length < 2 ? (
              <div className="rounded-xl bg-gray-50 p-6 text-center text-xs text-gray-400">
                Belum cukup data untuk membentuk grafik tren (minimal 2 kali check-in dari pasien).
              </div>
            ) : (
              <div className="rounded-xl border border-gray-100 bg-gray-50/50 p-3 overflow-x-auto">
                <svg viewBox="0 0 500 150" className="w-full h-36">
                  <line x1="40" y1="20" x2="480" y2="20" stroke="#e2e8f0" strokeWidth="1" strokeDasharray="3 3" />
                  <line x1="40" y1="65" x2="480" y2="65" stroke="#e2e8f0" strokeWidth="1" strokeDasharray="3 3" />
                  <line x1="40" y1="110" x2="480" y2="110" stroke="#e2e8f0" strokeWidth="1" strokeDasharray="3 3" />

                  <text x="10" y="24" fill="#94a3b8" fontSize="10" fontWeight="bold">10 / 100%</text>
                  <text x="18" y="69" fill="#94a3b8" fontSize="10">5 / 50%</text>
                  <text x="18" y="114" fill="#94a3b8" fontSize="10">1 / 10%</text>

                  {(() => {
                    const chartData = [...progressLogs].reverse().slice(-10);
                    const total = chartData.length;
                    const stepX = 420 / Math.max(1, total - 1);

                    const painPoints = chartData.map((d, i) => ({
                      x: 50 + i * stepX,
                      y: 110 - ((d.pain_score - 1) / 9) * 90,
                    }));
                    const sleepPoints = chartData.map((d, i) => ({
                      x: 50 + i * stepX,
                      y: 110 - ((d.sleep_score - 1) / 9) * 90,
                    }));
                    const adhPoints = chartData.map((d, i) => ({
                      x: 50 + i * stepX,
                      y: 110 - ((d.adherence_pct || 0) / 100) * 90,
                    }));

                    const makePath = (pts: { x: number; y: number }[]) =>
                      pts.reduce((acc, p, idx) => `${acc} ${idx === 0 ? 'M' : 'L'} ${p.x} ${p.y}`, '');

                    return (
                      <>
                        <path d={makePath(painPoints)} fill="none" stroke="#0D3B2E" strokeWidth="2.5" />
                        {painPoints.map((p, i) => (
                          <circle key={`pain-${i}`} cx={p.x} cy={p.y} r="4" fill="#0D3B2E" />
                        ))}
                        <path d={makePath(sleepPoints)} fill="none" stroke="#2563EB" strokeWidth="2" strokeDasharray="4 2" />
                        {sleepPoints.map((p, i) => (
                          <circle key={`sleep-${i}`} cx={p.x} cy={p.y} r="3" fill="#2563EB" />
                        ))}
                        <path d={makePath(adhPoints)} fill="none" stroke="#D4AF37" strokeWidth="2" />
                        {adhPoints.map((p, i) => (
                          <circle key={`adh-${i}`} cx={p.x} cy={p.y} r="3" fill="#D4AF37" />
                        ))}
                      </>
                    );
                  })()}
                </svg>
              </div>
            )}
          </div>

          {/* Table: Riwayat Pengukuran Mandiri */}
          <div className="space-y-2 pt-2">
            <h4 className="text-xs font-bold text-gray-700 uppercase tracking-wider">
              Tabel Riwayat Pengukuran Mandiri & Catatan Pasien
            </h4>

            {progressLogs.length === 0 ? (
              <div className="rounded-xl bg-gray-50 p-6 text-center text-xs text-gray-400">
                Belum ada riwayat check-in dari pasien ini.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-gray-100">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-gray-100 bg-gray-50/80 text-gray-500 uppercase font-bold text-[10px]">
                      <th className="py-2.5 px-3">Waktu (WITA)</th>
                      <th className="py-2.5 px-3">Tensi (mmHg)</th>
                      <th className="py-2.5 px-3">Gula Darah</th>
                      <th className="py-2.5 px-3">Nyeri / Tidur / Stres</th>
                      <th className="py-2.5 px-3">Kepatuhan</th>
                      <th className="py-2.5 px-3">Catatan Pasien</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 font-medium text-gray-700">
                    {progressLogs.map((log) => {
                      const isBpRed =
                        (log.systolic_bp && log.systolic_bp >= 180) ||
                        (log.diastolic_bp && log.diastolic_bp >= 120);
                      const isBpYellow = !isBpRed && log.systolic_bp && log.systolic_bp >= 150;

                      const isBsRed =
                        log.blood_sugar_mgdl &&
                        (log.blood_sugar_mgdl < 70 || log.blood_sugar_mgdl >= 300);
                      const isBsYellow =
                        !isBsRed && log.blood_sugar_mgdl && log.blood_sugar_mgdl >= 200;

                      return (
                        <tr key={log.id} className="hover:bg-gray-50/50">
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className="font-bold text-gray-900">
                              {new Date(log.logged_at).toLocaleDateString('id-ID', {
                                day: 'numeric',
                                month: 'short',
                                year: 'numeric',
                              })}
                            </span>
                            <span className="block text-[10px] text-gray-400 font-mono">
                              {formatWITATime(log.logged_at)}
                            </span>
                          </td>

                          <td className="py-2.5 px-3 whitespace-nowrap">
                            {log.systolic_bp ? (
                              <span
                                className={`inline-block px-2 py-0.5 rounded-md font-mono font-bold text-[11px] ${
                                  isBpRed
                                    ? 'bg-red-100 text-red-800 border border-red-300'
                                    : isBpYellow
                                    ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                    : 'bg-emerald-50 text-emerald-800'
                                }`}
                              >
                                {log.systolic_bp}/{log.diastolic_bp || '-'}
                              </span>
                            ) : (
                              <span className="text-gray-400 text-[11px]">-</span>
                            )}
                          </td>

                          <td className="py-2.5 px-3 whitespace-nowrap">
                            {log.blood_sugar_mgdl ? (
                              <span
                                className={`inline-block px-2 py-0.5 rounded-md font-mono font-bold text-[11px] ${
                                  isBsRed
                                    ? 'bg-red-100 text-red-800 border border-red-300'
                                    : isBsYellow
                                    ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                    : 'bg-blue-50 text-blue-800'
                                }`}
                              >
                                {log.blood_sugar_mgdl} mg/dL
                                {log.blood_sugar_context && (
                                  <span className="text-[9px] font-normal block opacity-80">
                                    {log.blood_sugar_context}
                                  </span>
                                )}
                              </span>
                            ) : (
                              <span className="text-gray-400 text-[11px]">-</span>
                            )}
                          </td>

                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className="font-mono text-xs">
                              <strong className="text-emerald-800">{log.pain_score}</strong> /{' '}
                              <span className="text-blue-700">{log.sleep_score}</span> /{' '}
                              <span className="text-purple-700">{log.stress_score}</span>
                            </span>
                          </td>

                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className="rounded-md bg-gray-100 px-2 py-0.5 font-bold font-mono text-[11px] text-gray-700">
                              {log.adherence_pct}%
                            </span>
                          </td>

                          <td
                            className="py-2.5 px-3 max-w-xs text-xs text-gray-600 truncate"
                            title={log.patient_note || ''}
                          >
                            {log.patient_note || '-'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Quick Follow-Up Booking Modal (Mode 1: Locked to Current Patient) */}
      {patient && (
        <QuickFollowUpBookingModal
          isOpen={isFollowUpModalOpen}
          defaultDaysAhead={4}
          preselectedPatient={
            {
              id: patient.id,
              full_name: patient.full_name,
              wa_number: patient.whatsapp || '',
              age: patient.age ?? null,
              address: patient.address ?? null,
              visit_count: activeVisitCount,
              last_service_type: lastServiceKey,
              last_session_format: lastSessionFormat,
              last_complaint:
                initialAssessment.chief_complaint_note || bookingPrefillNote || '',
              last_visit_date: appointment?.slot_start || null,
            } satisfies PreselectedRepeatPatient
          }
          onClose={() => setIsFollowUpModalOpen(false)}
          onSuccess={() => {
            fetchPatientData();
          }}
        />
      )}
    </div>
  );
}
