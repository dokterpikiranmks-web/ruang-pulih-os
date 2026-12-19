'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Calendar,
  Users,
  DollarSign,
  Cpu,
  CheckCircle,
  XCircle,
  LogOut,
  ChevronRight,
  Loader2,
  Clock,
  Sparkles,
  AlertTriangle,
  MessageSquare,
  Copy,
  ExternalLink,
  Check,
  Plus,
  Pencil,
  Bot,
  BellRing,
  RefreshCw,
  Send,
  CalendarPlus,
  Activity,
  Brain,
  CalendarDays,
  Database,
  Zap,
  Trash2,
  ChevronDown,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { formatWITADateTime, formatWITATime, getWITAParts } from '@/lib/utils/timezone';
import { getTrafficSourceBadge } from '@/lib/utils/utm';
import { parseAppointmentServiceMeta } from '@/lib/utils/service-meta';
import { resolveClinicDomain, type ClinicDomain } from '@/lib/clinic/dual-clinic';
import { isUrgentAppointmentNotes } from '@/lib/appointments/urgent-override';
import {
  computeAppointmentVisitSequenceMap,
  extractCleanComplaint,
  parseSessionPackageTag,
} from '@/lib/appointments/repeat-booking';
import {
  buildManualHMinus2hWaUrl,
  buildManualPostTherapyWaUrl,
} from '@/lib/wa/reminders';
import { CLINIC_WA_DISPLAY } from '@/lib/config/clinic';
import ManualBookingModal from '@/components/admin/ManualBookingModal';
import EditAppointmentModal from '@/components/admin/EditAppointmentModal';
import QuickFollowUpBookingModal, {
  type PreselectedRepeatPatient,
} from '@/components/admin/QuickFollowUpBookingModal';
import WaBotControlPanel from '@/components/admin/WaBotControlPanel';
import ClinicPatientDirectory from '@/components/admin/ClinicPatientDirectory';
import DatabaseCleanupModal from '@/components/admin/DatabaseCleanupModal';

interface AppointmentRecord {
  id: string;
  patient_id: string;
  slot_start: string;
  slot_end: string;
  package_type: string;
  status: 'BOOKED' | 'CONFIRMED' | 'COMPLETED' | 'NO_SHOW' | 'RESCHEDULED' | 'CANCELLED';
  amount_paid_idr: number;
  notes: string | null;
  utm_source?: string | null;
  utm_medium?: string | null;
  utm_campaign?: string | null;
  utm_content?: string | null;
  fbclid?: string | null;
  patients: {
    id: string;
    full_name: string;
    whatsapp: string;
    age?: number | null;
    address?: string | null;
    magic_token: string;
    pin_last4?: string;
  };
}

interface BookingTicketStatus {
  status: 'PENDING' | 'SENT' | 'FAILED' | 'CANCELLED';
  last_error: string | null;
  sent_at: string | null;
}

interface FonnteHealthStatus {
  ok: boolean;
  status: 'CONNECTED' | 'DISCONNECTED' | 'TOKEN_ERROR' | 'MOCK' | 'ERROR';
  device?: string;
  device_masked?: string;
  package?: string;
  quota?: string | number;
  reason?: string;
}

interface AdaptationAlertRecord {
  id: string;
  patient_id: string;
  pain_score: number;
  ai_adaptation_alert: string;
  logged_at: string;
  patients: {
    full_name: string;
    whatsapp: string;
  };
}

interface InternalReviewRecord {
  id: string;
  rating: number;
  feedback_text: string | null;
  created_at: string;
  patients: {
    full_name: string;
    whatsapp: string;
  };
}

interface FailedWaRecord {
  id: string;
  trigger_type: string;
  message_body: string;
  last_error: string | null;
  scheduled_for: string;
  retry_count: number;
  patients: {
    full_name: string;
    whatsapp: string;
  };
}

