'use client';

import { useState, useEffect, useCallback, use, useRef, useMemo } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  Activity,
  Brain,
  CalendarPlus,
  Plus,
  Lock,
  Unlock,
  CheckCircle2,
  Clock,
  FileText,
  Sparkles,
  AlertTriangle,
  Loader2,
  ShieldAlert,
  History,
  ClipboardList,
  Printer,
  Zap,
  Calendar,
  X,
  Eye,
  ExternalLink,
  MessageSquare,
} from 'lucide-react';
import type { ClinicDomain } from '@/types/database';
import {
  getEncounterComplaintMode,
  getEncounterComplaintSummary,
  getEncounterCompletionBadges,
  type LongitudinalProgressSummary,
} from '@/lib/clinic/encounters';
import { formatWITADateTime } from '@/lib/utils/timezone';
import { extractCleanComplaint, parseSessionPackageTag } from '@/lib/appointments/repeat-booking';
import { parseAppointmentServiceMeta } from '@/lib/utils/service-meta';
import {
  getCurrentWitaDateAndTime,
  isUrgentAppointmentNotes,
  parseComplaintModeFromNotes,
  resolveUrgentWitaTimestamp,
  type VisitComplaintMode,
} from '@/lib/appointments/urgent-override';
import TotokAssessmentStepper, {
  type TotokStepperPayload,
} from '@/components/admin/clinic/TotokAssessmentStepper';
import HypnoAssessmentStepper, {
  type HypnoStepperPayload,
} from '@/components/admin/clinic/HypnoAssessmentStepper';
import LongitudinalProgressChart from '@/components/admin/clinic/LongitudinalProgressChart';
import TotokProtocolViewer from '@/components/admin/clinic/TotokProtocolViewer';
import HypnoProtocolViewer from '@/components/admin/clinic/HypnoProtocolViewer';
import QuickFollowUpBookingModal, {
  type PreselectedRepeatPatient,
} from '@/components/admin/QuickFollowUpBookingModal';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type EncounterRow = Record<string, any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DomainPatientRow = Record<string, any>;

interface DomainAppointmentRow {
  id: string;
  slot_start: string;
  slot_end: string;
  package_type?: string | null;
  status?: string | null;
  notes?: string | null;
  amount_paid_idr?: number | null;
}

interface PendingAppointmentDraft {
  appointmentId: string;
  encounterDate: string;
  complaint: string;
  complaintMode: VisitComplaintMode;
  isUrgent: boolean;
}

function formatShortDateId(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Makassar',
  });
}

function getEncounterScorePill(domain: ClinicDomain, enc: EncounterRow): string | null {
  if (domain === 'totok_saraf') {
    const subj = (enc.subjective_json || {}) as Record<string, unknown>;
    const vasPre = typeof subj.vas_score === 'number' ? subj.vas_score : null;
    const vasPost = typeof enc.post_session_vas === 'number' ? enc.post_session_vas : null;
    if (vasPre !== null && vasPost !== null) return `VAS ${vasPre} → ${vasPost}`;
    if (vasPre !== null) return `VAS ${vasPre}/10`;
    if (vasPost !== null) return `VAS Pasca ${vasPost}/10`;
    return null;
  }
  const intake = (enc.client_intake_json || {}) as Record<string, unknown>;
  const sudsPre = typeof intake.suds_pre === 'number' ? intake.suds_pre : null;
  const sudsPost = typeof enc.suds_post === 'number' ? enc.suds_post : null;
  if (sudsPre !== null && sudsPost !== null) return `SUDS ${sudsPre} → ${sudsPost}`;
  if (sudsPre !== null) return `SUDS ${sudsPre}/10`;
  if (sudsPost !== null) return `SUDS Pasca ${sudsPost}/10`;
  return null;
}

function formatEncounterSummaryLine(domain: ClinicDomain, enc: EncounterRow): string {
  if (domain === 'totok_saraf') {
    const subj = (enc.subjective_json || {}) as Record<string, unknown>;
    const obj = (enc.objective_json || {}) as Record<string, unknown>;
    const vasPre = typeof subj.vas_score === 'number' ? subj.vas_score : null;
    const vasPost = typeof enc.post_session_vas === 'number' ? enc.post_session_vas : null;
    const vasStr =
      vasPre !== null && vasPost !== null
        ? `VAS ${vasPre}→${vasPost}`
        : vasPre !== null
        ? `VAS ${vasPre}/10`
        : null;
    const locs = Array.isArray(subj.locations) && subj.locations.length > 0
      ? subj.locations.join(', ')
      : typeof subj.chief_complaint === 'string'
      ? subj.chief_complaint
      : null;
    const palp = typeof obj.palpation_note === 'string' && obj.palpation_note.trim()
      ? `Palpasi: ${obj.palpation_note.trim()}`
      : Array.isArray(obj.palpation_findings) && obj.palpation_findings.length > 0
      ? `Palpasi: ${obj.palpation_findings.join(', ')}`
      : null;
    const exec =
      typeof enc.practitioner_execution_notes === 'string' &&
      enc.practitioner_execution_notes.trim()
        ? `Catatan: ${enc.practitioner_execution_notes.trim()}`
        : null;

    return [vasStr, locs, palp, exec].filter(Boolean).join(' • ') || 'Belum ada ringkasan sesi.';
  } else {
    const intake = (enc.client_intake_json || {}) as Record<string, unknown>;
    const sudsPre = typeof intake.suds_pre === 'number' ? intake.suds_pre : null;
    const sudsPost = typeof enc.suds_post === 'number' ? enc.suds_post : null;
    const sudsStr =
      sudsPre !== null && sudsPost !== null
        ? `SUDS ${sudsPre}→${sudsPost}`
        : sudsPre !== null
        ? `SUDS ${sudsPre}/10`
        : null;
    const verbatim =
      typeof intake.verbatim_complaint === 'string' && intake.verbatim_complaint.trim()
        ? `"${intake.verbatim_complaint.trim().slice(0, 90)}"`
        : null;
    const anchor =
      typeof enc.anchor_cue_established === 'string' && enc.anchor_cue_established.trim()
        ? `Anchor: ${enc.anchor_cue_established.trim()}`
        : null;
    const resp =
      typeof enc.session_response_notes === 'string' && enc.session_response_notes.trim()
        ? `Respons: ${enc.session_response_notes.trim()}`
        : null;

    return [sudsStr, verbatim, anchor, resp].filter(Boolean).join(' • ') || 'Belum ada ringkasan sesi.';
  }
}

