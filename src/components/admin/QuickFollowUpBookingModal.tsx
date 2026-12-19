'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import {
  X,
  Search,
  Calendar,
  Clock,
  Check,
  AlertCircle,
  Loader2,
  Send,
  FileText,
  UserCheck,
  Copy,
  ExternalLink,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Repeat,
  BadgeCheck,
  Zap,
  FolderOpen,
} from 'lucide-react';
import { getWITAParts } from '@/lib/utils/timezone';
import {
  getCurrentWitaDateAndTime,
  type VisitComplaintMode,
} from '@/lib/appointments/urgent-override';
import {
  SERVICE_PACKAGE_CATALOG,
  type ServicePackageKey,
  type SessionFormat,
} from '@/lib/utils/service-meta';

export interface PreselectedRepeatPatient {
  id: string;
  full_name: string;
  wa_number: string;
  age?: number | null;
  address?: string | null;
  visit_count: number;
  last_service_type?: ServicePackageKey;
  last_session_format?: SessionFormat;
  last_complaint?: string | null;
  last_visit_date?: string | null;
}

interface SearchPatientItem {
  id: string;
  full_name: string;
  wa_number: string;
  whatsapp?: string;
  age: number | null;
  address: string | null;
  visit_count: number;
  last_service_type: ServicePackageKey;
  last_service_label?: string;
  last_session_format?: SessionFormat;
  last_complaint: string;
  last_visit_date: string | null;
}

interface SlotItem {
  slot_start: string;
  slot_end: string;
  session_name?: string;
  time_label: string;
  available: boolean;
  reason: 'BOOKED' | 'PAST' | null;
}

interface WaDeliverySummary {
  sent: boolean;
  status: 'SENT' | 'QUEUED_RETRY' | 'FAILED' | 'SKIPPED';
  error_detail: string | null;
  manual_wa_fallback_url: string;
  ticket_url: string;
  ticket_text: string;
}

interface FollowUpBookingResult {
  appointmentId: string;
  patientName: string;
  patientWa: string;
  timeFormatted: string;
  visitNumber: number;
  isPackageSession: boolean;
  waDelivery: WaDeliverySummary;
}

export interface QuickFollowUpBookingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  preselectedPatient?: PreselectedRepeatPatient | null;
  defaultDaysAhead?: number;
  activeWorkspace?: 'totok_saraf' | 'hipnoterapi';
}