export default function AdminDashboardPage() {
  const router = useRouter();
  const [appointments, setAppointments] = useState<AppointmentRecord[]>([]);
  const [adaptationAlerts, setAdaptationAlerts] = useState<AdaptationAlertRecord[]>([]);
  const [internalReviews, setInternalReviews] = useState<InternalReviewRecord[]>([]);
  const [failedWaQueue, setFailedWaQueue] = useState<FailedWaRecord[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [activeWorkspace, setActiveWorkspace] = useState<'totok_saraf' | 'hipnoterapi' | 'all_today'>('totok_saraf');
  const [lastClinicDomain, setLastClinicDomain] = useState<ClinicDomain>('totok_saraf');
  const [activeTab, setActiveTab] = useState<'APPOINTMENTS' | 'DIRECTORY' | 'WA_BOT'>('APPOINTMENTS');
  const [v3MigrationRequired, setV3MigrationRequired] = useState(false);

  // Global AI cost state (KPIs for appointments are computed dynamically per activeWorkspace)
  const [aiCostIdr, setAiCostIdr] = useState(0);

  const [activeModalAppt, setActiveModalAppt] = useState<AppointmentRecord | null>(null);
  const [modalAmountPaid, setModalAmountPaid] = useState<number>(150000);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

  // Manual booking, urgent booking, follow-up booking, and edit modals
  const [isManualBookingOpen, setIsManualBookingOpen] = useState(false);
  const [manualBookingUrgentDefault, setManualBookingUrgentDefault] = useState(false);
  const [editingAppointment, setEditingAppointment] = useState<AppointmentRecord | null>(null);
  const [followUpPatient, setFollowUpPatient] = useState<PreselectedRepeatPatient | null>(null);
  const [isCleanupModalOpen, setIsCleanupModalOpen] = useState(false);
  const [showSystemMonitor, setShowSystemMonitor] = useState(false);
  const [queueScope, setQueueScope] = useState<'TODAY_UPCOMING' | 'ALL'>('TODAY_UPCOMING');

  // WA Reminder Queue Status & Manual Trigger
  const [waQueueStatus, setWaQueueStatus] = useState<{
    pending_total: number;
    pending_reminders_today_tomorrow: number;
    pending_h_minus_1: number;
    pending_h_minus_2h: number;
    pending_error_count: number;
    sent_24h_count: number;
    missing_reminders_count: number;
  } | null>(null);
  const [isCheckingWaQueue, setIsCheckingWaQueue] = useState(false);
  const [waCheckResultMsg, setWaCheckResultMsg] = useState<string | null>(null);
  const [fonnteHealth, setFonnteHealth] = useState<FonnteHealthStatus | null>(null);
  const [bookingTicketMap, setBookingTicketMap] = useState<Record<string, BookingTicketStatus>>({});
  const [completedAssessmentPatients, setCompletedAssessmentPatients] = useState<Record<string, boolean>>({});
  const [resendingApptId, setResendingApptId] = useState<string | null>(null);
  const [resendFeedback, setResendFeedback] = useState<{
    appointmentId: string;
    sent: boolean;
    message: string;
    manualUrl?: string;
  } | null>(null);

  const fetchDashboardData = useCallback(async () => {
    setIsLoading(true);
    const supabase = createClient();

    try {
      // 1. Fetch appointments with patient details and UTM attribution
      const { data: apptData, error } = await supabase
        .from('appointments')
        .select('id, patient_id, slot_start, slot_end, package_type, status, amount_paid_idr, notes, utm_source, utm_medium, utm_campaign, utm_content, fbclid, patients(id, full_name, whatsapp, age, address, magic_token, pin_last4)')
        .order('slot_start', { ascending: false });

      if (error) throw error;

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const list = (apptData || []) as any[];
      setAppointments(list);

      // 2. Fetch AI usage logs sum
      const { data: aiLogs } = await supabase
        .from('ai_usage_logs')
        .select('cost_idr');

      let totalAiCost = 0;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ((aiLogs as any[]) || []).forEach((log: any) => {
        totalAiCost += Number(log.cost_idr) || 0;
      });

      setAiCostIdr(Math.round(totalAiCost * 100) / 100);

      // 2b. Silently check V3 dual-clinic migration status (non-blocking, zero 500 error)
      fetch('/api/admin/clinic/patients?domain=totok_saraf', { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((d) => {
          if (d && typeof d.migration_required === 'boolean') {
            setV3MigrationRequired(d.migration_required);
          }
        })
        .catch(() => {});

      // 3. Fetch adaptation alerts (Agent 7)
      const { data: alertData } = await supabase
        .from('progress_logs')
        .select('id, patient_id, pain_score, ai_adaptation_alert, logged_at, patients(full_name, whatsapp)')
        .not('ai_adaptation_alert', 'is', null)
        .order('logged_at', { ascending: false })
        .limit(10);
      setAdaptationAlerts((alertData || []) as any[]);

      // 4. Fetch internal reviews (stars 1-3 strictly)
      const { data: revData } = await supabase
        .from('patient_reviews')
        .select('id, rating, feedback_text, created_at, patients(full_name, whatsapp)')
        .lte('rating', 3)
        .order('created_at', { ascending: false })
        .limit(10);
      setInternalReviews((revData || []) as any[]);

      // 5. Fetch failed or retrying WA queue items
      const { data: failData } = await supabase
        .from('wa_queue')
        .select('id, trigger_type, message_body, last_error, scheduled_for, retry_count, status, patients(full_name, whatsapp)')
        .or('status.eq.FAILED,and(status.eq.PENDING,retry_count.gt.0)')
        .order('scheduled_for', { ascending: false })
        .limit(10);
      setFailedWaQueue((failData || []) as any[]);

      // 6. Fetch live WA reminder queue status, Fonnte device health, V3 EMR completion, & BOOKING tickets
      try {
        const apptIds = list.map((a) => a.id).slice(0, 50);
        const patientIds = Array.from(new Set(list.map((a) => a.patient_id).filter(Boolean))).slice(0, 80);
        const [qRes, hRes, v3MetaRes, bookingQRes, intakeDoneRes, protocolDoneRes] = await Promise.all([
          fetch('/api/admin/wa-queue/status', { cache: 'no-store' }),
          fetch('/api/admin/wa-bot/health', { cache: 'no-store' }),
          fetch('/api/admin/dashboard-meta', { cache: 'no-store' }),
          apptIds.length > 0
            ? supabase
                .from('wa_queue')
                .select('appointment_id, status, last_error, sent_at')
                .eq('trigger_type', 'BOOKING')
                .in('appointment_id', apptIds)
                .order('created_at', { ascending: false })
            : Promise.resolve({ data: [] }),
          patientIds.length > 0
            ? supabase
                .from('patient_intakes')
                .select('patient_id, confidence_score')
                .in('patient_id', patientIds)
                .gte('confidence_score', 90)
            : Promise.resolve({ data: [] }),
          patientIds.length > 0
            ? supabase
                .from('clinical_protocols')
                .select('patient_id')
                .in('patient_id', patientIds)
            : Promise.resolve({ data: [] }),
        ]);

        if (qRes.ok) {
          const qData = await qRes.json();
          if (qData.success) {
            setWaQueueStatus(qData);
          }
        }
        if (hRes.ok) {
          const hData = await hRes.json();
          setFonnteHealth(hData);
        }
        const assessedMap: Record<string, boolean> = {};
        if (v3MetaRes.ok) {
          const v3Meta = await v3MetaRes.json();
          for (const legacyId of v3Meta?.assessed_legacy_patient_ids || []) {
            if (legacyId) assessedMap[legacyId] = true;
          }
        }
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const ticketRows = (bookingQRes as any)?.data || [];
        const map: Record<string, BookingTicketStatus> = {};
        for (const row of ticketRows) {
          if (row.appointment_id && !map[row.appointment_id]) {
            map[row.appointment_id] = {
              status: row.status,
              last_error: row.last_error,
              sent_at: row.sent_at,
            };
          }
        }
        setBookingTicketMap(map);

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        for (const row of (intakeDoneRes as any)?.data || []) {
          if (row.patient_id) assessedMap[row.patient_id] = true;
        }
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        for (const row of (protocolDoneRes as any)?.data || []) {
          if (row.patient_id) assessedMap[row.patient_id] = true;
        }
        setCompletedAssessmentPatients(assessedMap);
      } catch (qErr) {
        console.warn('[Admin] Failed to fetch WA queue/health status:', qErr);
      }
    } catch (err) {
      console.warn('[Admin] Failed to fetch data:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const handleRunWaQueueCheck = async () => {
    setIsCheckingWaQueue(true);
    setWaCheckResultMsg(null);
    try {
      const res = await fetch('/api/admin/wa-queue/trigger', {
        method: 'POST',
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal menjalankan pengecekan reminder WA.');
      }
      const backfillInfo = data.backfill?.inserted_rows
        ? ` | Backfill: +${data.backfill.inserted_rows} baris`
        : '';
      setWaCheckResultMsg(
        `Cek selesai — Diproses: ${data.processed_count ?? 0}, Terkirim: ${data.sent_count ?? 0}, Ditunda (belum waktunya): ${data.deferred_count ?? 0}, Dibatalkan: ${data.cancelled_count ?? 0}, Gagal: ${data.failed_count ?? 0}${backfillInfo}`
      );
      await fetchDashboardData();
    } catch (err) {
      setWaCheckResultMsg(`Gagal: ${(err as Error).message}`);
    } finally {
      setIsCheckingWaQueue(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, [fetchDashboardData]);

  const handleResendTicket = async (appointmentId: string) => {
    setResendingApptId(appointmentId);
    setResendFeedback(null);
    try {
      const res = await fetch(`/api/admin/appointments/${appointmentId}/resend-ticket`, {
        method: 'POST',
      });
      const data = await res.json();
      if (data.wa_delivery) {
        setResendFeedback({
          appointmentId,
          sent: Boolean(data.wa_delivery.sent),
          message: data.wa_delivery.sent
            ? 'Tiket WA berhasil dikirim ulang ke pasien via Bot Fonnte.'
            : `Gagal kirim otomatis: ${data.wa_delivery.error_detail || 'Perangkat Fonnte bermasalah'}`,
          manualUrl: data.wa_delivery.manual_wa_fallback_url,
        });
      }
      await fetchDashboardData();
    } catch (err) {
      setResendFeedback({
        appointmentId,
        sent: false,
        message: `Error: ${(err as Error).message}`,
      });
    } finally {
      setResendingApptId(null);
    }
  };

  const handleLogout = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push('/admin/login');
  };

  const handleUpdateStatus = async (
    appointmentId: string,
    newStatus: 'BOOKED' | 'CONFIRMED' | 'COMPLETED' | 'NO_SHOW',
    amountPaid: number = 0
  ) => {
    setIsUpdatingStatus(true);
    try {
      const res = await fetch('/api/admin/appointments/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appointment_id: appointmentId,
          status: newStatus,
          amount_paid_idr: amountPaid,
        }),
      });

      if (!res.ok) throw new Error('Gagal memperbarui status');
      setActiveModalAppt(null);
      fetchDashboardData();
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  // Filtered list & Dual-Clinic Workspace Scoping
  const isEffectiveCancelled = (a: AppointmentRecord) =>
    a.status === 'CANCELLED' ||
    (a.status === 'RESCHEDULED' && Boolean(a.notes?.includes('[DIBATALKAN]')));

  const getAppointmentDomain = (a: AppointmentRecord): ClinicDomain =>
    resolveClinicDomain({
      packageType: a.package_type,
      notes: a.notes,
      slotStart: a.slot_start,
    });

  const todayWitaParts = getWITAParts(new Date());
  const isSameWitaToday = (iso: string) => {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return false;
    const parts = getWITAParts(d);
    return (
      parts.year === todayWitaParts.year &&
      parts.month === todayWitaParts.month &&
      parts.day === todayWitaParts.day
    );
  };

  const tsAppointments = appointments.filter((a) => getAppointmentDomain(a) === 'totok_saraf');
  const hpAppointments = appointments.filter((a) => getAppointmentDomain(a) === 'hipnoterapi');
  const allTodayAppointments = appointments
    .filter((a) => isSameWitaToday(a.slot_start))
    .sort((a, b) => new Date(a.slot_start).getTime() - new Date(b.slot_start).getTime());

  // Detect any cross-service time overlap on today's combined practitioner calendar
  const activeTodayForOverlap = allTodayAppointments.filter(
    (a) => !isEffectiveCancelled(a) && a.status !== 'NO_SHOW'
  );
  const overlappingTodayIds = new Set<string>();
  for (let i = 0; i < activeTodayForOverlap.length; i++) {
    const a = activeTodayForOverlap[i];
    const startA = new Date(a.slot_start).getTime();
    const endA = a.slot_end ? new Date(a.slot_end).getTime() : startA + 60 * 60 * 1000;
    for (let j = i + 1; j < activeTodayForOverlap.length; j++) {
      const b = activeTodayForOverlap[j];
      const startB = new Date(b.slot_start).getTime();
      const endB = b.slot_end ? new Date(b.slot_end).getTime() : startB + 60 * 60 * 1000;
      if (startA < endB && endA > startB) {
        overlappingTodayIds.add(a.id);
        overlappingTodayIds.add(b.id);
      }
    }
  }

  const workspaceAppointments =
    activeWorkspace === 'totok_saraf'
      ? tsAppointments
      : activeWorkspace === 'hipnoterapi'
      ? hpAppointments
      : allTodayAppointments;

  const activeDirectoryDomain: ClinicDomain =
    activeWorkspace === 'hipnoterapi'
      ? 'hipnoterapi'
      : activeWorkspace === 'totok_saraf'
      ? 'totok_saraf'
      : lastClinicDomain;

  const handleSelectWorkspace = (next: 'totok_saraf' | 'hipnoterapi' | 'all_today') => {
    setActiveWorkspace(next);
    if (next === 'totok_saraf' || next === 'hipnoterapi') {
      setLastClinicDomain(next);
    } else if (activeTab === 'DIRECTORY') {
      setActiveTab('APPOINTMENTS');
    }
  };

  // Domain-scoped KPI stats
  const workspaceStats = (() => {
    let todayCount = 0;
    let completedCount = 0;
    let revenueIdr = 0;

    workspaceAppointments.forEach((item) => {
      if (isSameWitaToday(item.slot_start) && !isEffectiveCancelled(item)) {
        todayCount++;
      }
      if (item.status === 'COMPLETED') {
        completedCount++;
        revenueIdr += item.amount_paid_idr || 0;
      }
    });

    return {
      todayCount,
      completedCount,
      revenueIdr,
      aiCostIdr,
    };
  })();

  const tsTodayCount = tsAppointments.filter(
    (a) => isSameWitaToday(a.slot_start) && !isEffectiveCancelled(a)
  ).length;
  const hpTodayCount = hpAppointments.filter(
    (a) => isSameWitaToday(a.slot_start) && !isEffectiveCancelled(a)
  ).length;

  const visitSequenceMap = computeAppointmentVisitSequenceMap(appointments);

  const nowWitaTodayParts = getWITAParts(new Date());
  const todayStartWitaMs = new Date(
    `${nowWitaTodayParts.year}-${String(nowWitaTodayParts.month).padStart(2, '0')}-${String(
      nowWitaTodayParts.day
    ).padStart(2, '0')}T00:00:00+08:00`
  ).getTime();

  const filteredAppointments = workspaceAppointments.filter((a) => {
    if (queueScope === 'TODAY_UPCOMING' && filterStatus === 'ALL') {
      const slotMs = new Date(a.slot_start).getTime();
      const isTodayOrFuture = !isNaN(slotMs) && slotMs >= todayStartWitaMs;
      const isPendingToday = a.status === 'BOOKED' || a.status === 'CONFIRMED';
      if (!isTodayOrFuture && !isPendingToday) return false;
    }
    if (filterStatus === 'ALL') return true;
    if (filterStatus === 'CANCELLED') return isEffectiveCancelled(a);
    return a.status === filterStatus;
  });

  const isHipnoWorkspace = activeWorkspace === 'hipnoterapi';
  const isAllTodayWorkspace = activeWorkspace === 'all_today';

  return (
    <div className="min-h-screen bg-klinik-bg text-klinik-text">
      {/* Top Navigation */}
      <header className="sticky top-0 z-40 border-b border-klinik-border bg-white/95 px-6 py-4 backdrop-blur-xs">
        <div className="mx-auto flex max-w-7xl items-center justify-between">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-xl text-white font-serif font-black shadow-xs transition-colors ${
                isHipnoWorkspace ? 'bg-indigo-700' : 'bg-klinik-primary'
              }`}
            >
              RP
            </div>
            <div>
              <h1 className="text-lg font-bold text-klinik-primary leading-tight">
                Ruang Pulih Makassar
              </h1>
              <p className="text-[11px] text-klinik-muted">
                Ahmad Jawahir Zain, CHt • Dual-Clinic OS V3 (WITA)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setIsCleanupModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-800 hover:bg-rose-100 transition"
              title="Hapus data uji coba, jadwal batal/tidak datang, atau log antrean lama"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Bersihkan DB</span>
            </button>

            <button
              type="button"
              onClick={fetchDashboardData}
              disabled={isLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-klinik-border bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              <Clock className="h-3.5 w-3.5 text-klinik-muted" />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gray-100 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-red-50 hover:text-red-700 transition"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Keluar</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <div className="mx-auto max-w-7xl px-6 py-6 space-y-6">
        {/* Dual-Clinic Workspace Switcher (Emerald Totok Saraf vs Indigo Hipnoterapi + Semua Hari Ini) */}
        <div className="rounded-2xl border border-klinik-border bg-white p-3 shadow-xs">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
            {/* Tab 1: Klinik Totok Saraf (Emerald) */}
            <button
              type="button"
              onClick={() => handleSelectWorkspace('totok_saraf')}
              className={`md:col-span-5 flex items-center justify-between gap-3 rounded-xl border-2 px-4 py-3 text-left transition ${
                activeWorkspace === 'totok_saraf'
                  ? 'border-emerald-600 bg-emerald-600 text-white shadow-sm'
                  : 'border-emerald-100 bg-emerald-50/40 text-emerald-950 hover:border-emerald-300 hover:bg-emerald-50'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                    activeWorkspace === 'totok_saraf'
                      ? 'bg-white/20 text-white'
                      : 'bg-emerald-100 text-emerald-700'
                  }`}
                >
                  <Activity className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-sm font-extrabold">Klinik Totok Saraf</span>
                    <span
                      className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                        activeWorkspace === 'totok_saraf'
                          ? 'bg-emerald-800/70 text-emerald-50'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      RM-TS
                    </span>
                  </div>
                  <p
                    className={`text-[11px] truncate ${
                      activeWorkspace === 'totok_saraf' ? 'text-emerald-100' : 'text-emerald-800/75'
                    }`}
                  >
                    Terapi Somatik, Saraf & Metabolik • {tsAppointments.length} jadwal
                  </p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-lg font-black leading-none">{tsTodayCount}</div>
                <div
                  className={`text-[10px] font-semibold mt-0.5 ${
                    activeWorkspace === 'totok_saraf' ? 'text-emerald-100' : 'text-emerald-700'
                  }`}
                >
                  Hari Ini
                </div>
              </div>
            </button>

            {/* Tab 2: Klinik Hipnoterapi (Indigo / Deep Violet) */}
            <button
              type="button"
              onClick={() => handleSelectWorkspace('hipnoterapi')}
              className={`md:col-span-5 flex items-center justify-between gap-3 rounded-xl border-2 px-4 py-3 text-left transition ${
                activeWorkspace === 'hipnoterapi'
                  ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm'
                  : 'border-indigo-100 bg-indigo-50/40 text-indigo-950 hover:border-indigo-300 hover:bg-indigo-50'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                    activeWorkspace === 'hipnoterapi'
                      ? 'bg-white/20 text-white'
                      : 'bg-indigo-100 text-indigo-700'
                  }`}
                >
                  <Brain className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-sm font-extrabold">Klinik Hipnoterapi</span>
                    <span
                      className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                        activeWorkspace === 'hipnoterapi'
                          ? 'bg-indigo-800/70 text-indigo-50'
                          : 'bg-indigo-100 text-indigo-800'
                      }`}
                    >
                      RM-HP
                    </span>
                  </div>
                  <p
                    className={`text-[11px] truncate ${
                      activeWorkspace === 'hipnoterapi' ? 'text-indigo-100' : 'text-indigo-800/75'
                    }`}
                  >
                    Hipnoterapi Klinis & Konseling (Terisolasi) • {hpAppointments.length} jadwal
                  </p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-lg font-black leading-none">{hpTodayCount}</div>
                <div
                  className={`text-[10px] font-semibold mt-0.5 ${
                    activeWorkspace === 'hipnoterapi' ? 'text-indigo-100' : 'text-indigo-700'
                  }`}
                >
                  Hari Ini
                </div>
              </div>
            </button>

            {/* Compact Option: Semua Hari Ini (Cross-service collision check) */}
            <button
              type="button"
              onClick={() => handleSelectWorkspace('all_today')}
              className={`md:col-span-2 flex md:flex-col items-center justify-between md:justify-center gap-1.5 rounded-xl border-2 px-3 py-2.5 text-center transition ${
                activeWorkspace === 'all_today'
                  ? 'border-slate-800 bg-slate-800 text-white shadow-sm'
                  : 'border-gray-200 bg-gray-50 text-gray-800 hover:border-gray-300 hover:bg-gray-100'
              }`}
              title="Kalender praktisi gabungan hari ini untuk cek jam bentrok lintas layanan"
            >
              <div className="flex items-center gap-1.5">
                <CalendarDays className="h-4 w-4" />
                <span className="text-xs font-extrabold">Semua Hari Ini</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    activeWorkspace === 'all_today'
                      ? 'bg-white/20 text-white'
                      : 'bg-white border border-gray-200 text-gray-700'
                  }`}
                >
                  {tsTodayCount + hpTodayCount} Sesi
                </span>
                {overlappingTodayIds.size > 0 && (
                  <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[9px] font-extrabold text-white">
                    Bentrok!
                  </span>
                )}
              </div>
            </button>
          </div>
        </div>

        {/* V3 SQL Migration Advisory Banner (only shown if 008_dual_clinic_v3.sql hasn't been executed yet) */}
        {v3MigrationRequired && activeTab !== 'DIRECTORY' && (
          <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-950">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              <strong>Info Upgrade V3:</strong> Jalankan migrasi SQL{' '}
              <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono font-bold">
                008_dual_clinic_v3.sql
              </code>{' '}
              di Supabase SQL Editor untuk mengaktifkan penyimpanan tabel terpisah V3 (
              <code className="font-mono">ts_patients</code> /{' '}
              <code className="font-mono">hp_patients</code>) dan rujukan lintas klinik. Seluruh
              layanan eksisting tetap berjalan normal.
            </p>
          </div>
        )}

        {/* Navigation Sub-Tabs */}
        <div className="flex flex-wrap border-b border-gray-200">
          <button
            type="button"
            onClick={() => setActiveTab('APPOINTMENTS')}
            className={`flex items-center gap-2 border-b-2 px-5 py-3 text-xs sm:text-sm font-bold transition ${
              activeTab === 'APPOINTMENTS'
                ? isHipnoWorkspace
                  ? 'border-indigo-600 text-indigo-700'
                  : 'border-klinik-primary text-klinik-primary'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            <Calendar className="h-4 w-4" />
            <span>
              {isAllTodayWorkspace
                ? 'Kalender Hari Ini (Gabungan)'
                : isHipnoWorkspace
                ? 'Jadwal Hipnoterapi'
                : 'Jadwal Totok Saraf'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('DIRECTORY')}
            className={`flex items-center gap-2 border-b-2 px-5 py-3 text-xs sm:text-sm font-bold transition ${
              activeTab === 'DIRECTORY'
                ? activeDirectoryDomain === 'hipnoterapi'
                  ? 'border-indigo-600 text-indigo-700'
                  : 'border-emerald-700 text-emerald-800'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            <Database
              className={`h-4 w-4 ${
                activeDirectoryDomain === 'hipnoterapi' ? 'text-indigo-600' : 'text-emerald-600'
              }`}
            />
            <span>
              Database Pasien ({activeDirectoryDomain === 'hipnoterapi' ? 'RM-HP' : 'RM-TS'})
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('WA_BOT')}
            className={`flex items-center gap-2 border-b-2 px-5 py-3 text-xs sm:text-sm font-bold transition ${
              activeTab === 'WA_BOT'
                ? 'border-klinik-primary text-klinik-primary'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            <Bot className="h-4 w-4 text-emerald-600" />
            <span>AI Bot WA (Resepsionis 24 Jam)</span>
          </button>
        </div>

        {activeTab === 'WA_BOT' ? (
          <WaBotControlPanel />
        ) : activeTab === 'DIRECTORY' ? (
          <ClinicPatientDirectory
            domain={activeDirectoryDomain}
            onScheduleFollowUp={(pt) => setFollowUpPatient(pt)}
            onSwitchWorkspace={(targetDom) => {
              handleSelectWorkspace(targetDom);
              setActiveTab('DIRECTORY');
            }}
            onMigrationStatusChange={(req) => setV3MigrationRequired(req)}
          />
        ) : (
          <div className="space-y-8">
            {/* Overlap Warning Banner on "Semua Hari Ini" view */}
            {isAllTodayWorkspace && overlappingTodayIds.size > 0 && (
              <div className="rounded-2xl border border-red-300 bg-red-50 p-4 flex items-start gap-3 text-xs text-red-950">
                <AlertTriangle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-extrabold">
                    Peringatan Bentrok Jadwal Lintas Layanan Hari Ini!
                  </div>
                  <p className="mt-0.5 text-red-800">
                    Terdeteksi {overlappingTodayIds.size} sesi aktif yang jam pelaksanaannya saling
                    tumpang tindih pada kalender praktisi hari ini. Silakan geser salah satu jadwal
                    melalui tombol <strong>Edit</strong>.
                  </p>
                </div>
              </div>
            )}

            {/* Metric Cards (Scoped strictly to active Workspace) */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div
            className={`rounded-2xl border bg-white p-5 shadow-xs ${
              isHipnoWorkspace ? 'border-indigo-200' : 'border-klinik-border'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-gray-500">
                Jadwal Hari Ini ({isAllTodayWorkspace ? 'Gabungan' : isHipnoWorkspace ? 'Hipnoterapi' : 'Totok Saraf'})
              </span>
              <Calendar
                className={`h-4 w-4 ${isHipnoWorkspace ? 'text-indigo-600' : 'text-klinik-gold'}`}
              />
            </div>
            <div
              className={`mt-2 text-2xl font-black ${
                isHipnoWorkspace ? 'text-indigo-700' : 'text-klinik-primary'
              }`}
            >
              {workspaceStats.todayCount}
            </div>
            <div className="mt-1 text-[11px] text-gray-400">Pasien aktif hari ini (WITA)</div>
          </div>

          <div
            className={`rounded-2xl border bg-white p-5 shadow-xs ${
              isHipnoWorkspace ? 'border-indigo-200' : 'border-klinik-border'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-gray-500">
                Pasien Hadir ({isAllTodayWorkspace ? 'Hari Ini' : isHipnoWorkspace ? 'Hipnoterapi' : 'Totok Saraf'})
              </span>
              <Users
                className={`h-4 w-4 ${isHipnoWorkspace ? 'text-indigo-600' : 'text-emerald-600'}`}
              />
            </div>
            <div
              className={`mt-2 text-2xl font-black ${
                isHipnoWorkspace ? 'text-indigo-700' : 'text-emerald-700'
              }`}
            >
              {workspaceStats.completedCount}
            </div>
            <div className="mt-1 text-[11px] text-gray-400">Total sesi selesai (COMPLETED)</div>
          </div>

          <div
            className={`rounded-2xl border bg-white p-5 shadow-xs ${
              isHipnoWorkspace ? 'border-indigo-200' : 'border-klinik-border'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-gray-500">
                Omzet ({isAllTodayWorkspace ? 'Hari Ini' : isHipnoWorkspace ? 'Hipnoterapi' : 'Totok Saraf'})
              </span>
              <DollarSign
                className={`h-4 w-4 ${isHipnoWorkspace ? 'text-indigo-600' : 'text-klinik-gold'}`}
              />
            </div>
            <div
              className={`mt-2 text-xl font-black ${
                isHipnoWorkspace ? 'text-indigo-700' : 'text-klinik-primary'
              }`}
            >
              Rp {workspaceStats.revenueIdr.toLocaleString('id-ID')}
            </div>
            <div className="mt-1 text-[11px] text-gray-400">Penerimaan kas aktual domain aktif</div>
          </div>

          <div className="rounded-2xl border border-klinik-border bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-gray-500">Biaya Token AI</span>
              <Cpu className="h-4 w-4 text-purple-600" />
            </div>
            <div className="mt-2 text-xl font-black text-purple-700">
              Rp {workspaceStats.aiCostIdr.toLocaleString('id-ID')}
            </div>
            <div className="mt-1 text-[11px] text-gray-400">Pelacak biaya Gemini real-time</div>
          </div>
        </div>

        {/* Collapsible WA Reminder Queue Monitor & Live Fonnte Health Banner */}
        <div className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowSystemMonitor((prev) => !prev)}
              className="flex flex-wrap items-center gap-2 text-left"
            >
              <BellRing className="h-4 w-4 text-emerald-700" />
              <span className="text-xs sm:text-sm font-bold text-klinik-primary">
                Monitor Sistem & Antrean WA
              </span>
              {fonnteHealth && (
                <span
                  className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                    fonnteHealth.status === 'CONNECTED'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-red-600 text-white'
                  }`}
                >
                  Fonnte: {fonnteHealth.status}
                </span>
              )}
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                PENDING: {waQueueStatus?.pending_reminders_today_tomorrow ?? 0}
              </span>
              {(waQueueStatus?.pending_error_count ?? 0) > 0 && (
                <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-800">
                  ⚠ Error: {waQueueStatus?.pending_error_count}
                </span>
              )}
              <ChevronDown
                className={`h-4 w-4 text-gray-400 transition-transform ${
                  showSystemMonitor ? 'rotate-180' : ''
                }`}
              />
            </button>

            <button
              type="button"
              onClick={handleRunWaQueueCheck}
              disabled={isCheckingWaQueue}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white shadow-xs hover:bg-emerald-700 transition disabled:opacity-50 shrink-0"
            >
              {isCheckingWaQueue ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Memeriksa...</span>
                </>
              ) : (
                <>
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Jalankan Cek Reminder Sekarang</span>
                </>
              )}
            </button>
          </div>

          {waCheckResultMsg && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 text-xs font-medium text-emerald-900">
              {waCheckResultMsg}
            </div>
          )}

          {showSystemMonitor && (
            <div className="pt-2 border-t border-emerald-100 space-y-2.5 text-xs">
              {fonnteHealth && (
                <div
                  className={`rounded-xl border px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 ${
                    fonnteHealth.status === 'CONNECTED'
                      ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
                      : 'border-red-300 bg-red-50 text-red-950'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold">
                      Perangkat: {fonnteHealth.device || CLINIC_WA_DISPLAY}
                    </span>
                    {fonnteHealth.package && (
                      <span className="text-[11px] opacity-80">Paket: {fonnteHealth.package}</span>
                    )}
                    {fonnteHealth.reason && (
                      <span className="text-[11px] text-red-800">— {fonnteHealth.reason}</span>
                    )}
                  </div>
                  {fonnteHealth.quota !== undefined && (
                    <span className="text-[11px] font-mono opacity-75">Kuota: {fonnteHealth.quota}</span>
                  )}
                </div>
              )}
              <div className="flex flex-wrap gap-2 text-[11px] text-klinik-muted">
                <span>
                  H-1 PENDING: <strong>{waQueueStatus?.pending_h_minus_1 ?? 0}</strong>
                </span>
                <span>•</span>
                <span>
                  H-2j PENDING: <strong>{waQueueStatus?.pending_h_minus_2h ?? 0}</strong>
                </span>
                <span>•</span>
                <span>
                  Terkirim 24j: <strong>{waQueueStatus?.sent_24h_count ?? 0}</strong>
                </span>
                <span>•</span>
                <span>
                  Total PENDING aktif: <strong>{waQueueStatus?.pending_total ?? 0}</strong>
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Appointments Queue Table */}
        <div
          className={`rounded-2xl border bg-white p-6 shadow-xs space-y-4 ${
            isHipnoWorkspace ? 'border-indigo-200' : 'border-klinik-border'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2
                className={`text-base font-bold ${
                  isHipnoWorkspace ? 'text-indigo-900' : 'text-klinik-primary'
                }`}
              >
                {isAllTodayWorkspace
                  ? 'Kalender Hari Ini — Gabungan Lintas Layanan (Cek Bentrok WITA)'
                  : isHipnoWorkspace
                  ? 'Antrean Klien & Jadwal Klinik Hipnoterapi'
                  : 'Antrean Pasien & Jadwal Klinik Totok Saraf'}
              </h2>
              <p className="text-xs text-klinik-muted">
                {isAllTodayWorkspace
                  ? 'Menampilkan seluruh jadwal aktif hari ini dari Totok Saraf & Hipnoterapi secara berurutan.'
                  : isHipnoWorkspace
                  ? 'Antrean terisolasi khusus layanan Hipnoterapi Klinis & Konseling.'
                  : 'Pilih pasien untuk input data fisik (Lapisan 3) atau jalankan Dewan Pakar AI.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setManualBookingUrgentDefault(false);
                  setIsManualBookingOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-klinik-primary px-3 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-klinik-primaryLight transition"
              >
                <Plus className="h-4 w-4 text-klinik-gold" />
                <span>+ Tambah Jadwal Manual</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setManualBookingUrgentDefault(true);
                  setIsManualBookingOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500 bg-amber-500 px-3 py-1.5 text-xs font-extrabold text-white shadow-xs hover:bg-amber-600 transition"
              >
                <Zap className="h-3.5 w-3.5" />
                <span>+ Pasien Urgent / Di Luar Jadwal</span>
              </button>

              {/* Date Scope + Status Filter pills */}
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <div className="inline-flex rounded-lg bg-gray-100 p-0.5 mr-1">
                  <button
                    type="button"
                    onClick={() => setQueueScope('TODAY_UPCOMING')}
                    className={`rounded-md px-2 py-1 text-[11px] font-bold transition ${
                      queueScope === 'TODAY_UPCOMING'
                        ? 'bg-white text-klinik-primary shadow-2xs'
                        : 'text-gray-500 hover:text-gray-800'
                    }`}
                  >
                    Hari Ini & Aktif
                  </button>
                  <button
                    type="button"
                    onClick={() => setQueueScope('ALL')}
                    className={`rounded-md px-2 py-1 text-[11px] font-bold transition ${
                      queueScope === 'ALL'
                        ? 'bg-white text-klinik-primary shadow-2xs'
                        : 'text-gray-500 hover:text-gray-800'
                    }`}
                  >
                    Semua ({workspaceAppointments.length})
                  </button>
                </div>

                {['ALL', 'CONFIRMED', 'BOOKED', 'COMPLETED', 'NO_SHOW', 'CANCELLED'].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setFilterStatus(st)}
                    className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                      filterStatus === st
                        ? 'bg-klinik-primary text-white'
                        : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {resendFeedback && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                resendFeedback.sent
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-red-200 bg-red-50 text-red-900'
              }`}
            >
              <span className="font-semibold">{resendFeedback.message}</span>
              {resendFeedback.manualUrl && !resendFeedback.sent && (
                <a
                  href={resendFeedback.manualUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700 shrink-0"
                >
                  <span>Kirim Manual via WA</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          )}

          {isLoading ? (
            <div className="py-12 text-center text-sm text-gray-400 flex items-center justify-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-klinik-primary" />
              <span>Memuat data antrean...</span>
            </div>
          ) : filteredAppointments.length === 0 ? (
            <div className="py-12 text-center text-sm text-gray-400">
              Tidak ada reservasi dengan filter "{filterStatus}".
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-gray-100 text-gray-400 uppercase font-semibold text-[11px]">
                    <th className="py-3 px-2.5 whitespace-nowrap">Jam (WITA)</th>
                    <th className="py-3 px-2.5">Nama Pasien</th>
                    <th className="py-3 px-2 whitespace-nowrap">Sumber</th>
                    <th className="py-3 px-2 whitespace-nowrap">WhatsApp</th>
                    <th className="py-3 px-2">Paket</th>
                    <th className="py-3 px-2 whitespace-nowrap">Status</th>
                    <th className="py-3 px-2 whitespace-nowrap">Kas Masuk</th>
                    <th className="py-3 px-2.5 text-right w-[290px]">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 font-medium text-gray-700">
                  {filteredAppointments.map((appt) => {
                    const isCompleted = appt.status === 'COMPLETED';
                    const isNoShow = appt.status === 'NO_SHOW';
                    const serviceMeta = parseAppointmentServiceMeta({
                      package_type: appt.package_type,
                      notes: appt.notes,
                      slot_start: appt.slot_start,
                    });
                    const sourceBadge = getTrafficSourceBadge({
                      utm_campaign: appt.utm_campaign,
                      utm_source: appt.utm_source,
                      utm_content: appt.utm_content,
                      notes: appt.notes,
                    });
                    const visitSeq = visitSequenceMap[appt.id];
                    const sessionPkgMeta = parseSessionPackageTag(appt.notes);
                    const totalActiveVisitsForPatient = visitSeq?.totalVisits ?? 0;
                    const cleanComplaint = extractCleanComplaint({ appointmentNotes: appt.notes });
                    const apptDomain = getAppointmentDomain(appt);
                    const isUrgentAppt = isUrgentAppointmentNotes(appt.notes);
                    const patientDetailHref = `/admin/clinic/${apptDomain}/patients/${appt.patient_id}?appointmentId=${appt.id}`;

                    const isOverlapping = isAllTodayWorkspace && overlappingTodayIds.has(appt.id);

                    return (
                      <tr
                        key={appt.id}
                        className={`align-top ${
                          isOverlapping ? 'bg-red-50/70 hover:bg-red-50' : 'hover:bg-gray-50/50'
                        }`}
                      >
                        <td className="py-3 px-2.5 whitespace-nowrap">
                          <span className="font-bold text-klinik-primary font-mono">
                            {formatWITATime(appt.slot_start)}
                          </span>
                          <span className="block text-[10px] text-gray-400">
                            {new Date(appt.slot_start).toLocaleDateString('id-ID', {
                              day: 'numeric',
                              month: 'short',
                            })}
                          </span>
                          {isOverlapping && (
                            <span className="inline-block mt-1 rounded bg-red-600 px-1.5 py-0.5 text-[9px] font-extrabold text-white">
                              ⚠ Bentrok Jam
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-2.5 font-semibold text-gray-900 min-w-[160px] max-w-[215px]">
                          <Link
                            href={patientDetailHref}
                            className="group inline-flex flex-col items-start gap-1 focus:outline-hidden"
                            title="Buka ruang pemeriksaan & hasil Dewan Pakar AI"
                          >
                            <span className="text-gray-900 group-hover:text-emerald-700 group-hover:underline leading-snug">
                              {appt.patients?.full_name || 'Pasien Anonim'}
                            </span>
                            {completedAssessmentPatients[appt.patient_id] ||
                            (appt.notes && appt.notes.includes('[Intake AI')) ? (
                              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[9px] font-bold text-emerald-800 group-hover:bg-emerald-100 transition">
                                <Check className="h-2.5 w-2.5 text-emerald-600" />
                                <span>Asesmen & AI Lengkap</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 border border-slate-200 px-1.5 py-0.5 text-[9px] font-bold text-slate-700 group-hover:bg-slate-200 transition">
                                <span>Asesmen di Klinik</span>
                              </span>
                            )}
                          </Link>
                          {((visitSeq && visitSeq.visitNumber >= 2) || sessionPkgMeta.isPackageSession || isUrgentAppt) && (
                            <div className="flex flex-wrap items-center gap-1 mt-1">
                              {isUrgentAppt && (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 border border-amber-400 px-2 py-0.5 text-[9px] font-black text-amber-950">
                                  <Zap className="h-2.5 w-2.5 text-amber-700" />
                                  <span>URGENT / DI LUAR JADWAL</span>
                                </span>
                              )}
                              {visitSeq && visitSeq.visitNumber >= 2 && (
                                <span className="inline-flex items-center rounded-full bg-teal-100 border border-teal-300 px-2 py-0.5 text-[9px] font-extrabold text-teal-900">
                                  Sesi ke-{visitSeq.visitNumber}
                                </span>
                              )}
                              {sessionPkgMeta.isPackageSession && (
                                <span className="inline-flex items-center rounded-full bg-purple-100 border border-purple-200 px-1.5 py-0.5 text-[9px] font-bold text-purple-800">
                                  Paket Lunas
                                </span>
                              )}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-2 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-bold ${sourceBadge.bgClass} ${sourceBadge.textClass} ${sourceBadge.borderClass}`}
                          >
                            {sourceBadge.label}
                          </span>
                        </td>

                        <td className="py-3 px-2 font-mono text-gray-600 whitespace-nowrap">
                          <div className="text-[11px]">{appt.patients?.whatsapp || '-'}</div>
                          {(() => {
                            const ticketSt = bookingTicketMap[appt.id];
                            if (!ticketSt) return null;
                            if (ticketSt.status === 'SENT') {
                              return (
                                <span className="inline-flex items-center gap-1 mt-1 rounded-md bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[9px] font-sans font-bold text-emerald-800">
                                  ✓ Tiket WA Terkirim
                                </span>
                              );
                            }
                            if (ticketSt.status === 'FAILED') {
                              return (
                                <span
                                  title={ticketSt.last_error || 'Gagal kirim tiket'}
                                  className="inline-flex items-center gap-1 mt-1 rounded-md bg-red-50 border border-red-200 px-1.5 py-0.5 text-[9px] font-sans font-bold text-red-800"
                                >
                                  ✖ Tiket WA Gagal
                                </span>
                              );
                            }
                            if (ticketSt.status === 'PENDING') {
                              return (
                                <span
                                  title={ticketSt.last_error || 'Menunggu antrean'}
                                  className="inline-flex items-center gap-1 mt-1 rounded-md bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[9px] font-sans font-bold text-amber-800"
                                >
                                  ⏳ Tiket Tertunda
                                </span>
                              );
                            }
                            return null;
                          })()}
                        </td>

                        <td className="py-3 px-2 max-w-[155px]">
                          <div className="flex flex-wrap items-center gap-1">
                            <span
                              className={`inline-block rounded-md px-2 py-0.5 text-[10px] font-bold leading-tight ${
                                serviceMeta.category === 'HIPNOTERAPI'
                                  ? 'bg-indigo-50 text-indigo-800 border border-indigo-200'
                                  : appt.package_type === 'PACKAGE_3X_400K'
                                  ? 'bg-purple-50 text-purple-800 border border-purple-200'
                                  : 'bg-gray-100 text-gray-700 border border-gray-200'
                              }`}
                            >
                              {serviceMeta.shortLabel}
                            </span>
                            {serviceMeta.format === 'ONLINE' && (
                              <span className="inline-block rounded-md bg-sky-50 border border-sky-200 px-1.5 py-0.5 text-[9px] font-bold text-sky-800">
                                Online
                              </span>
                            )}
                            {serviceMeta.format === 'HOMECARE' && (
                              <span className="inline-block rounded-md bg-orange-50 border border-orange-300 px-1.5 py-0.5 text-[9px] font-extrabold text-orange-800">
                                🏠 Homecare
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-3 px-2 whitespace-nowrap">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              appt.status === 'COMPLETED'
                                ? 'bg-emerald-100 text-emerald-800'
                                : appt.status === 'CONFIRMED'
                                ? 'bg-blue-100 text-blue-800'
                                : appt.status === 'NO_SHOW'
                                ? 'bg-red-100 text-red-800'
                                : isEffectiveCancelled(appt)
                                ? 'bg-gray-100 text-gray-600 line-through'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {isEffectiveCancelled(appt) ? 'CANCELLED' : appt.status}
                          </span>
                        </td>

                        <td className="py-3 px-2 font-mono font-bold whitespace-nowrap text-[11px]">
                          {appt.amount_paid_idr > 0 ? (
                            <span className="text-emerald-700">
                              Rp {appt.amount_paid_idr.toLocaleString('id-ID')}
                            </span>
                          ) : (
                            <span className="text-gray-400">Belum bayar</span>
                          )}
                        </td>

                        <td className="py-3 px-2.5 text-right w-[290px] min-w-[260px]">
                          <div className="flex flex-col items-end gap-1.5">
                            {/* Row 1: Primary Clinical AI Action — ALWAYS topmost & visible for ALL statuses */}
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              <Link
                                href={patientDetailHref}
                                className={`inline-flex items-center gap-1 rounded-lg px-3 py-1 text-[11px] font-extrabold text-white shadow-2xs transition ${
                                  apptDomain === 'hipnoterapi'
                                    ? 'bg-indigo-700 hover:bg-indigo-800'
                                    : 'bg-emerald-700 hover:bg-emerald-800'
                                }`}
                              >
                                <Sparkles className="h-3 w-3 text-klinik-gold" />
                                <span>Periksa (AI)</span>
                                <ChevronRight className="h-3 w-3" />
                              </Link>

                              {!isCompleted && !isNoShow && !isEffectiveCancelled(appt) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveModalAppt(appt);
                                    setModalAmountPaid(serviceMeta.priceIdr);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 transition"
                                >
                                  <CheckCircle className="h-3 w-3" />
                                  <span>Selesai</span>
                                </button>
                              )}

                              {appt.patients?.id && appt.patients?.whatsapp && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setFollowUpPatient({
                                      id: appt.patients.id,
                                      full_name: appt.patients.full_name,
                                      wa_number: appt.patients.whatsapp,
                                      age: appt.patients.age ?? null,
                                      address: appt.patients.address ?? null,
                                      visit_count: totalActiveVisitsForPatient,
                                      last_service_type: serviceMeta.serviceKey,
                                      last_session_format: serviceMeta.format,
                                      last_complaint: cleanComplaint,
                                      last_visit_date: appt.slot_start,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg border border-teal-300 bg-teal-50 px-2 py-1 text-[11px] font-bold text-teal-800 hover:bg-teal-100 transition"
                                  title="Buat jadwal sesi berikutnya untuk pasien ini dalam 5 detik tanpa ketik ulang"
                                >
                                  <CalendarPlus className="h-3 w-3" />
                                  <span>+ Sesi Lagi</span>
                                </button>
                              )}
                            </div>

                            {/* Row 2: Operational & WA Quick Actions (wrapped cleanly, zero overflow) */}
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              {/* 1-Click Manual WA H-2J Reminder (CONFIRMED / BOOKED) */}
                              {(appt.status === 'CONFIRMED' || appt.status === 'BOOKED') &&
                                appt.patients?.whatsapp && (
                                  <a
                                    href={buildManualHMinus2hWaUrl({
                                      whatsapp: appt.patients.whatsapp,
                                      fullName: appt.patients.full_name || 'Bapak/Ibu',
                                      slotStart: appt.slot_start,
                                      serviceCategory: serviceMeta.category,
                                      sessionFormat: serviceMeta.format,
                                    })}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 hover:bg-emerald-100 transition"
                                    title="Buka WhatsApp dengan teks pengingat H-2 jam siap kirim"
                                  >
                                    <MessageSquare className="h-3 w-3" />
                                    <span>WA H-2J</span>
                                  </a>
                                )}

                              {/* 1-Click Manual WA Post-Therapy Follow-Up (+3h) (COMPLETED) */}
                              {isCompleted && appt.patients?.whatsapp && (
                                <a
                                  href={buildManualPostTherapyWaUrl({
                                    whatsapp: appt.patients.whatsapp,
                                    fullName: appt.patients.full_name || 'Bapak/Ibu',
                                    serviceCategory: serviceMeta.category,
                                    sessionFormat: serviceMeta.format,
                                  })}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-800 hover:bg-teal-100 transition"
                                  title="Buka WhatsApp dengan teks follow-up pasca terapi siap kirim"
                                >
                                  <MessageSquare className="h-3 w-3" />
                                  <span>WA Pasca Terapi</span>
                                </a>
                              )}

                              {/* Resend Digital Ticket via Bot */}
                              {!isEffectiveCancelled(appt) && appt.patients?.whatsapp && (
                                <button
                                  type="button"
                                  disabled={resendingApptId === appt.id}
                                  onClick={() => handleResendTicket(appt.id)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-800 hover:bg-blue-100 transition disabled:opacity-50"
                                  title="Kirim ulang tiket digital ke WA pasien via Bot Fonnte"
                                >
                                  {resendingApptId === appt.id ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <Send className="h-3 w-3" />
                                  )}
                                  <span>Kirim Tiket</span>
                                </button>
                              )}

                              {/* Edit / Reschedule Button */}
                              <button
                                type="button"
                                onClick={() => setEditingAppointment(appt)}
                                className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-gray-700 hover:bg-gray-50 transition"
                                title="Edit atau geser jadwal"
                              >
                                <Pencil className="h-3 w-3 text-gray-500" />
                                <span>Edit</span>
                              </button>

                              {/* No-Show Button (Active appointments only) */}
                              {!isCompleted && !isNoShow && !isEffectiveCancelled(appt) && (
                                <button
                                  type="button"
                                  onClick={() => handleUpdateStatus(appt.id, 'NO_SHOW')}
                                  className="inline-flex items-center gap-1 rounded-lg bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-700 hover:bg-red-200 transition"
                                >
                                  <XCircle className="h-3 w-3" />
                                  <span>No-Show</span>
                                </button>
                              )}
                            </div>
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

        {/* Section: Adaptation Alerts (Agent 7) */}
        {adaptationAlerts.length > 0 && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-6 shadow-xs space-y-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-600" />
              <h2 className="text-base font-bold text-amber-950">
                Peringatan Adaptasi Pasien (Agent 7 Monitor)
              </h2>
              <span className="text-xs bg-amber-200 text-amber-900 font-bold px-2 py-0.5 rounded-full">
                {adaptationAlerts.length} Pasien Butuh Perhatian
              </span>
            </div>
            <p className="text-xs text-amber-800">
              Pasien berikut terdeteksi memiliki nyeri stagnan/meningkat setelah terapi atau melaporkan skala nyeri tinggi (≥ 8/10).
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              {adaptationAlerts.map((alert) => (
                <div
                  key={alert.id}
                  className="bg-white border border-amber-200 rounded-xl p-4 shadow-xs space-y-2"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-klinik-primary">
                      {alert.patients?.full_name || 'Pasien'}
                    </span>
                    <span className="bg-red-100 text-red-700 font-bold px-2 py-0.5 rounded-md text-[10px]">
                      Nyeri: {alert.pain_score} / 10
                    </span>
                  </div>
                  <p className="text-xs text-gray-700 leading-relaxed">
                    {alert.ai_adaptation_alert}
                  </p>
                  <div className="flex items-center justify-between pt-2 border-t border-gray-100 text-[11px]">
                    <span className="text-gray-400">
                      {formatWITADateTime(alert.logged_at)}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const matched = appointments.find((a) => a.patient_id === alert.patient_id);
                        const dom = matched ? getAppointmentDomain(matched) : activeDirectoryDomain;
                        router.push(`/admin/clinic/${dom}/patients/${alert.patient_id}`);
                      }}
                      className="text-klinik-primary font-bold hover:underline inline-flex items-center gap-1"
                    >
                      <span>Buka Rekam Medis V3</span>
                      <ChevronRight className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Section: Internal Reviews (Stars 1-3) */}
        {internalReviews.length > 0 && (
          <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-xs space-y-3">
            <div className="flex items-center gap-2">
              <MessageSquare className="h-5 w-5 text-klinik-gold" />
              <h2 className="text-base font-bold text-klinik-primary">
                Masukan & Evaluasi Internal Pasien (Ulasan Bintang 1–3)
              </h2>
            </div>
            <p className="text-xs text-klinik-muted">
              Ulasan dengan rating di bawah bintang 4 ditahan secara internal (tidak diarahkan ke Google Maps) agar dapat ditindaklanjuti secara personal oleh tim klinik.
            </p>

            <div className="space-y-2.5 pt-1">
              {internalReviews.map((rev) => (
                <div
                  key={rev.id}
                  className="bg-gray-50 border border-gray-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 font-bold text-gray-800">
                      <span>{rev.patients?.full_name || 'Pasien'}</span>
                      <span className="bg-amber-100 text-amber-800 px-2 py-0.5 rounded-md text-[10px]">
                        ★ {rev.rating} / 5
                      </span>
                    </div>
                    <p className="text-gray-600 italic">
                      "{rev.feedback_text || 'Tidak ada catatan tertulis.'}"
                    </p>
                    <p className="text-[10px] text-gray-400">
                      {formatWITADateTime(rev.created_at)}
                    </p>
                  </div>

                  {rev.patients?.whatsapp && (
                    <a
                      href={`https://wa.me/${rev.patients.whatsapp}?text=Halo%20Bapak%2FIbu%20${encodeURIComponent(
                        rev.patients.full_name || ''
                      )}%2C%20kami%20dari%20Ruang%20Pulih%20Makassar%20menerima%20masukan%20Anda...`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-xs shrink-0"
                    >
                      <span>Hubungi Pasien (WA)</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Section: Failed WA Queue Messages */}
        {failedWaQueue.length > 0 && (
          <div className="rounded-2xl border border-red-200 bg-red-50/50 p-6 shadow-xs space-y-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-red-600" />
              <h2 className="text-base font-bold text-red-950">
                Pesan WhatsApp Gagal Kirim (FAILED)
              </h2>
              <span className="text-xs bg-red-200 text-red-900 font-bold px-2 py-0.5 rounded-full">
                {failedWaQueue.length} Pesan
              </span>
            </div>
            <p className="text-xs text-red-800">
              Pesan berikut gagal dikirimkan secara otomatis setelah 3x percobaan (misal nomor tidak terdaftar atau token habis). Anda dapat menyalin teks dan mengirimkannya manual via WhatsApp.
            </p>

            <div className="space-y-3 pt-1">
              {failedWaQueue.map((item) => (
                <div
                  key={item.id}
                  className="bg-white border border-red-200 rounded-xl p-4 shadow-xs space-y-2 text-xs"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-gray-900">
                        {item.patients?.full_name || 'Pasien'} ({item.patients?.whatsapp || '-'})
                      </span>
                      <span className="ml-2 bg-gray-100 text-gray-700 px-2 py-0.5 rounded text-[10px] uppercase font-mono">
                        {item.trigger_type}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(item.message_body);
                          setCopiedId(item.id);
                          setTimeout(() => setCopiedId(null), 2000);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-lg text-xs"
                      >
                        {copiedId === item.id ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                            <span className="text-emerald-700">Tersalin!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Salin Pesan</span>
                          </>
                        )}
                      </button>

                      {item.patients?.whatsapp && (
                        <a
                          href={`https://wa.me/${item.patients.whatsapp}?text=${encodeURIComponent(
                            item.message_body
                          )}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-xs"
                        >
                          <span>Kirim Manual (WA)</span>
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="bg-gray-50 p-2.5 rounded-lg border border-gray-100 text-gray-700 font-mono text-[11px] whitespace-pre-wrap max-h-24 overflow-y-auto">
                    {item.message_body}
                  </div>

                  {item.last_error && (
                    <p className="text-[10px] text-red-600">
                      Error: {item.last_error}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
          </div>
        )}
      </div>

      {/* Completion Modal */}
      {activeModalAppt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl border border-klinik-border bg-white p-6 shadow-xl space-y-4">
            <h3 className="text-base font-bold text-klinik-primary">
              Konfirmasi Selesai Terapi
            </h3>
            <p className="text-xs text-klinik-muted">
              Pasien: <strong>{activeModalAppt.patients?.full_name}</strong>
              <br />
              Mengubah status ke <strong>COMPLETED</strong> akan otomatis menjadwalkan follow-up WhatsApp pasca terapi (+3 jam) dan pemantauan lanjutan (H+3 hari & H+7 hari).
            </p>

            <div>
              <label className="text-xs font-semibold block text-gray-700">
                Jumlah Pembayaran Diterima (Rp)
              </label>
              <input
                type="number"
                value={modalAmountPaid}
                onChange={(e) => setModalAmountPaid(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-gray-300 p-2.5 text-sm font-mono font-bold text-gray-900 outline-none focus:border-klinik-primary"
              />
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setActiveModalAppt(null)}
                disabled={isUpdatingStatus}
                className="flex-1 rounded-xl bg-gray-100 py-2.5 text-xs font-bold text-gray-700 hover:bg-gray-200"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() =>
                  handleUpdateStatus(activeModalAppt.id, 'COMPLETED', modalAmountPaid)
                }
                disabled={isUpdatingStatus}
                className="flex-1 rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 flex items-center justify-center gap-1.5"
              >
                {isUpdatingStatus ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <>
                    <CheckCircle className="h-4 w-4" />
                    <span>Konfirmasi</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Manual Booking Modal (Reguler / Urgent Jam Bebas) */}
      <ManualBookingModal
        isOpen={isManualBookingOpen}
        activeWorkspace={activeDirectoryDomain}
        defaultUrgentMode={manualBookingUrgentDefault}
        onClose={() => {
          setIsManualBookingOpen(false);
          setManualBookingUrgentDefault(false);
        }}
        onSuccess={() => {
          fetchDashboardData();
        }}
      />

      {/* Quick Repeat Follow-Up Booking Modal (Mode 1: Locked to Patient) */}
      <QuickFollowUpBookingModal
        isOpen={!!followUpPatient}
        activeWorkspace={activeDirectoryDomain}
        preselectedPatient={followUpPatient}
        defaultDaysAhead={4}
        onClose={() => setFollowUpPatient(null)}
        onSuccess={() => {
          fetchDashboardData();
        }}
      />

      {/* Edit / Reschedule Appointment Modal */}
      <EditAppointmentModal
        isOpen={!!editingAppointment}
        appointment={editingAppointment}
        onClose={() => setEditingAppointment(null)}
        onSuccess={() => {
          fetchDashboardData();
        }}
      />

      {/* Database Cleanup / Safe Purge Modal */}
      <DatabaseCleanupModal
        isOpen={isCleanupModalOpen}
        onClose={() => setIsCleanupModalOpen(false)}
        onCleaned={() => {
          fetchDashboardData();
        }}
      />
    </div>
  );
}