export default function DualClinicPatientEmrPage({
  params,
}: {
  params: Promise<{ domain: string; id: string }>;
}) {
  const resolvedParams = use(params);
  const domain: ClinicDomain =
    resolvedParams.domain === 'hipnoterapi' || resolvedParams.domain === 'hp'
      ? 'hipnoterapi'
      : 'totok_saraf';
  const patientIdParam = resolvedParams.id;
  const isHipno = domain === 'hipnoterapi';
  const searchParams = useSearchParams();
  const queryAppointmentId = searchParams.get('appointmentId');
  const queryEncounterId = searchParams.get('encounterId');
  const initialQueryAppliedRef = useRef(false);

  const [patient, setPatient] = useState<DomainPatientRow | null>(null);
  const [encounters, setEncounters] = useState<EncounterRow[]>([]);
  const [domainAppointments, setDomainAppointments] = useState<DomainAppointmentRow[]>([]);
  const [progress, setProgress] = useState<LongitudinalProgressSummary | null>(null);
  const [activeEncounterId, setActiveEncounterId] = useState<string | null>(null);
  const [pendingAppointmentDraft, setPendingAppointmentDraft] =
    useState<PendingAppointmentDraft | null>(null);
  const [activeSubTab, setActiveSubTab] = useState<'ACTIVE' | 'HISTORY'>('ACTIVE');

  // New encounter creation modal state
  const [showNewEncounterModal, setShowNewEncounterModal] = useState(false);
  const [newVisitDate, setNewVisitDate] = useState('');
  const [newVisitTime, setNewVisitTime] = useState('');
  const [newVisitComplaintMode, setNewVisitComplaintMode] =
    useState<VisitComplaintMode>('keluhan_baru');
  const [newVisitChiefComplaint, setNewVisitChiefComplaint] = useState('');

  const [isLoading, setIsLoading] = useState(true);
  const [migrationRequired, setMigrationRequired] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [isCreatingEncounter, setIsCreatingEncounter] = useState(false);
  const [isSavingEncounter, setIsSavingEncounter] = useState(false);
  const [isSigning, setIsSigning] = useState(false);

  // Staged AI Pipeline 2-Stage state (inline error + per-stage retry)
  const [aiRunningStage, setAiRunningStage] = useState<0 | 1 | 2>(0);
  const [aiErrorState, setAiErrorState] = useState<{ stage: 1 | 2; message: string } | null>(null);

  // Post-session closing & autopilot state
  const [postScore, setPostScore] = useState<number>(3);
  const [closingNotes, setClosingNotes] = useState<string>('');
  const [anchorCue, setAnchorCue] = useState<string>('');
  const [amountPaidIdr, setAmountPaidIdr] = useState<number>(150000);
  const [autopilotCompleteAppt, setAutopilotCompleteAppt] = useState<boolean>(true);
  const [autopilotPublishPortal, setAutopilotPublishPortal] = useState<boolean>(true);
  const [autopilotSendWa, setAutopilotSendWa] = useState<boolean>(true);
  const [signAutopilotOutcome, setSignAutopilotOutcome] = useState<{
    appointment_completed?: boolean;
    amount_paid_idr?: number | null;
    published_to_portal?: boolean;
    wa_summary_sent?: boolean;
    wa_summary_error?: string | null;
    manual_wa_fallback_url?: string | null;
  } | null>(null);

  // Controlled unlock modal state
  const [showUnlockModal, setShowUnlockModal] = useState(false);
  const [unlockReason, setUnlockReason] = useState('');
  const [isUnlocking, setIsUnlocking] = useState(false);

  // Quick follow-up modal
  const [isFollowUpOpen, setIsFollowUpOpen] = useState(false);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  const fetchPatientEmr = useCallback(
    async (preferredEncounterId?: string | null) => {
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetch(
          `/api/admin/clinic/patients/${encodeURIComponent(patientIdParam)}?domain=${domain}`,
          { cache: 'no-store' }
        );
        const data = await res.json();

        if (data.migration_required) {
          setMigrationRequired(true);
          setIsLoading(false);
          return;
        }

        if (!res.ok) {
          throw new Error(data.error || 'Gagal memuat rekam medis pasien.');
        }

        setMigrationRequired(false);
        setPatient(data.patient || null);
        const encList: EncounterRow[] = Array.isArray(data.encounters) ? data.encounters : [];
        const apptList: DomainAppointmentRow[] = Array.isArray(data.appointments)
          ? data.appointments
          : [];
        setEncounters(encList);
        setDomainAppointments(apptList);
        setProgress(data.progress || null);

        if (preferredEncounterId && encList.some((e) => e.id === preferredEncounterId)) {
          setPendingAppointmentDraft(null);
          setActiveEncounterId(preferredEncounterId);
        } else if (!initialQueryAppliedRef.current) {
          initialQueryAppliedRef.current = true;
          if (queryEncounterId && encList.some((e) => e.id === queryEncounterId)) {
            setPendingAppointmentDraft(null);
            setActiveEncounterId(queryEncounterId);
            setActiveSubTab('ACTIVE');
          } else if (queryAppointmentId) {
            const linkedEnc = encList.find((e) => e.appointment_id === queryAppointmentId);
            if (linkedEnc) {
              setPendingAppointmentDraft(null);
              setActiveEncounterId(linkedEnc.id);
              setActiveSubTab('ACTIVE');
            } else {
              const matchedAppt = apptList.find((a) => a.id === queryAppointmentId);
              if (matchedAppt) {
                const apptComplaint = extractCleanComplaint({
                  appointmentNotes: matchedAppt.notes,
                });
                const apptMode =
                  parseComplaintModeFromNotes(matchedAppt.notes) || 'keluhan_baru';
                setPendingAppointmentDraft({
                  appointmentId: matchedAppt.id,
                  encounterDate: matchedAppt.slot_start,
                  complaint: apptComplaint,
                  complaintMode: apptMode,
                  isUrgent: isUrgentAppointmentNotes(matchedAppt.notes),
                });
                setActiveEncounterId(null);
                setActiveSubTab('ACTIVE');
              } else {
                setPendingAppointmentDraft(null);
                setActiveEncounterId(encList[0]?.id || null);
              }
            }
          } else {
            setPendingAppointmentDraft(null);
            setActiveEncounterId(encList[0]?.id || null);
          }
        } else {
          const targetId =
            activeEncounterId && encList.some((e) => e.id === activeEncounterId)
              ? activeEncounterId
              : pendingAppointmentDraft
              ? null
              : encList[0]?.id || null;
          setActiveEncounterId(targetId);
        }
      } catch (err) {
        setErrorMsg((err as Error).message);
      } finally {
        setIsLoading(false);
      }
    },
    [
      patientIdParam,
      domain,
      activeEncounterId,
      pendingAppointmentDraft,
      queryAppointmentId,
      queryEncounterId,
    ]
  );

  useEffect(() => {
    initialQueryAppliedRef.current = false;
    fetchPatientEmr();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patientIdParam, domain, queryAppointmentId, queryEncounterId]);

  const appointmentById = useMemo(() => {
    const map = new Map<string, DomainAppointmentRow>();
    for (const appt of domainAppointments) {
      map.set(appt.id, appt);
    }
    return map;
  }, [domainAppointments]);

  const activeEncounter = encounters.find((e) => e.id === activeEncounterId) || null;
  const isEncounterLocked = activeEncounter?.status === 'SIGNED_LOCKED';
  const activeLinkedAppt = activeEncounter?.appointment_id
    ? appointmentById.get(activeEncounter.appointment_id) || null
    : null;
  const isActiveEncounterUrgent = activeEncounter
    ? isUrgentAppointmentNotes(activeLinkedAppt?.notes)
    : Boolean(pendingAppointmentDraft?.isUrgent);

  // Clear AI error when switching encounter dates
  useEffect(() => {
    setAiErrorState(null);
  }, [activeEncounterId]);

  // Previous encounter (strictly older visit_number than activeEncounter)
  const previousEncounter = activeEncounter
    ? encounters.find(
        (e) =>
          e.id !== activeEncounter.id &&
          Number(e.visit_number || 0) < Number(activeEncounter.visit_number || 0)
      ) || null
    : encounters[0] || null;

  // Hydrate closing form when switching encounters
  useEffect(() => {
    if (!activeEncounter) return;
    if (isHipno) {
      const pre = activeEncounter.client_intake_json?.suds_pre;
      setPostScore(
        typeof activeEncounter.suds_post === 'number'
          ? activeEncounter.suds_post
          : typeof pre === 'number'
          ? Math.max(0, pre - 3)
          : 2
      );
      setClosingNotes(activeEncounter.session_response_notes || '');
      setAnchorCue(activeEncounter.anchor_cue_established || '');
    } else {
      const pre = activeEncounter.subjective_json?.vas_score;
      setPostScore(
        typeof activeEncounter.post_session_vas === 'number'
          ? activeEncounter.post_session_vas
          : typeof pre === 'number'
          ? Math.max(0, pre - 3)
          : 2
      );
      setClosingNotes(activeEncounter.practitioner_execution_notes || '');
      setAnchorCue('');
    }
    setSignAutopilotOutcome(null);
    const linked = activeEncounter.appointment_id
      ? appointmentById.get(activeEncounter.appointment_id) || null
      : domainAppointments.find((a) => a.status === 'BOOKED' || a.status === 'CONFIRMED') || null;
    if (linked) {
      const meta = parseAppointmentServiceMeta({
        package_type: linked.package_type,
        notes: linked.notes,
        slot_start: linked.slot_start,
      });
      const pkg = parseSessionPackageTag(linked.notes);
      const paidVal = typeof linked.amount_paid_idr === 'number' ? linked.amount_paid_idr : 0;
      setAmountPaidIdr(
        paidVal > 0 ? paidVal : pkg.isPackageSession ? 0 : meta.priceIdr
      );
    } else {
      setAmountPaidIdr(isHipno ? 300000 : 150000);
    }
  }, [activeEncounter, isHipno, appointmentById, domainAppointments]);

  const handleOpenNewEncounterModal = () => {
    const nowWita = getCurrentWitaDateAndTime();
    setNewVisitDate(nowWita.dateYmd);
    setNewVisitTime(nowWita.timeHm);
    setNewVisitComplaintMode('keluhan_baru');
    setNewVisitChiefComplaint('');
    setShowNewEncounterModal(true);
  };

  const handleToggleNewVisitMode = (mode: VisitComplaintMode) => {
    setNewVisitComplaintMode(mode);
    if (mode === 'keluhan_baru') {
      setNewVisitChiefComplaint('');
    } else {
      const latest = encounters[0];
      const latestComplaint = latest ? getEncounterComplaintSummary(domain, latest) : '';
      setNewVisitChiefComplaint(
        latestComplaint && !latestComplaint.startsWith('Belum ada') ? latestComplaint : ''
      );
    }
  };

  const handleCreateNewEncounter = async () => {
    if (!patient) return;
    setIsCreatingEncounter(true);
    setErrorMsg(null);
    try {
      const resolvedTs = resolveUrgentWitaTimestamp({
        customDateWita: newVisitDate,
        customTimeWita: newVisitTime,
      });
      const encounterDateIso = resolvedTs.ok
        ? resolvedTs.slotStartIso
        : new Date().toISOString();

      const trimmedComplaint = newVisitChiefComplaint.trim();
      const initialDomainPayload = isHipno
        ? {
            client_intake_json: {
              visit_chief_complaint: trimmedComplaint,
              complaint_mode: newVisitComplaintMode,
            },
          }
        : {
            subjective_json: {
              visit_chief_complaint: trimmedComplaint,
              complaint_mode: newVisitComplaintMode,
            },
          };

      const res = await fetch('/api/admin/clinic/encounters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          domain,
          patient_id: patient.id,
          encounter_date: encounterDateIso,
          ...initialDomainPayload,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal membuat kunjungan baru.');

      setShowNewEncounterModal(false);
      setPendingAppointmentDraft(null);
      setActiveSubTab('ACTIVE');
      await fetchPatientEmr(data.encounter?.id);
      showToast(
        `Kunjungan baru (Sesi ke-${data.encounter?.visit_number}) siap diisi tanpa menimpa riwayat lama.`
      );
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setIsCreatingEncounter(false);
    }
  };

  const saveStepperDraftAndReturnId = async (
    payload: TotokStepperPayload | HypnoStepperPayload,
    options?: { silent?: boolean }
  ): Promise<string | null> => {
    if (!patient) return null;
    setIsSavingEncounter(true);
    setErrorMsg(null);
    try {
      let targetEncounterId = activeEncounter?.id || null;

      if (!targetEncounterId) {
        const createRes = await fetch('/api/admin/clinic/encounters', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            domain,
            patient_id: patient.id,
            appointment_id: pendingAppointmentDraft?.appointmentId || null,
            encounter_date: pendingAppointmentDraft?.encounterDate || undefined,
            ...payload,
          }),
        });
        const createData = await createRes.json();
        if (!createRes.ok) throw new Error(createData.error || 'Gagal menyimpan kunjungan baru.');
        targetEncounterId = createData.encounter?.id || null;
        setPendingAppointmentDraft(null);
        await fetchPatientEmr(targetEncounterId);
        if (!options?.silent) showToast('Draft asesmen tersimpan & profil master disinkronkan.');
        return targetEncounterId;
      }

      const patchRes = await fetch(`/api/admin/clinic/encounters/${targetEncounterId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          domain,
          action: 'update',
          ...payload,
        }),
      });
      const patchData = await patchRes.json();
      if (!patchRes.ok) throw new Error(patchData.error || 'Gagal memperbarui draft asesmen.');

      await fetchPatientEmr(targetEncounterId);
      if (!options?.silent) showToast('Draft asesmen tersimpan & profil master disinkronkan.');
      return targetEncounterId;
    } catch (err) {
      setErrorMsg((err as Error).message);
      throw err;
    } finally {
      setIsSavingEncounter(false);
    }
  };

  const handleSaveStepperDraft = async (
    payload: TotokStepperPayload | HypnoStepperPayload,
    options?: { silent?: boolean }
  ): Promise<void> => {
    await saveStepperDraftAndReturnId(payload, options);
  };

  const runStagedAiPipeline = async (
    encounterId: string,
    startFromStage: 1 | 2 = 1
  ) => {
    setAiErrorState(null);

    try {
      if (startFromStage === 1) {
        setAiRunningStage(1);
        const res1 = await fetch(`/api/admin/clinic/encounters/${encounterId}/ai-stage1`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ domain }),
        });
        const data1 = await res1.json();
        if (!res1.ok || !data1.ok) {
          setAiErrorState({
            stage: 1,
            message: data1.error || 'Gagal menjalankan Penalaran AI Tahap 1.',
          });
          setAiRunningStage(0);
          return;
        }

        // Immediately surface Stage 1 reasoning/4P while Stage 2 runs
        const stage1PayloadWithMeta = {
          ...data1.data,
          _meta: {
            source: data1.source,
            model: data1.model,
            elapsed_ms: data1.elapsed_ms,
          },
        };
        setEncounters((prev) =>
          prev.map((enc) =>
            enc.id === encounterId
              ? isHipno
                ? { ...enc, ai_formulation_json: stage1PayloadWithMeta }
                : { ...enc, ai_reasoning_json: stage1PayloadWithMeta }
              : enc
          )
        );
      }

      setAiRunningStage(2);
      const res2 = await fetch(`/api/admin/clinic/encounters/${encounterId}/ai-stage2`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain }),
      });
      const data2 = await res2.json();
      if (!res2.ok || !data2.ok) {
        setAiErrorState({
          stage: 2,
          message: data2.error || 'Gagal menyusun Protokol & Peta Harta Karun Tahap 2.',
        });
        setAiRunningStage(0);
        return;
      }

      await fetchPatientEmr(encounterId);
      showToast(
        isHipno
          ? 'Formulasi 4P, Skrip Penuh CHt & Peta 21 Hari selesai disusun!'
          : 'Kokpit Praktisi & Peta Harta Karun 21 Hari selesai disusun!'
      );
    } catch (err) {
      setAiErrorState({
        stage: startFromStage,
        message: (err as Error).message || 'Koneksi ke server AI terputus.',
      });
    } finally {
      setAiRunningStage(0);
    }
  };

  const handleSaveAndContinueToAi = async (
    payload: TotokStepperPayload | HypnoStepperPayload
  ) => {
    const savedId = await saveStepperDraftAndReturnId(payload, { silent: true });
    if (!savedId) return;
    setTimeout(() => {
      document.getElementById('v3-staged-ai-section')?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 80);
    await runStagedAiPipeline(savedId, 1);
  };

  const handleSignAndLockEncounter = async () => {
    if (!activeEncounter) return;
    setIsSigning(true);
    setErrorMsg(null);
    setSignAutopilotOutcome(null);
    try {
      const body = isHipno
        ? {
            domain,
            suds_post: postScore,
            anchor_cue_established: anchorCue.trim() || null,
            session_response_notes: closingNotes.trim() || null,
            amount_paid_idr: amountPaidIdr,
            mark_appointment_completed: autopilotCompleteAppt,
            publish_to_portal: autopilotPublishPortal,
            send_wa_summary: autopilotSendWa,
          }
        : {
            domain,
            post_session_vas: postScore,
            practitioner_execution_notes: closingNotes.trim() || null,
            amount_paid_idr: amountPaidIdr,
            mark_appointment_completed: autopilotCompleteAppt,
            publish_to_portal: autopilotPublishPortal,
            send_wa_summary: autopilotSendWa,
          };

      const res = await fetch(`/api/admin/clinic/encounters/${activeEncounter.id}/sign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal mengunci catatan sesi.');

      if (data.autopilot) {
        setSignAutopilotOutcome(data.autopilot);
      }
      await fetchPatientEmr(activeEncounter.id);
      showToast(
        data.autopilot?.wa_summary_sent
          ? `Sesi ke-${activeEncounter.visit_number} ditutup, Portal terbit & Ringkasan WA terkirim!`
          : `Sesi ke-${activeEncounter.visit_number} resmi ditutup & dikunci (SIGNED_LOCKED).`
      );
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setIsSigning(false);
    }
  };

  const handleUnlockEncounter = async () => {
    if (!activeEncounter) return;
    setIsUnlocking(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/admin/clinic/encounters/${activeEncounter.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          domain,
          action: 'unlock',
          unlock_reason: unlockReason.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal membuka kunci catatan.');

      setShowUnlockModal(false);
      setUnlockReason('');
      await fetchPatientEmr(activeEncounter.id);
      showToast('Kunci catatan dibuka sementara untuk revisi (jejak alasan tercatat).');
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setIsUnlocking(false);
    }
  };

  // Master profile badges
  const masterBadges: string[] = [];
  if (patient) {
    if (isHipno) {
      if (patient.vakog_dominant) masterBadges.push(`VAKOG: ${patient.vakog_dominant}`);
      if (patient.value_preference) {
        masterBadges.push(
          patient.value_preference === 'ISLAMI_DOA' ? 'Nilai: Islami & Doa' : 'Nilai: Netral'
        );
      }
      if (patient.safe_place_description) {
        masterBadges.push(`Ruang Aman: ${patient.safe_place_description}`);
      }
      if (patient.psychiatric_meds_notes) {
        masterBadges.push(`Obat Psikiatri: ${patient.psychiatric_meds_notes}`);
      }
    } else {
      if (Array.isArray(patient.active_medications_json) && patient.active_medications_json.length > 0) {
        masterBadges.push(`Obat Aktif: ${patient.active_medications_json.join(', ')}`);
      }
      if (Array.isArray(patient.allergies_json) && patient.allergies_json.length > 0) {
        masterBadges.push(`Alergi: ${patient.allergies_json.join(', ')}`);
      }
      if (patient.occupation_posture) {
        masterBadges.push(`Postur: ${patient.occupation_posture}`);
      }
    }
  }

  const preselectedFollowUp: PreselectedRepeatPatient | null = patient
    ? {
        id: patient.legacy_patient_id || patient.id,
        full_name: patient.full_name,
        wa_number: patient.wa_number,
        age: patient.age ?? null,
        address: null,
        visit_count: encounters.length || 1,
        last_service_type: isHipno ? 'HIPNOTERAPI_LENGKAP' : 'SINGLE_150K',
        last_session_format: 'OFFLINE',
        last_complaint: activeEncounter ? formatEncounterSummaryLine(domain, activeEncounter) : '',
        last_visit_date: activeEncounter?.encounter_date || null,
      }
    : null;

  return (
    <div className="min-h-screen bg-klinik-bg text-klinik-text pb-16">
      {/* Top Sticky Bar */}
      <header
        className={`sticky top-0 z-40 border-b bg-white/95 px-5 py-3.5 backdrop-blur-xs ${
          isHipno ? 'border-indigo-200' : 'border-emerald-200'
        }`}
      >
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/admin"
              className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-bold text-gray-700 hover:bg-gray-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Dashboard</span>
            </Link>
            <div className="flex items-center gap-2">
              <div
                className={`flex h-9 w-9 items-center justify-center rounded-xl text-white shadow-xs ${
                  isHipno ? 'bg-indigo-700' : 'bg-emerald-700'
                }`}
              >
                {isHipno ? <Brain className="h-4 w-4" /> : <Activity className="h-4 w-4" />}
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`text-sm font-extrabold ${
                      isHipno ? 'text-indigo-950' : 'text-emerald-950'
                    }`}
                  >
                    {isHipno
                      ? 'EMR Klinik Hipnoterapi Klinis'
                      : 'EMR Klinik Totok Saraf & Metabolik'}
                  </span>
                  {patient?.mrn && (
                    <span
                      className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-extrabold border ${
                        isHipno
                          ? 'bg-indigo-50 text-indigo-900 border-indigo-200'
                          : 'bg-emerald-50 text-emerald-900 border-emerald-200'
                      }`}
                    >
                      {patient.mrn}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-klinik-muted">
                  Ahmad Jawahir Zain, CHt • Rekam Medis Terisolasi V3 (WITA)
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {patient && (
              <>
                <button
                  type="button"
                  onClick={() => setIsFollowUpOpen(true)}
                  className="inline-flex items-center gap-1 rounded-xl border border-teal-300 bg-teal-50 px-3 py-1.5 text-xs font-bold text-teal-900 hover:bg-teal-100"
                >
                  <CalendarPlus className="h-3.5 w-3.5" />
                  <span>+ Sesi Lagi</span>
                </button>

                <button
                  type="button"
                  onClick={handleOpenNewEncounterModal}
                  disabled={isCreatingEncounter}
                  className={`inline-flex items-center gap-1 rounded-xl px-3.5 py-1.5 text-xs font-extrabold text-white shadow-xs transition disabled:opacity-50 ${
                    isHipno
                      ? 'bg-indigo-700 hover:bg-indigo-800'
                      : 'bg-emerald-700 hover:bg-emerald-800'
                  }`}
                >
                  {isCreatingEncounter ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  <span>+ Buat Kunjungan Baru</span>
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-6 space-y-6">
        {toastMsg && (
          <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-950 flex items-center gap-2 shadow-xs">
            <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
            <span>{toastMsg}</span>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-900 flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {isLoading ? (
          <div className="py-20 text-center text-sm text-gray-400 flex items-center justify-center gap-2">
            <Loader2 className="h-5 w-5 animate-spin text-klinik-primary" />
            <span>Memuat rekam medis longitudinal...</span>
          </div>
        ) : migrationRequired ? (
          <div className="rounded-2xl border border-amber-300 bg-amber-50 p-6 space-y-3 text-xs text-amber-950">
            <div className="flex items-center gap-2 font-extrabold text-sm">
              <AlertTriangle className="h-5 w-5 text-amber-600" />
              <span>Migrasi SQL V3 (`008_dual_clinic_v3.sql`) Belum Dijalankan</span>
            </div>
            <p className="leading-relaxed">
              Jalankan file{' '}
              <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono font-bold">
                supabase/migrations/008_dual_clinic_v3.sql
              </code>{' '}
              di Supabase SQL Editor untuk mengaktifkan rekam medis longitudinal{' '}
              <code className="font-mono">ts_encounters</code> &{' '}
              <code className="font-mono">hp_encounters</code>.
            </p>
            <div className="pt-1 flex gap-2">
              <Link
                href={`/admin/patients/${patientIdParam}`}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800"
              >
                <span>Buka Ruang Pemeriksaan Eksisting</span>
              </Link>
              <Link
                href="/admin"
                className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-amber-300 px-4 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100"
              >
                <span>Kembali ke Dashboard</span>
              </Link>
            </div>
          </div>
        ) : !patient ? (
          <div className="rounded-2xl border border-gray-200 bg-white p-10 text-center space-y-2">
            <p className="text-sm font-bold text-gray-700">Profil pasien tidak ditemukan.</p>
            <Link
              href="/admin"
              className="inline-block rounded-xl bg-klinik-primary px-4 py-2 text-xs font-bold text-white"
            >
              Kembali ke Dashboard
            </Link>
          </div>
        ) : (
          <>
            {/* Clinical Patient Master Header Card */}
            <div
              className={`rounded-2xl border bg-white p-5 shadow-xs space-y-3 ${
                isHipno ? 'border-indigo-200' : 'border-emerald-200'
              }`}
            >
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-xl font-black text-gray-900">{patient.full_name}</h1>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                        isHipno
                          ? 'bg-indigo-100 text-indigo-900'
                          : 'bg-emerald-100 text-emerald-900'
                      }`}
                    >
                      {encounters.length} Kunjungan Tercatat
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-gray-500 font-mono">
                    <span>{patient.mrn}</span>
                    <span>•</span>
                    <span>{patient.wa_number}</span>
                    {patient.age && (
                      <>
                        <span>•</span>
                        <span className="font-sans">{patient.age} Tahun</span>
                      </>
                    )}
                    {patient.gender && (
                      <>
                        <span>•</span>
                        <span className="font-sans">{patient.gender}</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Master Profile Badges (Prefill indicators) */}
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {masterBadges.length > 0 ? (
                  masterBadges.map((b) => (
                    <span
                      key={b}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold ${
                        isHipno
                          ? 'bg-indigo-50/70 border-indigo-200 text-indigo-950'
                          : 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                      }`}
                    >
                      {b}
                    </span>
                  ))
                ) : (
                  <span className="text-[11px] text-gray-400 italic">
                    {isHipno
                      ? 'Profil master VAKOG & Ruang Aman akan otomatis tersimpan setelah mengisi asesmen pertama.'
                      : 'Profil master Obat Aktif, Alergi & Postur akan otomatis tersimpan setelah mengisi asesmen pertama.'}
                  </span>
                )}
              </div>
            </div>

            {/* Longitudinal Pure SVG Progress Chart */}
            {progress && <LongitudinalProgressChart summary={progress} />}

            {/* Sub-Tabs: Active Encounter vs Locked Visit History */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200">
              <div className="flex">
                <button
                  type="button"
                  onClick={() => setActiveSubTab('ACTIVE')}
                  className={`flex items-center gap-2 border-b-2 px-5 py-3 text-xs sm:text-sm font-extrabold transition ${
                    activeSubTab === 'ACTIVE'
                      ? isHipno
                        ? 'border-indigo-600 text-indigo-800'
                        : 'border-emerald-700 text-emerald-800'
                      : 'border-transparent text-gray-500 hover:text-gray-700'
                  }`}
                >
                  <ClipboardList className="h-4 w-4" />
                  <span>
                    {activeEncounter
                      ? `Kunjungan Aktif — Sesi ke-${activeEncounter.visit_number}`
                      : 'Asesmen Kunjungan Baru'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveSubTab('HISTORY')}
                  className={`flex items-center gap-2 border-b-2 px-5 py-3 text-xs sm:text-sm font-extrabold transition ${
                    activeSubTab === 'HISTORY'
                      ? isHipno
                        ? 'border-indigo-600 text-indigo-800'
                        : 'border-emerald-700 text-emerald-800'
                      : 'border-transparent text-gray-500 hover:text-gray-700'
                  }`}
                >
                  <History className="h-4 w-4" />
                  <span>Riwayat Kunjungan ({encounters.length})</span>
                </button>
              </div>

              {/* Encounter Switcher Pills when multiple visits exist */}
              {encounters.length > 0 && activeSubTab === 'ACTIVE' && (
                <div className="flex items-center gap-1.5 pb-2 overflow-x-auto">
                  {encounters.slice(0, 6).map((enc) => {
                    const selected = enc.id === activeEncounterId;
                    const locked = enc.status === 'SIGNED_LOCKED';
                    return (
                      <button
                        key={enc.id}
                        type="button"
                        onClick={() => {
                          setPendingAppointmentDraft(null);
                          setActiveEncounterId(enc.id);
                        }}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold border transition shrink-0 ${
                          selected
                            ? isHipno
                              ? 'border-indigo-600 bg-indigo-600 text-white'
                              : 'border-emerald-700 bg-emerald-700 text-white'
                            : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                        }`}
                      >
                        {locked && <Lock className="h-2.5 w-2.5" />}
                        <span>
                          Sesi {enc.visit_number} ({formatShortDateId(enc.encounter_date || enc.created_at)})
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {activeSubTab === 'HISTORY' ? (
              /* TAB 2: CHRONOLOGICAL PER-VISIT ARCHIVE (KELUHAN + AI + PROTOKOL) */
              <div className="space-y-3">
                {encounters.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-gray-200 bg-white p-10 text-center space-y-2">
                    <p className="text-sm font-bold text-gray-600">
                      Belum ada catatan kunjungan tersimpan.
                    </p>
                    <button
                      type="button"
                      onClick={handleOpenNewEncounterModal}
                      className={`rounded-xl px-4 py-2 text-xs font-bold text-white ${
                        isHipno ? 'bg-indigo-700' : 'bg-emerald-700'
                      }`}
                    >
                      + Mulai Kunjungan Pertama
                    </button>
                  </div>
                ) : (
                  encounters.map((enc) => {
                    const locked = enc.status === 'SIGNED_LOCKED';
                    const hasFlag = isHipno
                      ? Boolean(enc.safety_screening_json?.contraindicated)
                      : Boolean(enc.safety_screening_json?.has_red_flag);
                    const complaintSummary = getEncounterComplaintSummary(domain, enc);
                    const complaintMode = getEncounterComplaintMode(domain, enc);
                    const badges = getEncounterCompletionBadges(domain, enc);
                    const scorePill = getEncounterScorePill(domain, enc);
                    const linkedAppt = enc.appointment_id
                      ? appointmentById.get(enc.appointment_id) || null
                      : null;
                    const isUrgentVisit = isUrgentAppointmentNotes(linkedAppt?.notes);

                    return (
                      <div
                        key={enc.id}
                        className={`rounded-2xl border bg-white p-5 shadow-xs space-y-3 transition ${
                          enc.id === activeEncounterId
                            ? isHipno
                              ? 'border-indigo-400 ring-1 ring-indigo-200'
                              : 'border-emerald-400 ring-1 ring-emerald-200'
                            : locked
                            ? isHipno
                              ? 'border-indigo-200'
                              : 'border-emerald-200'
                            : 'border-amber-200'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`rounded-lg px-2.5 py-1 text-xs font-black ${
                                isHipno
                                  ? 'bg-indigo-100 text-indigo-950'
                                  : 'bg-emerald-100 text-emerald-950'
                              }`}
                            >
                              Kunjungan ke-{enc.visit_number}
                            </span>
                            <span className="text-xs font-bold text-gray-700">
                              {formatWITADateTime(enc.encounter_date || enc.created_at)}
                            </span>
                            {locked ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 border border-emerald-300 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-900">
                                <Lock className="h-3 w-3" />
                                <span>Terkunci</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 border border-amber-300 px-2.5 py-0.5 text-[10px] font-extrabold text-amber-900">
                                <Clock className="h-3 w-3" />
                                <span>Draft</span>
                              </span>
                            )}
                            {complaintMode === 'keluhan_baru' ? (
                              <span className="inline-flex items-center rounded-full bg-sky-50 border border-sky-200 px-2 py-0.5 text-[10px] font-extrabold text-sky-900">
                                Keluhan Baru
                              </span>
                            ) : complaintMode === 'lanjutan' ? (
                              <span className="inline-flex items-center rounded-full bg-gray-100 border border-gray-200 px-2 py-0.5 text-[10px] font-bold text-gray-700">
                                Lanjutan
                              </span>
                            ) : null}
                            {isUrgentVisit && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 border border-amber-300 px-2 py-0.5 text-[10px] font-extrabold text-amber-950">
                                <Zap className="h-2.5 w-2.5 text-amber-700" />
                                <span>URGENT</span>
                              </span>
                            )}
                            {hasFlag && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-red-100 border border-red-300 px-2.5 py-0.5 text-[10px] font-extrabold text-red-800">
                                <ShieldAlert className="h-3 w-3" />
                                <span>{isHipno ? 'Kontraindikasi CHt' : 'Red Flag Medis'}</span>
                              </span>
                            )}
                          </div>

                          {scorePill && (
                            <span
                              className={`rounded-lg border px-2.5 py-1 text-[11px] font-extrabold ${
                                isHipno
                                  ? 'bg-violet-50 border-violet-200 text-violet-900'
                                  : 'bg-teal-50 border-teal-200 text-teal-900'
                              }`}
                            >
                              {scorePill}
                            </span>
                          )}
                        </div>

                        {/* Visit Chief Complaint Highlight */}
                        <div className="rounded-xl border border-gray-100 bg-gray-50 p-3 space-y-1.5">
                          <div className="text-[11px] font-bold uppercase tracking-wide text-gray-400">
                            Keluhan Utama Kunjungan Ini
                          </div>
                          <div className="text-sm font-extrabold text-gray-900">
                            {complaintSummary}
                          </div>
                          <p className="text-xs text-gray-600 leading-relaxed">
                            {formatEncounterSummaryLine(domain, enc)}
                          </p>
                        </div>

                        {/* 4 Completeness Badges + Action Buttons */}
                        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold border ${
                                badges.hasAssessment
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                  : 'bg-gray-50 border-gray-200 text-gray-400'
                              }`}
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              <span>Asesmen</span>
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold border ${
                                badges.hasAiStage1
                                  ? isHipno
                                    ? 'bg-indigo-50 border-indigo-200 text-indigo-800'
                                    : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                  : 'bg-gray-50 border-gray-200 text-gray-400'
                              }`}
                            >
                              <Sparkles className="h-3 w-3" />
                              <span>Analisa AI</span>
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold border ${
                                badges.hasAiStage2
                                  ? isHipno
                                    ? 'bg-violet-50 border-violet-200 text-violet-900'
                                    : 'bg-teal-50 border-teal-200 text-teal-900'
                                  : 'bg-gray-50 border-gray-200 text-gray-400'
                              }`}
                            >
                              <FileText className="h-3 w-3" />
                              <span>{isHipno ? 'Protokol/Skrip CHt' : 'Protokol/Peta 21H'}</span>
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold border ${
                                badges.hasPostSession
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                  : 'bg-gray-50 border-gray-200 text-gray-400'
                              }`}
                            >
                              <ClipboardList className="h-3 w-3" />
                              <span>Catatan Pasca-Sesi</span>
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setPendingAppointmentDraft(null);
                                setActiveEncounterId(enc.id);
                                setActiveSubTab('ACTIVE');
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                              }}
                              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[11px] font-extrabold text-white shadow-xs transition ${
                                isHipno
                                  ? 'bg-indigo-700 hover:bg-indigo-800'
                                  : 'bg-emerald-700 hover:bg-emerald-800'
                              }`}
                            >
                              <Eye className="h-3.5 w-3.5" />
                              <span>Lihat Lengkap (Keluhan, Analisa AI & Protokol)</span>
                            </button>

                            <a
                              href={`/admin/clinic/${domain}/patients/${patient.id}/print?encounterId=${enc.id}&mode=patient`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-2 text-[11px] font-bold text-gray-700 hover:bg-gray-50 transition"
                            >
                              <Printer className="h-3.5 w-3.5 text-gray-500" />
                              <span>Cetak PDF Kunjungan Ini</span>
                            </a>
                          </div>
                        </div>

                        {locked && enc.signed_at && (
                          <div className="text-[10px] text-gray-400">
                            Dikunci oleh Ahmad Jawahir Zain, CHt pada{' '}
                            {formatWITADateTime(enc.signed_at)}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            ) : (
              /* TAB 1: ACTIVE ENCOUNTER SOAP WORKSPACE */
              <div className="space-y-5">
                {/* Prominent Banner Indicating Exactly Which Visit Date & Complaint Is Viewed */}
                {activeEncounter ? (
                  <div
                    className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs ${
                      isHipno
                        ? 'border-indigo-300 bg-indigo-50 text-indigo-950'
                        : 'border-emerald-300 bg-emerald-50 text-emerald-950'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-extrabold">
                          Sedang melihat Kunjungan ke-{activeEncounter.visit_number} — Tanggal{' '}
                          {formatShortDateId(
                            activeEncounter.encounter_date || activeEncounter.created_at
                          )}{' '}
                          — Keluhan: {getEncounterComplaintSummary(domain, activeEncounter)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                        {isEncounterLocked ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-700 px-2 py-0.5 text-white">
                            <Lock className="h-2.5 w-2.5" />
                            <span>Mode Baca Terkunci (SIGNED_LOCKED)</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 border border-amber-300 px-2 py-0.5 text-amber-900">
                            <Clock className="h-2.5 w-2.5" />
                            <span>Draft Aktif (Dapat Diedit)</span>
                          </span>
                        )}
                        {getEncounterComplaintMode(domain, activeEncounter) === 'keluhan_baru' && (
                          <span className="rounded-full bg-sky-100 border border-sky-200 px-2 py-0.5 text-sky-900">
                            Keluhan Baru / Berbeda
                          </span>
                        )}
                        {getEncounterComplaintMode(domain, activeEncounter) === 'lanjutan' && (
                          <span className="rounded-full bg-white border border-gray-200 px-2 py-0.5 text-gray-700">
                            Lanjutan Keluhan Sebelumnya
                          </span>
                        )}
                        {isActiveEncounterUrgent && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-200 px-2 py-0.5 text-amber-950">
                            <Zap className="h-2.5 w-2.5" />
                            <span>URGENT / DI LUAR JADWAL</span>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <a
                        href={`/admin/clinic/${domain}/patients/${patient.id}/print?encounterId=${activeEncounter.id}&mode=patient`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-xl border border-gray-300 bg-white px-3 py-1.5 text-[11px] font-bold text-gray-800 hover:bg-gray-50"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        <span>Cetak PDF Kunjungan Ini</span>
                      </a>
                    </div>
                  </div>
                ) : pendingAppointmentDraft ? (
                  <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 font-extrabold">
                        <Calendar className="h-4 w-4 text-amber-700" />
                        <span>
                          Menyiapkan Kunjungan Baru dari Jadwal — Tanggal{' '}
                          {formatShortDateId(pendingAppointmentDraft.encounterDate)} — Keluhan:{' '}
                          {pendingAppointmentDraft.complaint || 'Siap diisi pada Langkah 1'}
                        </span>
                        {pendingAppointmentDraft.isUrgent && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-200 px-2 py-0.5 text-[10px] font-extrabold text-amber-950">
                            <Zap className="h-2.5 w-2.5" />
                            <span>URGENT</span>
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-amber-900">
                        Profil master permanen (riwayat/obat/VAKOG) tetap terisi otomatis, sementara
                        keluhan kunjungan ini dimulai bersih tanpa menyalin keluhan lama.
                      </p>
                    </div>
                  </div>
                ) : null}

                {/* Previous Visit Summary Card (shown automatically on Visit >= 2) */}
                {previousEncounter && (
                  <div
                    className={`rounded-2xl border p-4 flex items-start gap-3 text-xs ${
                      isHipno
                        ? 'border-indigo-200 bg-indigo-50/50 text-indigo-950'
                        : 'border-emerald-200 bg-emerald-50/50 text-emerald-950'
                    }`}
                  >
                    <History
                      className={`h-4 w-4 shrink-0 mt-0.5 ${
                        isHipno ? 'text-indigo-700' : 'text-emerald-700'
                      }`}
                    />
                    <div className="space-y-0.5">
                      <div className="font-extrabold">
                        Ringkasan Sesi Sebelumnya — Sesi ke-{previousEncounter.visit_number} (
                        {formatShortDateId(
                          previousEncounter.encounter_date || previousEncounter.created_at
                        )}
                        ) — {getEncounterComplaintSummary(domain, previousEncounter)}:
                      </div>
                      <p className="leading-relaxed opacity-90">
                        {formatEncounterSummaryLine(domain, previousEncounter)}
                      </p>
                    </div>
                  </div>
                )}

                {/* 4-Step Isolated Clinic Stepper */}
                {isHipno ? (
                  <HypnoAssessmentStepper
                    key={
                      activeEncounter
                        ? activeEncounter.id
                        : pendingAppointmentDraft?.appointmentId || 'new-hp'
                    }
                    initialData={
                      activeEncounter
                        ? {
                            client_intake_json: activeEncounter.client_intake_json,
                            mind_profile_json: activeEncounter.mind_profile_json,
                            safety_screening_json: activeEncounter.safety_screening_json,
                          }
                        : null
                    }
                    appointmentPrefill={
                      !activeEncounter && pendingAppointmentDraft
                        ? {
                            complaint: pendingAppointmentDraft.complaint,
                            complaintMode: pendingAppointmentDraft.complaintMode,
                          }
                        : null
                    }
                    masterProfilePrefill={{
                      vakog_dominant: patient.vakog_dominant,
                      safe_place_description: patient.safe_place_description,
                      value_preference: patient.value_preference,
                      psychiatric_meds_notes: patient.psychiatric_meds_notes,
                    }}
                    isLocked={isEncounterLocked}
                    isSaving={isSavingEncounter}
                    onSaveDraft={handleSaveStepperDraft}
                    onSaveAndAnalyze={handleSaveAndContinueToAi}
                  />
                ) : (
                  <TotokAssessmentStepper
                    key={
                      activeEncounter
                        ? activeEncounter.id
                        : pendingAppointmentDraft?.appointmentId || 'new-ts'
                    }
                    initialData={
                      activeEncounter
                        ? {
                            subjective_json: activeEncounter.subjective_json,
                            objective_json: activeEncounter.objective_json,
                            safety_screening_json: activeEncounter.safety_screening_json,
                            lifestyle_json: activeEncounter.lifestyle_json,
                          }
                        : null
                    }
                    appointmentPrefill={
                      !activeEncounter && pendingAppointmentDraft
                        ? {
                            complaint: pendingAppointmentDraft.complaint,
                            complaintMode: pendingAppointmentDraft.complaintMode,
                          }
                        : null
                    }
                    masterProfilePrefill={{
                      occupation_posture: patient.occupation_posture,
                      allergies_json: patient.allergies_json,
                      medical_history_json: patient.medical_history_json,
                      active_medications_json: patient.active_medications_json,
                    }}
                    isLocked={isEncounterLocked}
                    isSaving={isSavingEncounter}
                    onSaveDraft={handleSaveStepperDraft}
                    onSaveAndAnalyze={handleSaveAndContinueToAi}
                  />
                )}

                {/* Staged AI Pipeline 2-Stage Viewer (Kokpit Praktisi, Skrip CHt & Peta Harta Karun 21 Hari) */}
                {activeEncounter && (
                  <div id="v3-staged-ai-section" className="scroll-mt-24">
                    {isHipno ? (
                      <HypnoProtocolViewer
                        patientId={patient.id}
                        encounterId={activeEncounter.id}
                        stage1={
                          activeEncounter.ai_formulation_json?.formulation_4p
                            ? activeEncounter.ai_formulation_json
                            : null
                        }
                        stage2={
                          activeEncounter.ai_script_protocol_json?.practitioner_cockpit
                            ? activeEncounter.ai_script_protocol_json
                            : null
                        }
                        patientWa={patient.wa_number || ''}
                        isLocked={isEncounterLocked}
                        runningStage={aiRunningStage}
                        errorState={aiErrorState}
                        onRunFullPipeline={() => runStagedAiPipeline(activeEncounter.id, 1)}
                        onRegenerateStage2={() => runStagedAiPipeline(activeEncounter.id, 2)}
                        onRetryFailedStage={(st) => runStagedAiPipeline(activeEncounter.id, st)}
                      />
                    ) : (
                      <TotokProtocolViewer
                        patientId={patient.id}
                        encounterId={activeEncounter.id}
                        stage1={
                          activeEncounter.ai_reasoning_json?.primary_hypothesis
                            ? activeEncounter.ai_reasoning_json
                            : null
                        }
                        stage2={
                          activeEncounter.ai_protocol_json?.practitioner_cockpit
                            ? activeEncounter.ai_protocol_json
                            : null
                        }
                        patientWa={patient.wa_number || ''}
                        isLocked={isEncounterLocked}
                        runningStage={aiRunningStage}
                        errorState={aiErrorState}
                        onRunFullPipeline={() => runStagedAiPipeline(activeEncounter.id, 1)}
                        onRegenerateStage2={() => runStagedAiPipeline(activeEncounter.id, 2)}
                        onRetryFailedStage={(st) => runStagedAiPipeline(activeEncounter.id, st)}
                      />
                    )}
                  </div>
                )}

                {/* Post-Session Evaluation & Lock Card (DRAFT -> SIGNED_LOCKED) */}
                {activeEncounter && (
                  <div
                    className={`rounded-2xl border bg-white p-5 shadow-xs space-y-4 ${
                      isEncounterLocked
                        ? 'border-emerald-300 bg-emerald-50/30'
                        : isHipno
                        ? 'border-indigo-200'
                        : 'border-emerald-200'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-extrabold text-gray-900 flex items-center gap-2">
                          {isEncounterLocked ? (
                            <Lock className="h-4 w-4 text-emerald-700" />
                          ) : (
                            <CheckCircle2
                              className={`h-4 w-4 ${
                                isHipno ? 'text-indigo-700' : 'text-emerald-700'
                              }`}
                            />
                          )}
                          <span>
                            Penutupan Sesi ke-{activeEncounter.visit_number} & Kunci Catatan
                          </span>
                        </h3>
                        <p className="text-[11px] text-klinik-muted">
                          {isEncounterLocked
                            ? `Catatan sudah dikunci (SIGNED_LOCKED) pada ${formatWITADateTime(
                                activeEncounter.signed_at || activeEncounter.updated_at
                              )} oleh Ahmad Jawahir Zain, CHt.`
                            : 'Isi evaluasi singkat pasca-sesi lalu kunci agar catatan tidak pernah tertimpa kunjungan berikutnya.'}
                        </p>
                      </div>

                      {isEncounterLocked && (
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-700 px-3 py-1 text-[11px] font-extrabold text-white">
                            <Lock className="h-3 w-3" />
                            <span>Terkunci</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowUnlockModal(true)}
                            className="inline-flex items-center gap-1 rounded-lg border border-gray-300 bg-white px-2.5 py-1 text-[11px] font-bold text-gray-700 hover:bg-gray-50"
                          >
                            <Unlock className="h-3 w-3" />
                            <span>Buka Kunci Revisi</span>
                          </button>
                        </div>
                      )}
                    </div>

                    <fieldset disabled={isEncounterLocked} className="space-y-4 disabled:opacity-90">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-3.5 space-y-2">
                          <div className="flex items-center justify-between">
                            <label className="text-xs font-extrabold text-gray-800">
                              {isHipno
                                ? 'SUDS Pasca-Sesi (0–10)'
                                : 'Skala Nyeri VAS Pasca-Sesi (0–10)'}
                            </label>
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-xs font-black text-white ${
                                isHipno ? 'bg-indigo-700' : 'bg-emerald-700'
                              }`}
                            >
                              {postScore} / 10
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={10}
                            step={1}
                            value={postScore}
                            onChange={(e) => setPostScore(Number(e.target.value))}
                            className="w-full h-2 rounded-lg cursor-pointer accent-emerald-700"
                          />
                        </div>

                        {isHipno && (
                          <div className="space-y-1.5">
                            <label className="block text-xs font-extrabold text-gray-800">
                              Anchor Cue yang Dikunci (untuk dipakai mandiri klien)
                            </label>
                            <input
                              type="text"
                              value={anchorCue}
                              onChange={(e) => setAnchorCue(e.target.value)}
                              placeholder='Contoh: Sentuh dada + tarik napas 4 detik sambil ucap "Tenang & Aman"'
                              className="w-full rounded-xl border border-gray-200 px-3 py-2.5 text-xs focus:border-indigo-600 focus:outline-hidden"
                            />
                          </div>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-xs font-extrabold text-gray-800">
                          {isHipno
                            ? 'Catatan Respons Sesi & Kedalaman Relaksasi Klien'
                            : 'Catatan Titik yang Dieksekusi & Respons Pasien di Meja Terapi'}
                        </label>
                        <textarea
                          rows={3}
                          value={closingNotes}
                          onChange={(e) => setClosingNotes(e.target.value)}
                          placeholder={
                            isHipno
                              ? 'Catat respons klien saat induksi/terapi inti, perubahan ekspresi, dan arahan latihan di rumah...'
                              : 'Catat titik totok saraf yang dieksekusi, respon pelepasan spasme, dan perubahan gerak setelah sesi...'
                          }
                          className="w-full rounded-xl border border-gray-200 p-3 text-xs focus:border-klinik-primary focus:outline-hidden"
                        />
                      </div>

                      {!isEncounterLocked && (
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 space-y-3">
                          <div className="text-[11px] font-extrabold text-emerald-950 uppercase tracking-wide">
                            Otomatisasi Penutupan Sesi 1-Klik (Autopilot)
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-center">
                            <div>
                              <label className="block text-[11px] font-bold text-gray-700 mb-1">
                                Kas Masuk / Pembayaran Diterima (Rp)
                              </label>
                              <input
                                type="number"
                                min={0}
                                step={1000}
                                value={amountPaidIdr}
                                onChange={(e) => setAmountPaidIdr(Math.max(0, Number(e.target.value) || 0))}
                                className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-mono font-bold text-gray-900 focus:border-emerald-600 focus:outline-hidden"
                              />
                              <p className="text-[10px] text-gray-500 mt-0.5">
                                Isi 0 jika sesi ini termasuk paket lunas sebelumnya.
                              </p>
                            </div>
                            <div className="space-y-1.5 text-xs">
                              <label className="flex items-center gap-2 cursor-pointer font-semibold text-gray-800">
                                <input
                                  type="checkbox"
                                  checked={autopilotCompleteAppt}
                                  onChange={(e) => setAutopilotCompleteAppt(e.target.checked)}
                                  className="rounded accent-emerald-700 w-4 h-4"
                                />
                                <span>Tandai jadwal COMPLETED & jadwalkan WA H+3/H+7</span>
                              </label>
                              <label className="flex items-center gap-2 cursor-pointer font-semibold text-gray-800">
                                <input
                                  type="checkbox"
                                  checked={autopilotPublishPortal}
                                  onChange={(e) => setAutopilotPublishPortal(e.target.checked)}
                                  className="rounded accent-emerald-700 w-4 h-4"
                                />
                                <span>Terbitkan Peta Pemulihan 21 Hari ke Portal Pasien</span>
                              </label>
                              <label className="flex items-center gap-2 cursor-pointer font-semibold text-gray-800">
                                <input
                                  type="checkbox"
                                  checked={autopilotSendWa}
                                  onChange={(e) => setAutopilotSendWa(e.target.checked)}
                                  className="rounded accent-emerald-700 w-4 h-4"
                                />
                                <span>Kirim Ringkasan Panduan Rumah via WA otomatis (Bebas Link)</span>
                              </label>
                            </div>
                          </div>
                        </div>
                      )}
                    </fieldset>

                    {signAutopilotOutcome && (
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <div className="font-extrabold">
                            Status Autopilot Penutupan Sesi:
                          </div>
                          <div className="text-[11px] flex flex-wrap gap-2">
                            {signAutopilotOutcome.appointment_completed && (
                              <span>✓ Jadwal COMPLETED (Rp {(signAutopilotOutcome.amount_paid_idr || 0).toLocaleString('id-ID')})</span>
                            )}
                            {signAutopilotOutcome.published_to_portal && (
                              <span>✓ Terbit di Portal Pasien</span>
                            )}
                            {signAutopilotOutcome.wa_summary_sent ? (
                              <span className="font-bold text-emerald-800">✓ Ringkasan WA Terkirim via Fonnte</span>
                            ) : (
                              <span className="font-semibold text-amber-800">
                                ⚠ WA otomatis tertunda ({signAutopilotOutcome.wa_summary_error || 'Fonnte nonaktif'})
                              </span>
                            )}
                          </div>
                        </div>
                        {signAutopilotOutcome.manual_wa_fallback_url && !signAutopilotOutcome.wa_summary_sent && (
                          <a
                            href={signAutopilotOutcome.manual_wa_fallback_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700 shrink-0"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                            <span>Kirim Ringkasan via WA</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    )}

                    {!isEncounterLocked && (
                      <div className="flex justify-end pt-1">
                        <button
                          type="button"
                          onClick={handleSignAndLockEncounter}
                          disabled={isSigning}
                          className={`inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-extrabold text-white shadow-xs transition disabled:opacity-50 ${
                            isHipno
                              ? 'bg-indigo-700 hover:bg-indigo-800'
                              : 'bg-emerald-700 hover:bg-emerald-800'
                          }`}
                        >
                          {isSigning ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Lock className="h-4 w-4" />
                          )}
                          <span>Selesaikan Sesi, Terbitkan Portal & Kunci Catatan</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </main>

      {/* Create New Visit Encounter Modal (Date + Keluhan Baru vs Lanjutan) */}
      {showNewEncounterModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold text-gray-900">
                  Buat Kunjungan Baru — {patient?.full_name}
                </h3>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  Kunjungan lama tetap utuh di Riwayat Kunjungan dan tidak akan tertimpa.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowNewEncounterModal(false)}
                className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-gray-700 mb-1">
                  Tanggal Kunjungan (WITA)
                </label>
                <input
                  type="date"
                  value={newVisitDate}
                  onChange={(e) => setNewVisitDate(e.target.value)}
                  className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs focus:border-klinik-primary focus:outline-hidden"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-gray-700 mb-1">
                  Jam Kunjungan (WITA)
                </label>
                <input
                  type="time"
                  value={newVisitTime}
                  onChange={(e) => setNewVisitTime(e.target.value)}
                  className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs focus:border-klinik-primary focus:outline-hidden"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-bold text-gray-700">
                Jenis Keluhan Kunjungan Ini
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleToggleNewVisitMode('keluhan_baru')}
                  className={`rounded-xl border p-2.5 text-left text-xs transition ${
                    newVisitComplaintMode === 'keluhan_baru'
                      ? isHipno
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-950 font-extrabold'
                        : 'border-emerald-700 bg-emerald-50 text-emerald-950 font-extrabold'
                      : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                  }`}
                >
                  <div>Keluhan Baru / Berbeda</div>
                  <div className="text-[10px] font-normal text-gray-500 mt-0.5">
                    Form keluhan mulai kosong bersih
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleNewVisitMode('lanjutan')}
                  className={`rounded-xl border p-2.5 text-left text-xs transition ${
                    newVisitComplaintMode === 'lanjutan'
                      ? isHipno
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-950 font-extrabold'
                        : 'border-emerald-700 bg-emerald-50 text-emerald-950 font-extrabold'
                      : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                  }`}
                >
                  <div>Lanjutan Sesi Sebelumnya</div>
                  <div className="text-[10px] font-normal text-gray-500 mt-0.5">
                    Melanjutkan evaluasi keluhan lama
                  </div>
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-gray-700 mb-1">
                Judul Keluhan Utama Kunjungan Ini (Opsional)
              </label>
              <input
                type="text"
                value={newVisitChiefComplaint}
                onChange={(e) => setNewVisitChiefComplaint(e.target.value)}
                placeholder={
                  isHipno
                    ? 'Mis. Asam lambung & susah tidur pasca beban kerja'
                    : 'Mis. Pinggang kanan menjalar ke betis'
                }
                className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs focus:border-klinik-primary focus:outline-hidden"
              />
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowNewEncounterModal(false)}
                className="flex-1 rounded-xl bg-gray-100 py-2.5 text-xs font-bold text-gray-700 hover:bg-gray-200"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleCreateNewEncounter}
                disabled={isCreatingEncounter}
                className={`flex-1 rounded-xl py-2.5 text-xs font-extrabold text-white flex items-center justify-center gap-1.5 disabled:opacity-50 ${
                  isHipno
                    ? 'bg-indigo-700 hover:bg-indigo-800'
                    : 'bg-emerald-700 hover:bg-emerald-800'
                }`}
              >
                {isCreatingEncounter ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Plus className="h-3.5 w-3.5" />
                )}
                <span>Buat Kunjungan (Draft)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unlock Reason Modal */}
      {showUnlockModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-6 shadow-2xl space-y-4">
            <h3 className="text-sm font-extrabold text-gray-900">
              Buka Kunci Catatan Sesi ke-{activeEncounter?.visit_number}
            </h3>
            <p className="text-xs text-gray-600 leading-relaxed">
              Demi integritas rekam medis klinis, masukkan alasan revisi (minimal 5 karakter). Jejak
              waktu & alasan pembukaan kunci akan dicatat otomatis pada catatan sesi.
            </p>
            <textarea
              rows={2}
              value={unlockReason}
              onChange={(e) => setUnlockReason(e.target.value)}
              placeholder="Contoh: Koreksi angka tensi sistolik yang keliru ketik."
              className="w-full rounded-xl border border-gray-200 p-2.5 text-xs focus:border-klinik-primary focus:outline-hidden"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowUnlockModal(false)}
                className="flex-1 rounded-xl bg-gray-100 py-2 text-xs font-bold text-gray-700"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleUnlockEncounter}
                disabled={isUnlocking || unlockReason.trim().length < 5}
                className="flex-1 rounded-xl bg-amber-600 py-2 text-xs font-extrabold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {isUnlocking ? 'Membuka...' : 'Konfirmasi Buka Kunci'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Follow-Up Booking Modal */}
      <QuickFollowUpBookingModal
        isOpen={isFollowUpOpen}
        activeWorkspace={domain}
        preselectedPatient={preselectedFollowUp}
        defaultDaysAhead={4}
        onClose={() => setIsFollowUpOpen(false)}
        onSuccess={() => {
          fetchPatientEmr(activeEncounterId);
        }}
      />
    </div>
  );
}