function getWITADateStringOffset(daysOffset: number): string {
  const nowWita = getWITAParts(new Date());
  const d = new Date(Date.UTC(nowWita.year, nowWita.month - 1, nowWita.day + daysOffset));
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const SERVICE_OPTIONS: ReadonlyArray<{
  key: ServicePackageKey;
  title: string;
  price: string;
}> = [
  { key: 'SINGLE_150K', title: 'Totok Saraf — 1 Sesi', price: 'Rp 150rb' },
  { key: 'PACKAGE_3X_400K', title: 'Totok Saraf — Paket 3 Sesi', price: 'Rp 400rb' },
  { key: 'HIPNOTERAPI_KONSULTASI', title: 'Hipnoterapi — Konsultasi', price: 'Rp 300rb' },
  { key: 'HIPNOTERAPI_LENGKAP', title: 'Hipnoterapi — Sesi Lengkap', price: 'Rp 600rb' },
  { key: 'HIPNOTERAPI_PAKET_3', title: 'Hipnoterapi — Paket 3 Sesi', price: 'Rp 1,5jt' },
];

export default function QuickFollowUpBookingModal({
  isOpen,
  onClose,
  onSuccess,
  preselectedPatient = null,
  defaultDaysAhead = 4,
  activeWorkspace = 'totok_saraf',
}: QuickFollowUpBookingModalProps) {
  const router = useRouter();
  const isLockedMode = Boolean(preselectedPatient?.id);

  // Selected patient state (either locked via prop or picked via Mode 2 search)
  const [selectedPatient, setSelectedPatient] = useState<PreselectedRepeatPatient | null>(
    preselectedPatient
  );

  // Urgent / Out-of-Schedule & Complaint Mode state
  const [isUrgentMode, setIsUrgentMode] = useState(false);
  const [customTimeWita, setCustomTimeWita] = useState(() => getCurrentWitaDateAndTime().timeHm);
  const [skipWaTicket, setSkipWaTicket] = useState(false);
  const [complaintMode, setComplaintMode] = useState<VisitComplaintMode>('lanjutan');
  const [rememberedComplaint, setRememberedComplaint] = useState('');

  // Mode 2 search state
  const [searchQuery, setSearchQuery] = useState('');
  const [patientList, setPatientList] = useState<SearchPatientItem[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  // Booking form state
  const [serviceKey, setServiceKey] = useState<ServicePackageKey>('SINGLE_150K');
  const [sessionFormat, setSessionFormat] = useState<SessionFormat>('OFFLINE');
  const [customHomecareFee, setCustomHomecareFee] = useState<string>('');
  const [complaintNote, setComplaintNote] = useState('');
  const [isPackageSession, setIsPackageSession] = useState(false);
  const [sendWa, setSendWa] = useState(true);

  // WITA Date & Slots
  const minDateStr = useMemo(() => getWITADateStringOffset(0), []);
  const maxDateStr = useMemo(() => getWITADateStringOffset(30), []);
  const dateShortcuts = useMemo(
    () => [
      { label: 'Besok', days: 1, dateStr: getWITADateStringOffset(1) },
      { label: '+3 Hari', days: 3, dateStr: getWITADateStringOffset(3) },
      { label: '+4 Hari', days: 4, dateStr: getWITADateStringOffset(4) },
      { label: '+7 Hari', days: 7, dateStr: getWITADateStringOffset(7) },
    ],
    []
  );

  const [selectedDate, setSelectedDate] = useState<string>(() =>
    getWITADateStringOffset(defaultDaysAhead)
  );
  const [slots, setSlots] = useState<SlotItem[]>([]);
  const [selectedSlotStart, setSelectedSlotStart] = useState<string | null>(null);
  const [isLoadingSlots, setIsLoadingSlots] = useState(false);

  // Submission & confirmation state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [bookingResult, setBookingResult] = useState<FollowUpBookingResult | null>(null);
  const [isResending, setIsResending] = useState(false);
  const [copiedTicket, setCopiedTicket] = useState(false);

  const applyPatientPrefill = useCallback((pt: PreselectedRepeatPatient) => {
    setSelectedPatient(pt);
    const preferredService =
      pt.last_service_type && pt.last_service_type in SERVICE_PACKAGE_CATALOG
        ? pt.last_service_type
        : 'SINGLE_150K';
    setServiceKey(preferredService);
    setSessionFormat(
      pt.last_session_format === 'HOMECARE'
        ? 'HOMECARE'
        : SERVICE_PACKAGE_CATALOG[preferredService].category === 'HIPNOTERAPI'
        ? pt.last_session_format || 'OFFLINE'
        : 'OFFLINE'
    );
    setCustomHomecareFee('');
    const nextVisit = (pt.visit_count || 1) + 1;
    const baseComplaint = (pt.last_complaint || '').trim();
    const fallbackComplaint = baseComplaint || `Evaluasi lanjutan sesi ke-${nextVisit}`;
    setRememberedComplaint(fallbackComplaint);
    setComplaintMode('lanjutan');
    setComplaintNote(fallbackComplaint);
    // Auto-suggest package session checkbox if previous service was a 3-session package
    const prevWasPackage =
      preferredService === 'PACKAGE_3X_400K' || preferredService === 'HIPNOTERAPI_PAKET_3';
    setIsPackageSession(prevWasPackage);
  }, []);

  // Reset / Initialize when modal opens
  useEffect(() => {
    if (!isOpen) return;

    setErrorMsg(null);
    setBookingResult(null);
    setIsResending(false);
    setCopiedTicket(false);
    setSendWa(true);
    setIsUrgentMode(false);
    setCustomTimeWita(getCurrentWitaDateAndTime().timeHm);
    setSkipWaTicket(false);
    setSearchQuery('');
    setSelectedSlotStart(null);
    setSelectedDate(getWITADateStringOffset(defaultDaysAhead));

    if (preselectedPatient) {
      applyPatientPrefill(preselectedPatient);
    } else {
      setSelectedPatient(null);
      setServiceKey(
        activeWorkspace === 'hipnoterapi' ? 'HIPNOTERAPI_LENGKAP' : 'SINGLE_150K'
      );
      setSessionFormat('OFFLINE');
      setCustomHomecareFee('');
      setComplaintNote('');
      setIsPackageSession(false);
    }
  }, [isOpen, preselectedPatient, defaultDaysAhead, applyPatientPrefill, activeWorkspace]);

  // Mode 2: Fetch recent patients immediately & filter on query
  useEffect(() => {
    if (!isOpen || isLockedMode || selectedPatient) return;

    let cancelled = false;
    const timer = setTimeout(
      async () => {
        setIsSearching(true);
        try {
          const params = new URLSearchParams();
          if (searchQuery.trim()) params.set('q', searchQuery.trim());
          if (activeWorkspace) params.set('domain', activeWorkspace);
          const url = `/api/admin/patients/search?${params.toString()}`;
          const res = await fetch(url, { cache: 'no-store' });
          const data = await res.json();
          if (!cancelled && res.ok) {
            setPatientList(data.patients || []);
          }
        } catch (err) {
          console.warn('[QuickFollowUp] Patient search failed:', err);
        } finally {
          if (!cancelled) setIsSearching(false);
        }
      },
      searchQuery.trim() ? 220 : 0
    );

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, isLockedMode, selectedPatient, searchQuery, activeWorkspace]);

  // Fetch real-time WITA slots when date or service category changes
  const activeCategory = SERVICE_PACKAGE_CATALOG[serviceKey].category;

  const fetchSlots = useCallback(
    async (dateStr: string, category: 'TOTOK_SARAF' | 'HIPNOTERAPI') => {
      setIsLoadingSlots(true);
      setSelectedSlotStart(null);
      try {
        const res = await fetch(`/api/appointments/slots?date=${dateStr}&service=${category}`, {
          cache: 'no-store',
        });
        const data = await res.json();
        if (res.ok) {
          setSlots(data.slots || []);
        }
      } catch (err) {
        console.warn('[QuickFollowUp] Fetch slots failed:', err);
      } finally {
        setIsLoadingSlots(false);
      }
    },
    []
  );

  useEffect(() => {
    if (isOpen && selectedPatient) {
      fetchSlots(selectedDate, activeCategory);
    }
  }, [isOpen, selectedPatient, selectedDate, activeCategory, fetchSlots]);

  const nextVisitNumber = (selectedPatient?.visit_count || 0) + 1;

  const submitFollowUp = async (openEmrAfterSave: boolean) => {
    setErrorMsg(null);

    if (!selectedPatient) {
      setErrorMsg('Silakan pilih pasien lama terlebih dahulu.');
      return;
    }

    const parsedHomecareFee = Number(customHomecareFee.replace(/\D/g, ''));
    if (
      sessionFormat === 'HOMECARE' &&
      (!customHomecareFee.trim() || !Number.isFinite(parsedHomecareFee) || parsedHomecareFee < 0)
    ) {
      setErrorMsg('Biaya Homecare wajib diisi manual sesuai jarak lokasi pasien.');
      return;
    }

    if (isUrgentMode) {
      if (!selectedDate || !customTimeWita) {
        setErrorMsg('Tanggal dan jam bebas WITA wajib diisi pada mode Urgent.');
        return;
      }
    } else if (!selectedSlotStart) {
      setErrorMsg('Silakan pilih salah satu jam sesi WITA yang tersedia.');
      return;
    }

    setIsSubmitting(true);
    try {
      const packageNote = isPackageSession
        ? `Paket 3 Sesi — Sesi ke-${nextVisitNumber} (Sudah Lunas)`
        : null;

      const res = await fetch('/api/admin/appointments/manual-book', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patient_id: selectedPatient.id,
          full_name: selectedPatient.full_name,
          whatsapp: selectedPatient.wa_number,
          age: selectedPatient.age ?? null,
          address: selectedPatient.address ?? null,
          complaint_summary: complaintNote.trim() || null,
          complaint_mode: complaintMode,
          package_type: serviceKey,
          session_format:
            sessionFormat === 'HOMECARE'
              ? 'HOMECARE'
              : activeCategory === 'HIPNOTERAPI'
              ? sessionFormat
              : 'OFFLINE',
          custom_price_idr: sessionFormat === 'HOMECARE' ? Math.round(parsedHomecareFee) : null,
          slot_start: isUrgentMode ? null : selectedSlotStart,
          is_urgent_override: isUrgentMode,
          custom_date_wita: isUrgentMode ? selectedDate : null,
          custom_time_wita: isUrgentMode ? customTimeWita : null,
          skip_wa_ticket: isUrgentMode ? skipWaTicket : false,
          send_wa_notification: isUrgentMode ? !skipWaTicket && sendWa : sendWa,
          is_package_session: isPackageSession,
          package_note: packageNote,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal menyimpan jadwal sesi berikutnya.');
      }

      onSuccess();

      if (openEmrAfterSave) {
        const domain = data.clinic_domain === 'hipnoterapi' ? 'hipnoterapi' : 'totok_saraf';
        const targetId = data.domain_patient_id || data.patient?.id || selectedPatient.id;
        const apptId = data.appointment_id || data.appointment?.id;
        onClose();
        router.push(
          `/admin/clinic/${domain}/patients/${targetId}${apptId ? `?appointmentId=${apptId}` : ''}`
        );
        return;
      }

      if (data.wa_delivery && data.appointment?.id && !skipWaTicket) {
        setBookingResult({
          appointmentId: data.appointment.id,
          patientName: data.patient?.full_name || selectedPatient.full_name,
          patientWa: data.patient?.whatsapp || selectedPatient.wa_number,
          timeFormatted: data.time_formatted || selectedSlotStart || `${selectedDate} ${customTimeWita} WITA`,
          visitNumber: data.visit_number || nextVisitNumber,
          isPackageSession: Boolean(data.is_package_session),
          waDelivery: data.wa_delivery,
        });
      } else {
        onClose();
      }
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitFollowUp(false);
  };

  const handleResendTicket = async () => {
    if (!bookingResult) return;
    setIsResending(true);
    try {
      const res = await fetch(
        `/api/admin/appointments/${bookingResult.appointmentId}/resend-ticket`,
        { method: 'POST' }
      );
      const data = await res.json();
      if (data.wa_delivery) {
        setBookingResult((prev) =>
          prev ? { ...prev, waDelivery: data.wa_delivery } : null
        );
      }
      onSuccess();
    } catch (err) {
      setErrorMsg(`Gagal kirim ulang tiket: ${(err as Error).message}`);
    } finally {
      setIsResending(false);
    }
  };

  const handleCopyTicket = () => {
    if (!bookingResult) return;
    navigator.clipboard.writeText(bookingResult.waDelivery.ticket_text);
    setCopiedTicket(true);
    setTimeout(() => setCopiedTicket(false), 2000);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto">
      <div className="relative w-full max-w-xl rounded-2xl bg-white shadow-2xl border border-klinik-border max-h-[92vh] flex flex-col my-auto">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-700 text-white shadow-xs">
              <Repeat className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-extrabold text-klinik-primary">
                Booking Sesi Berikutnya (5 Detik)
              </h2>
              <p className="text-[11px] text-klinik-muted">
                Otomatis menyatu ke rekam medis eksisting — tanpa ketik ulang & anti-duplikat
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 transition"
            aria-label="Tutup modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Post-Submit Confirmation View */}
        {bookingResult ? (
          <>
            <div className="flex-1 overflow-y-auto px-5 py-5 space-y-4">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 flex items-start gap-3">
                <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0 mt-0.5" />
                <div className="text-xs space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-extrabold text-emerald-950 text-sm">
                      {bookingResult.patientName}
                    </span>
                    <span className="rounded-full bg-emerald-700 px-2 py-0.5 text-[10px] font-bold text-white">
                      Kunjungan ke-{bookingResult.visitNumber}
                    </span>
                    {bookingResult.isPackageSession && (
                      <span className="rounded-full bg-purple-100 border border-purple-200 px-2 py-0.5 text-[10px] font-bold text-purple-800">
                        Paket 3 Sesi (Lunas)
                      </span>
                    )}
                  </div>
                  <div className="text-emerald-800">
                    📅 {bookingResult.timeFormatted} • 📱{' '}
                    <span className="font-mono">{bookingResult.patientWa}</span>
                  </div>
                </div>
              </div>

              {/* Honest Fonnte Delivery Status */}
              {bookingResult.waDelivery.sent ? (
                <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-3.5 space-y-1">
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                    <Check className="h-3.5 w-3.5" />
                    <span>Tiket WA Terkirim via Fonnte</span>
                  </div>
                  <p className="text-xs text-emerald-900">
                    Tiket konfirmasi jadwal kontrol sudah terkirim otomatis dan pengingat H-1 & H-2 jam telah dijadwalkan.
                  </p>
                </div>
              ) : bookingResult.waDelivery.status === 'SKIPPED' ? (
                <div className="rounded-xl border border-gray-200 bg-gray-50 p-3.5 space-y-1">
                  <span className="inline-flex items-center rounded-full bg-gray-200 px-2.5 py-0.5 text-[11px] font-bold text-gray-700">
                    Mode Silent — Tiket WA Tidak Dikirim Otomatis
                  </span>
                  <p className="text-xs text-gray-600">
                    Pengingat H-1 & H-2 jam tetap terjadwal. Anda bisa klik tombol WA di bawah bila ingin kirim manual sekarang.
                  </p>
                </div>
              ) : (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    <span>
                      {bookingResult.waDelivery.status === 'QUEUED_RETRY'
                        ? 'Fonnte Tertunda (Masuk Antrean Retry)'
                        : 'Fonnte Belum Terkirim'}
                    </span>
                  </div>
                  {bookingResult.waDelivery.error_detail && (
                    <p className="text-[11px] font-mono text-amber-900 bg-white/80 rounded-lg border border-amber-200 p-2">
                      {bookingResult.waDelivery.error_detail}
                    </p>
                  )}
                </div>
              )}

              {/* 1-Click WA Actions */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <a
                  href={bookingResult.waDelivery.manual_wa_fallback_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2.5 text-xs font-bold text-white hover:bg-emerald-700 transition"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Kirim Tiket via WA</span>
                </a>

                <button
                  type="button"
                  onClick={handleResendTicket}
                  disabled={isResending}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-klinik-primary px-3 py-2.5 text-xs font-bold text-white hover:bg-klinik-primaryLight transition disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isResending ? 'animate-spin' : ''}`} />
                  <span>{isResending ? 'Mengirim...' : 'Kirim Ulang Bot'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleCopyTicket}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-gray-300 bg-white px-3 py-2.5 text-xs font-bold text-gray-700 hover:bg-gray-50 transition"
                >
                  {copiedTicket ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      <span className="text-emerald-700">Tersalin!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Salin Tiket</span>
                    </>
                  )}
                </button>
              </div>

              <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 space-y-1">
                <div className="text-[11px] font-bold text-gray-600">Pratinjau Tiket WA:</div>
                <pre className="whitespace-pre-wrap font-sans text-[11px] text-gray-700 max-h-36 overflow-y-auto">
                  {bookingResult.waDelivery.ticket_text}
                </pre>
              </div>
            </div>

            <div className="flex items-center justify-end border-t border-gray-100 px-5 py-3.5 bg-gray-50/50 rounded-b-2xl">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl bg-gray-900 px-5 py-2 text-xs font-bold text-white hover:bg-gray-800 transition"
              >
                Selesai & Tutup
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {errorMsg && (
                <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                  <AlertCircle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* MODE 2: Search & Pick Existing Patient */}
              {!selectedPatient ? (
                <div className="space-y-3">
                  <div className="relative">
                    <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                      {isSearching ? (
                        <Loader2 className="h-4 w-4 animate-spin text-klinik-primary" />
                      ) : (
                        <Search className="h-4 w-4 text-gray-400" />
                      )}
                    </div>
                    <input
                      type="text"
                      autoFocus
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Ketik nama atau 4 digit WA pasien..."
                      className="w-full rounded-xl border border-gray-200 py-2.5 pl-9 pr-3 text-xs focus:border-klinik-primary focus:outline-hidden focus:ring-1 focus:ring-klinik-primary"
                    />
                  </div>

                  <div className="text-[11px] font-bold text-gray-500">
                    {searchQuery.trim()
                      ? `Hasil Pencarian (${patientList.length})`
                      : 'Pasien Terbaru — 1-Klik Pilih Tanpa Ketik Ulang'}
                  </div>

                  {isSearching && patientList.length === 0 ? (
                    <div className="py-8 text-center text-xs text-gray-400 flex items-center justify-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin text-klinik-primary" />
                      <span>Memuat daftar pasien lama...</span>
                    </div>
                  ) : patientList.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-gray-200 py-8 text-center text-xs text-gray-400">
                      Pasien tidak ditemukan untuk &ldquo;{searchQuery}&rdquo;.
                    </div>
                  ) : (
                    <div className="divide-y divide-gray-100 rounded-xl border border-gray-200 overflow-hidden max-h-72 overflow-y-auto">
                      {patientList.map((pt) => (
                        <button
                          key={pt.id}
                          type="button"
                          onClick={() =>
                            applyPatientPrefill({
                              id: pt.id,
                              full_name: pt.full_name,
                              wa_number: pt.wa_number || pt.whatsapp || '',
                              age: pt.age,
                              address: pt.address,
                              visit_count: pt.visit_count,
                              last_service_type: pt.last_service_type,
                              last_session_format: pt.last_session_format,
                              last_complaint: pt.last_complaint,
                              last_visit_date: pt.last_visit_date,
                            })
                          }
                          className="w-full text-left px-3.5 py-2.5 hover:bg-emerald-50/60 transition flex items-start justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-xs text-gray-900">
                                {pt.full_name}
                              </span>
                              <span className="rounded-full bg-teal-50 border border-teal-200 px-1.5 py-0.5 text-[9px] font-bold text-teal-800">
                                {pt.visit_count > 0
                                  ? `${pt.visit_count}x Kunjungan`
                                  : 'Terdaftar'}
                              </span>
                            </div>
                            <div className="text-[11px] font-mono text-gray-500">
                              {pt.wa_number || pt.whatsapp}
                            </div>
                            {pt.last_complaint && (
                              <div className="text-[10px] text-gray-500 truncate max-w-xs">
                                Keluhan terakhir: {pt.last_complaint}
                              </div>
                            )}
                          </div>
                          <div className="text-right shrink-0 space-y-0.5">
                            <span className="inline-block rounded-md bg-gray-100 px-1.5 py-0.5 text-[9px] font-bold text-gray-700">
                              {pt.last_service_label ||
                                SERVICE_PACKAGE_CATALOG[pt.last_service_type]?.shortLabel ||
                                'Totok 1 Sesi'}
                            </span>
                            {pt.last_visit_date && (
                              <div className="text-[10px] text-gray-400">
                                {new Date(pt.last_visit_date).toLocaleDateString('id-ID', {
                                  day: 'numeric',
                                  month: 'short',
                                })}
                              </div>
                            )}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                /* MODE 1 (Locked or Selected Patient): Compact 5-Second Follow-Up Form */
                <form id="quick-followup-form" onSubmit={handleSubmit} className="space-y-4">
                  {/* Compact Locked Patient Header Card */}
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white">
                        <UserCheck className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-extrabold text-sm text-emerald-950 truncate">
                            {selectedPatient.full_name}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-full bg-klinik-primary px-2 py-0.5 text-[10px] font-extrabold text-white">
                            <Sparkles className="h-2.5 w-2.5 text-klinik-gold" />
                            <span>Kunjungan ke-{nextVisitNumber}</span>
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-emerald-800">
                          {selectedPatient.wa_number}
                          {selectedPatient.age ? ` • ${selectedPatient.age} Thn` : ''}
                        </div>
                      </div>
                    </div>

                    {!isLockedMode && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedPatient(null);
                          setSelectedSlotStart(null);
                        }}
                        className="text-[11px] font-bold text-emerald-800 underline hover:text-emerald-950 shrink-0"
                      >
                        Ganti Pasien
                      </button>
                    )}
                  </div>

                  {/* Schedule Mode Switcher: Reguler vs Urgent Jam Bebas */}
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setIsUrgentMode(false);
                        setSkipWaTicket(false);
                      }}
                      className={`flex items-center justify-center gap-1 rounded-xl border-2 px-2.5 py-2 text-[11px] font-extrabold transition ${
                        !isUrgentMode
                          ? 'border-klinik-primary bg-emerald-50 text-klinik-primary'
                          : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
                      }`}
                    >
                      <Clock className="h-3.5 w-3.5" />
                      <span>Jadwal Reguler (Pilih Slot)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const nowWita = getCurrentWitaDateAndTime();
                        setIsUrgentMode(true);
                        setSelectedDate(nowWita.dateYmd);
                        setCustomTimeWita(nowWita.timeHm);
                        setSkipWaTicket(true);
                      }}
                      className={`flex items-center justify-center gap-1 rounded-xl border-2 px-2.5 py-2 text-[11px] font-extrabold transition ${
                        isUrgentMode
                          ? 'border-amber-500 bg-amber-50 text-amber-950'
                          : 'border-gray-200 bg-white text-gray-600 hover:border-amber-300'
                      }`}
                    >
                      <Zap className="h-3.5 w-3.5 text-amber-600" />
                      <span>Urgent / Di Luar Jadwal (Jam Bebas)</span>
                    </button>
                  </div>

                  {isUrgentMode ? (
                    <div className="rounded-xl border border-amber-300 bg-amber-50/60 p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-extrabold text-amber-950">
                          Tanggal & Jam Bebas WITA (Bisa Backdate)
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const nowWita = getCurrentWitaDateAndTime();
                            setSelectedDate(nowWita.dateYmd);
                            setCustomTimeWita(nowWita.timeHm);
                            setSkipWaTicket(true);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2 py-1 text-[10px] font-extrabold text-white hover:bg-amber-700"
                        >
                          <Zap className="h-3 w-3" />
                          <span>Sekarang (WITA)</span>
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="date"
                          value={selectedDate}
                          onChange={(e) => setSelectedDate(e.target.value)}
                          className="rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-bold"
                        />
                        <input
                          type="time"
                          value={customTimeWita}
                          onChange={(e) => setCustomTimeWita(e.target.value)}
                          className="rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-mono font-bold"
                        />
                      </div>
                      <label className="flex items-center gap-2 cursor-pointer text-[11px] font-bold text-amber-950">
                        <input
                          type="checkbox"
                          checked={skipWaTicket}
                          onChange={(e) => setSkipWaTicket(e.target.checked)}
                          className="h-3.5 w-3.5 rounded-sm border-amber-400 text-amber-700"
                        />
                        <span>Pasien sudah di klinik (tidak perlu kirim tiket WA)</span>
                      </label>
                    </div>
                  ) : (
                    <>
                  {/* Quick WITA Date Selector (1-Tap Shortcuts + 30-Day Free Date Picker) */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-bold text-gray-800 flex items-center gap-1.5">
                        <Calendar className="h-3.5 w-3.5 text-klinik-primary" />
                        <span>Pilih Tanggal Kontrol (WITA)</span>
                      </label>
                      <input
                        type="date"
                        min={minDateStr}
                        max={maxDateStr}
                        value={selectedDate}
                        onChange={(e) => setSelectedDate(e.target.value)}
                        className="rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-semibold focus:border-klinik-primary focus:outline-hidden"
                      />
                    </div>

                    <div className="grid grid-cols-4 gap-1.5">
                      {dateShortcuts.map((sc) => {
                        const isActive = selectedDate === sc.dateStr;
                        return (
                          <button
                            key={sc.label}
                            type="button"
                            onClick={() => setSelectedDate(sc.dateStr)}
                            className={`rounded-xl py-2 px-2 text-center border transition ${
                              isActive
                                ? 'border-klinik-primary bg-klinik-primary text-white shadow-2xs'
                                : 'border-gray-200 bg-white text-gray-700 hover:border-klinik-primary hover:bg-emerald-50/40'
                            }`}
                          >
                            <div className="text-xs font-extrabold">{sc.label}</div>
                            <div
                              className={`text-[10px] ${
                                isActive ? 'text-emerald-100' : 'text-gray-400'
                              }`}
                            >
                              {new Date(`${sc.dateStr}T12:00:00+08:00`).toLocaleDateString(
                                'id-ID',
                                { day: 'numeric', month: 'short' }
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Real-Time Slot Grid */}
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-gray-800 flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-klinik-primary" />
                      <span>Pilih Jam Sesi Tersedia (Real-Time)</span>
                    </label>

                    {isLoadingSlots ? (
                      <div className="py-5 text-center text-xs text-gray-400 flex items-center justify-center gap-2">
                        <Loader2 className="h-4 w-4 animate-spin text-klinik-primary" />
                        <span>Memuat slot WITA...</span>
                      </div>
                    ) : slots.length === 0 ? (
                      <div className="py-4 text-center text-xs text-gray-400">
                        Tidak ada slot tersedia untuk tanggal ini.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {slots.map((s) => {
                          const isSelected = selectedSlotStart === s.slot_start;
                          const isDisabled = !s.available;

                          return (
                            <button
                              key={s.slot_start}
                              type="button"
                              disabled={isDisabled}
                              onClick={() => setSelectedSlotStart(s.slot_start)}
                              className={`rounded-xl p-2.5 text-center border transition ${
                                isSelected
                                  ? 'border-klinik-primary bg-klinik-primary text-white shadow-xs'
                                  : isDisabled
                                  ? 'border-gray-200 bg-gray-100 text-gray-400 cursor-not-allowed opacity-65'
                                  : 'border-gray-200 bg-white hover:border-klinik-primary hover:bg-emerald-50/40 text-gray-800'
                              }`}
                            >
                              <div className="text-[10px] font-bold">
                                {s.session_name || 'Sesi Praktek'}
                              </div>
                              <div className="text-xs sm:text-sm font-black font-mono mt-0.5">
                                {s.time_label}
                              </div>
                              <div className="text-[10px] mt-0.5 font-semibold">
                                {isDisabled
                                  ? s.reason === 'BOOKED'
                                    ? 'Penuh'
                                    : 'Lewat Jam'
                                  : isSelected
                                  ? '✓ Dipilih'
                                  : 'Tersedia'}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                    </>
                  )}

                  {/* Prefilled Service Selector (Compact) */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-gray-700">
                      Layanan Sesi (Otomatis Terisi dari Sesi Terakhir)
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {SERVICE_OPTIONS.map((opt) => (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => {
                            setServiceKey(opt.key);
                            if (!opt.key.startsWith('HIPNOTERAPI') && sessionFormat === 'ONLINE') {
                              setSessionFormat('OFFLINE');
                            }
                          }}
                          className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold border transition ${
                            serviceKey === opt.key
                              ? 'border-klinik-primary bg-emerald-50 text-klinik-primary ring-1 ring-klinik-primary'
                              : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
                          }`}
                        >
                          {opt.title} ({opt.price})
                        </button>
                      ))}
                    </div>

                    {/* Format Sesi: Klinik / Online (Hipno) / Homecare */}
                    <div className="space-y-2 pt-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-bold text-gray-600">Format:</span>
                        {(activeCategory === 'HIPNOTERAPI'
                          ? (['OFFLINE', 'ONLINE', 'HOMECARE'] as const)
                          : (['OFFLINE', 'HOMECARE'] as const)
                        ).map((fmt) => (
                          <button
                            key={fmt}
                            type="button"
                            onClick={() => setSessionFormat(fmt)}
                            className={`rounded-lg px-2.5 py-1 text-[11px] font-bold border transition ${
                              sessionFormat === fmt
                                ? fmt === 'HOMECARE'
                                  ? 'border-orange-500 bg-orange-50 text-orange-800 ring-1 ring-orange-400'
                                  : fmt === 'ONLINE'
                                  ? 'border-indigo-600 bg-indigo-50 text-indigo-800'
                                  : 'border-klinik-primary bg-emerald-50 text-klinik-primary'
                                : 'border-gray-200 bg-white text-gray-600'
                            }`}
                          >
                            {fmt === 'OFFLINE'
                              ? 'Offline (Klinik)'
                              : fmt === 'ONLINE'
                              ? 'Online (Video Call)'
                              : '🏠 Homecare'}
                          </button>
                        ))}
                      </div>

                      {sessionFormat === 'HOMECARE' && (
                        <div className="rounded-xl border border-orange-200 bg-orange-50/70 p-2.5 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <label className="text-[11px] font-extrabold text-orange-950">
                              Biaya Homecare (Rp — sesuai jarak) <span className="text-red-500">*</span>
                            </label>
                            {customHomecareFee.replace(/\D/g, '') !== '' && (
                              <span className="text-[11px] font-mono font-extrabold text-orange-800">
                                Rp {Number(customHomecareFee.replace(/\D/g, '')).toLocaleString('id-ID')}
                              </span>
                            )}
                          </div>
                          <input
                            type="number"
                            min="0"
                            step="1000"
                            required
                            value={customHomecareFee}
                            onChange={(e) => setCustomHomecareFee(e.target.value)}
                            placeholder="Contoh: 250000"
                            className="w-full rounded-lg border border-orange-300 bg-white px-2.5 py-1.5 text-xs font-mono font-bold text-orange-950 focus:border-orange-500 focus:outline-hidden"
                          />
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Checkbox: Termasuk Paket 3 Sesi (Sudah Lunas) */}
                  <div className="rounded-xl border border-purple-200 bg-purple-50/60 p-3">
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isPackageSession}
                        onChange={(e) => setIsPackageSession(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded-sm border-purple-300 text-purple-700 focus:ring-purple-600"
                      />
                      <div className="text-xs">
                        <span className="font-extrabold text-purple-950 flex items-center gap-1">
                          <BadgeCheck className="h-3.5 w-3.5 text-purple-700" />
                          <span>Termasuk Paket 3 Sesi (Sudah Lunas)</span>
                        </span>
                        <p className="text-[11px] text-purple-800/90 mt-0.5">
                          Menandai catatan sesi ke-{nextVisitNumber} sebagai bagian paket lunas & tiket WA tidak menagih ulang tarif Rp 150rb.
                        </p>
                      </div>
                    </label>
                  </div>

                  {/* Complaint Mode Toggle + Complaint Input */}
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <label className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
                        <FileText className="h-3.5 w-3.5 text-gray-400" />
                        <span>Keluhan / Fokus Kunjungan Ini</span>
                      </label>
                      <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 text-[10px]">
                        <button
                          type="button"
                          onClick={() => {
                            setComplaintMode('keluhan_baru');
                            setComplaintNote('');
                          }}
                          className={`rounded-md px-2 py-0.5 font-bold transition ${
                            complaintMode === 'keluhan_baru'
                              ? 'bg-emerald-700 text-white'
                              : 'text-gray-600'
                          }`}
                        >
                          Keluhan Baru / Berbeda
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setComplaintMode('lanjutan');
                            if (!complaintNote.trim() && rememberedComplaint) {
                              setComplaintNote(rememberedComplaint);
                            }
                          }}
                          className={`rounded-md px-2 py-0.5 font-bold transition ${
                            complaintMode === 'lanjutan'
                              ? 'bg-teal-700 text-white'
                              : 'text-gray-600'
                          }`}
                        >
                          Lanjutan Keluhan Sebelumnya
                        </button>
                      </div>
                    </div>
                    <textarea
                      rows={2}
                      value={complaintNote}
                      onChange={(e) => setComplaintNote(e.target.value)}
                      placeholder={
                        complaintMode === 'keluhan_baru'
                          ? 'Ketik keluhan baru untuk kunjungan ini...'
                          : `Contoh: Evaluasi pinggang sesi ke-${nextVisitNumber}`
                      }
                      className="w-full rounded-xl border border-gray-200 p-2.5 text-xs focus:border-klinik-primary focus:outline-hidden focus:ring-1 focus:ring-klinik-primary"
                    />
                  </div>

                  {/* Send WA Notification Toggle */}
                  {!(isUrgentMode && skipWaTicket) && (
                    <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-2.5">
                      <label className="flex items-center gap-2 cursor-pointer text-xs">
                        <input
                          type="checkbox"
                          checked={sendWa}
                          onChange={(e) => setSendWa(e.target.checked)}
                          className="h-4 w-4 rounded-sm border-gray-300 text-klinik-primary focus:ring-klinik-primary"
                        />
                        <Send className="h-3 w-3 text-blue-600 shrink-0" />
                        <span className="font-bold text-blue-950">
                          Kirim tiket konfirmasi otomatis via WhatsApp (+ pengingat H-1 & H-2j)
                        </span>
                      </label>
                    </div>
                  )}
                </form>
              )}
            </div>

            {/* Footer */}
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-gray-100 px-5 py-3.5 bg-gray-50/50 rounded-b-2xl">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="rounded-xl border border-gray-200 px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 transition disabled:opacity-50"
              >
                Batal
              </button>
              {selectedPatient && (
                <>
                  <button
                    type="submit"
                    form="quick-followup-form"
                    disabled={
                      isSubmitting ||
                      (!isUrgentMode && !selectedSlotStart) ||
                      (isUrgentMode && (!selectedDate || !customTimeWita)) ||
                      (sessionFormat === 'HOMECARE' && customHomecareFee.replace(/\D/g, '') === '')
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-700 bg-white px-4 py-2 text-xs font-extrabold text-emerald-800 hover:bg-emerald-50 transition disabled:opacity-50"
                  >
                    {isSubmitting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="h-3.5 w-3.5" />
                    )}
                    <span>Simpan & Buat Jadwal</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => submitFollowUp(true)}
                    disabled={
                      isSubmitting ||
                      (!isUrgentMode && !selectedSlotStart) ||
                      (isUrgentMode && (!selectedDate || !customTimeWita)) ||
                      (sessionFormat === 'HOMECARE' && customHomecareFee.replace(/\D/g, '') === '')
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-klinik-primary px-4 py-2 text-xs font-extrabold text-white shadow-xs hover:bg-klinik-primaryLight transition disabled:opacity-50"
                  >
                    {isSubmitting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <FolderOpen className="h-3.5 w-3.5 text-klinik-gold" />
                    )}
                    <span>Simpan & Buka EMR</span>
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
