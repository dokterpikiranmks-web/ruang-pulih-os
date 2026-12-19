'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import {
  X,
  Search,
  User,
  Phone,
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
  UserPlus,
  Repeat,
  Sparkles,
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

interface PatientSearchResult {
  id: string;
  full_name: string;
  wa_number?: string;
  whatsapp: string;
  age: number | null;
  address: string | null;
  magic_token: string;
  pin_last4: string;
  last_service_type?: ServicePackageKey;
  last_service_label?: string;
  last_session_format?: SessionFormat;
  last_complaint?: string;
  visit_count?: number;
  last_visit_date?: string | null;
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

interface BookingResultState {
  appointmentId: string;
  patientName: string;
  patientWa: string;
  timeFormatted: string;
  visitNumber: number;
  isPackageSession: boolean;
  waDelivery: WaDeliverySummary;
}

interface ManualBookingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  activeWorkspace?: 'totok_saraf' | 'hipnoterapi';
  defaultUrgentMode?: boolean;
}

function getWITADateOffset(daysOffset: number): string {
  const nowWita = getWITAParts(new Date());
  const d = new Date(Date.UTC(nowWita.year, nowWita.month - 1, nowWita.day + daysOffset));
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export default function ManualBookingModal({
  isOpen,
  onClose,
  onSuccess,
  activeWorkspace = 'totok_saraf',
  defaultUrgentMode = false,
}: ManualBookingModalProps) {
  const router = useRouter();
  // Top-level Mode Tab: Pasien Baru vs Pasien Lama (Tanpa Ketik Ulang)
  const [bookingTab, setBookingTab] = useState<'NEW' | 'EXISTING'>('NEW');

  // Urgent / Out-of-Schedule & Complaint Mode state
  const [isUrgentMode, setIsUrgentMode] = useState(defaultUrgentMode);
  const [customTimeWita, setCustomTimeWita] = useState(() => getCurrentWitaDateAndTime().timeHm);
  const [skipWaTicket, setSkipWaTicket] = useState(defaultUrgentMode);
  const [complaintMode, setComplaintMode] = useState<VisitComplaintMode>('keluhan_baru');
  const [rememberedLastComplaint, setRememberedLastComplaint] = useState('');

  // Search state (Mode 2: Pasien Lama)
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PatientSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(null);
  const [selectedPatientVisitCount, setSelectedPatientVisitCount] = useState<number>(0);

  // Form state
  const [fullName, setFullName] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [age, setAge] = useState<string>('');
  const [address, setAddress] = useState('');
  const [complaintSummary, setComplaintSummary] = useState('');
  const [packageType, setPackageType] = useState<ServicePackageKey>('SINGLE_150K');
  const [sessionFormat, setSessionFormat] = useState<SessionFormat>('OFFLINE');
  const [customHomecareFee, setCustomHomecareFee] = useState<string>('');
  const [isPackageSession, setIsPackageSession] = useState(false);
  const [sendWa, setSendWa] = useState(true);

  // WITA Date & Slots
  const minDateStr = useMemo(() => getWITADateOffset(0), []);
  const maxDateStr = useMemo(() => getWITADateOffset(30), []);
  const dateShortcuts = useMemo(
    () => [
      { label: 'Besok', dateStr: getWITADateOffset(1) },
      { label: '+3 Hari', dateStr: getWITADateOffset(3) },
      { label: '+4 Hari', dateStr: getWITADateOffset(4) },
      { label: '+7 Hari', dateStr: getWITADateOffset(7) },
    ],
    []
  );

  const [selectedDate, setSelectedDate] = useState(() => getWITADateOffset(0));
  const [slots, setSlots] = useState<SlotItem[]>([]);
  const [selectedSlotStart, setSelectedSlotStart] = useState<string | null>(null);
  const [isLoadingSlots, setIsLoadingSlots] = useState(false);

  // Submission & post-submit WA delivery state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [bookingResult, setBookingResult] = useState<BookingResultState | null>(null);
  const [isResending, setIsResending] = useState(false);
  const [copiedTicket, setCopiedTicket] = useState(false);

  // Reset form on open
  useEffect(() => {
    if (isOpen) {
      const nowWita = getCurrentWitaDateAndTime();
      setBookingTab('NEW');
      setSearchQuery('');
      setSearchResults([]);
      setSelectedPatientId(null);
      setSelectedPatientVisitCount(0);
      setFullName('');
      setWhatsapp('');
      setAge('');
      setAddress('');
      setComplaintSummary('');
      setRememberedLastComplaint('');
      setComplaintMode('keluhan_baru');
      setPackageType(
        activeWorkspace === 'hipnoterapi' ? 'HIPNOTERAPI_LENGKAP' : 'SINGLE_150K'
      );
      setSessionFormat('OFFLINE');
      setCustomHomecareFee('');
      setIsPackageSession(false);
      setIsUrgentMode(Boolean(defaultUrgentMode));
      setCustomTimeWita(nowWita.timeHm);
      setSkipWaTicket(Boolean(defaultUrgentMode));
      setSendWa(!defaultUrgentMode);
      setSelectedDate(nowWita.dateYmd);
      setSelectedSlotStart(null);
      setErrorMsg(null);
      setBookingResult(null);
      setIsResending(false);
      setCopiedTicket(false);
    }
  }, [isOpen, activeWorkspace, defaultUrgentMode]);

  // Fetch 8 latest patients immediately when switching to 'EXISTING' tab + debounced search on query
  useEffect(() => {
    if (!isOpen || bookingTab !== 'EXISTING') return;

    let cancelled = false;
    const trimmed = searchQuery.trim();
    const timer = setTimeout(
      async () => {
        setIsSearching(true);
        try {
          const params = new URLSearchParams();
          if (trimmed) params.set('q', trimmed);
          if (activeWorkspace) params.set('domain', activeWorkspace);
          const url = `/api/admin/patients/search?${params.toString()}`;
          const res = await fetch(url, { cache: 'no-store' });
          const data = await res.json();
          if (!cancelled && res.ok) {
            setSearchResults(data.patients || []);
          }
        } catch (err) {
          console.warn('Search failed:', err);
        } finally {
          if (!cancelled) setIsSearching(false);
        }
      },
      trimmed ? 220 : 0
    );

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, bookingTab, searchQuery, activeWorkspace]);

  // Fetch slots when selectedDate or package category changes
  const activeCategory = SERVICE_PACKAGE_CATALOG[packageType].category;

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
        console.warn('Fetch slots failed:', err);
      } finally {
        setIsLoadingSlots(false);
      }
    },
    []
  );

  useEffect(() => {
    if (isOpen) {
      fetchSlots(selectedDate, activeCategory);
    }
  }, [isOpen, selectedDate, activeCategory, fetchSlots]);

  const handleSelectPatient = (patient: PatientSearchResult) => {
    const wa = patient.wa_number || patient.whatsapp;
    const prevService =
      patient.last_service_type && patient.last_service_type in SERVICE_PACKAGE_CATALOG
        ? patient.last_service_type
        : 'SINGLE_150K';
    const prevFormat: SessionFormat =
      patient.last_session_format === 'HOMECARE'
        ? 'HOMECARE'
        : SERVICE_PACKAGE_CATALOG[prevService].category === 'HIPNOTERAPI'
        ? patient.last_session_format || 'OFFLINE'
        : 'OFFLINE';
    const visits = patient.visit_count ?? 1;

    setSelectedPatientId(patient.id);
    setSelectedPatientVisitCount(visits);
    setFullName(patient.full_name);
    setWhatsapp(wa);
    setAge(patient.age ? String(patient.age) : '');
    setAddress(patient.address || '');
    setPackageType(prevService);
    setSessionFormat(prevFormat);
    setCustomHomecareFee('');
    const prevComplaint =
      patient.last_complaint?.trim() || `Evaluasi kontrol sesi ke-${visits + 1}`;
    setRememberedLastComplaint(prevComplaint);
    setComplaintMode('lanjutan');
    setComplaintSummary(prevComplaint);
    setIsPackageSession(
      prevService === 'PACKAGE_3X_400K' || prevService === 'HIPNOTERAPI_PAKET_3'
    );
    setSearchQuery('');
  };

  const handleClearSelectedPatient = () => {
    setSelectedPatientId(null);
    setSelectedPatientVisitCount(0);
    setFullName('');
    setWhatsapp('');
    setAge('');
    setAddress('');
    setComplaintSummary('');
    setIsPackageSession(false);
  };

  const handleSwitchTab = (nextTab: 'NEW' | 'EXISTING') => {
    setBookingTab(nextTab);
    setErrorMsg(null);
    if (nextTab === 'NEW') {
      handleClearSelectedPatient();
    } else if (!selectedPatientId && selectedDate === minDateStr) {
      // For repeat patient bookings, default conveniently to +4 days WITA (or user picks Besok/+3/+7)
      setSelectedDate(getWITADateOffset(4));
    }
  };

  const nextVisitNumber = selectedPatientId ? selectedPatientVisitCount + 1 : 1;

  const submitManualBooking = async (openEmrAfterSave: boolean) => {
    setErrorMsg(null);

    if (bookingTab === 'EXISTING' && !selectedPatientId) {
      setErrorMsg('Silakan pilih pasien lama dari daftar di atas terlebih dahulu.');
      return;
    }

    if (bookingTab === 'NEW' && (!fullName.trim() || !whatsapp.trim())) {
      setErrorMsg('Nama lengkap dan nomor WhatsApp wajib diisi.');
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
      setErrorMsg('Silakan pilih salah satu sesi jam praktek yang tersedia.');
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
          patient_id: selectedPatientId,
          full_name: fullName.trim(),
          whatsapp: whatsapp.trim(),
          age: age ? parseInt(age, 10) : null,
          address: address.trim() || null,
          complaint_summary: complaintSummary.trim() || null,
          complaint_mode: complaintMode,
          package_type: packageType,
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
        throw new Error(data.error || 'Gagal menyimpan booking manual.');
      }

      onSuccess();

      if (openEmrAfterSave) {
        const domain = data.clinic_domain === 'hipnoterapi' ? 'hipnoterapi' : 'totok_saraf';
        const targetId = data.domain_patient_id || data.patient?.id;
        const apptId = data.appointment_id || data.appointment?.id;
        onClose();
        if (targetId) {
          router.push(
            `/admin/clinic/${domain}/patients/${targetId}${apptId ? `?appointmentId=${apptId}` : ''}`
          );
        }
        return;
      }

      if (data.wa_delivery && data.appointment?.id && !skipWaTicket) {
        setBookingResult({
          appointmentId: data.appointment.id,
          patientName: data.patient?.full_name || fullName.trim(),
          patientWa: data.patient?.whatsapp || whatsapp.trim(),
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
    await submitManualBooking(false);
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
      setErrorMsg(`Gagal kirim ulang: ${(err as Error).message}`);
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
      <div className="relative w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-klinik-border max-h-[92vh] flex flex-col my-auto">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-klinik-primary text-white">
              <Calendar className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-klinik-primary">
                Tambah Reservasi Jadwal Manual
              </h2>
              <p className="text-[11px] text-klinik-muted">
                Pilih tab Pasien Baru atau Pasien Lama (5 detik, tanpa ketik ulang — WITA)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        {bookingResult ? (
          <>
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 flex items-start gap-3">
                <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0 mt-0.5" />
                <div className="text-xs space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-bold text-emerald-950 text-sm">
                      Jadwal Tersimpan: {bookingResult.patientName}
                    </span>
                    {bookingResult.visitNumber >= 2 && (
                      <span className="rounded-full bg-emerald-700 px-2 py-0.5 text-[10px] font-bold text-white">
                        Kunjungan ke-{bookingResult.visitNumber}
                      </span>
                    )}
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

              {/* Honest WA Delivery Status Banner */}
              {bookingResult.waDelivery.sent ? (
                <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3 py-1 text-xs font-bold text-white">
                    <Check className="h-3.5 w-3.5" />
                    <span>Tiket WA Terkirim</span>
                  </div>
                  <p className="text-xs text-emerald-900">
                    Tiket konfirmasi digital berhasil dikirim ke WhatsApp pasien via gateway Fonnte.
                  </p>
                </div>
              ) : bookingResult.waDelivery.status === 'SKIPPED' ? (
                <div className="rounded-xl border border-gray-200 bg-gray-50 p-4 space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-gray-200 px-3 py-1 text-xs font-bold text-gray-700">
                    <span>Mode Silent — Tiket WA Tidak Dikirim Otomatis</span>
                  </div>
                  <p className="text-xs text-gray-600">
                    Reminder H-1 & H-2 jam tetap terjadwal. Anda tetap bisa mengirim tiket manual di bawah bila diperlukan.
                  </p>
                </div>
              ) : (
                <div className="rounded-xl border border-red-300 bg-red-50 p-4 space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-3 py-1 text-xs font-bold text-white">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      <span>
                        {bookingResult.waDelivery.status === 'QUEUED_RETRY'
                          ? 'Tiket WA Tertunda (Masuk Antrean Retry)'
                          : 'Tiket WA Gagal Terkirim'}
                      </span>
                    </span>
                  </div>
                  {bookingResult.waDelivery.error_detail && (
                    <p className="text-xs font-mono text-red-800 bg-white/80 rounded-lg border border-red-200 p-2">
                      Penyebab: {bookingResult.waDelivery.error_detail}
                    </p>
                  )}
                  <p className="text-[11px] text-red-900">
                    Gunakan tombol di bawah untuk kirim ulang via bot atau kirim 1-klik langsung dari WhatsApp HP Anda agar pasien tidak menunggu.
                  </p>
                </div>
              )}

              {/* Rescue Action Buttons */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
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
                  <span>{isResending ? 'Mengirim...' : 'Kirim Ulang via Bot'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleCopyTicket}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-gray-300 bg-white px-3 py-2.5 text-xs font-bold text-gray-700 hover:bg-gray-50 transition"
                >
                  {copiedTicket ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      <span className="text-emerald-700">Teks Tersalin!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Salin Teks Tiket</span>
                    </>
                  )}
                </button>
              </div>

              <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 space-y-1">
                <div className="text-[11px] font-bold text-gray-600">Pratinjau Teks Tiket:</div>
                <pre className="whitespace-pre-wrap font-sans text-[11px] text-gray-700 max-h-40 overflow-y-auto">
                  {bookingResult.waDelivery.ticket_text}
                </pre>
              </div>
            </div>

            <div className="flex items-center justify-end border-t border-gray-100 px-6 py-4 bg-gray-50/50 rounded-b-2xl">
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
            {/* 2 Clear Mode Tabs at the Very Top */}
            <div className="grid grid-cols-2 border-b border-gray-100 bg-gray-50/70 px-6 pt-3 gap-2">
              <button
                type="button"
                onClick={() => handleSwitchTab('NEW')}
                className={`flex items-center justify-center gap-1.5 rounded-t-xl border-b-2 px-3 py-2.5 text-xs font-extrabold transition ${
                  bookingTab === 'NEW'
                    ? 'border-klinik-primary bg-white text-klinik-primary shadow-2xs'
                    : 'border-transparent text-gray-500 hover:text-gray-700'
                }`}
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>Pasien Baru</span>
              </button>

              <button
                type="button"
                onClick={() => handleSwitchTab('EXISTING')}
                className={`flex items-center justify-center gap-1.5 rounded-t-xl border-b-2 px-3 py-2.5 text-xs font-extrabold transition ${
                  bookingTab === 'EXISTING'
                    ? 'border-emerald-700 bg-white text-emerald-800 shadow-2xs'
                    : 'border-transparent text-gray-500 hover:text-gray-700'
                }`}
              >
                <Repeat className="h-3.5 w-3.5 text-emerald-600" />
                <span>Pasien Lama (Tanpa Ketik Ulang)</span>
              </button>
            </div>

            {/* Scrollable Form Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              {errorMsg && (
                <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                  <AlertCircle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* TAB 2: PASIEN LAMA — Instant Search + 8 Latest Patients 1-Click Picker */}
              {bookingTab === 'EXISTING' && (
                <div className="space-y-2.5">
                  {selectedPatientId ? (
                    <div className="flex items-center justify-between rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-3 text-xs text-emerald-900">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-700 text-white">
                          <UserCheck className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <strong className="text-sm text-emerald-950 truncate">
                              {fullName}
                            </strong>
                            <span className="inline-flex items-center gap-1 rounded-full bg-klinik-primary px-2 py-0.5 text-[10px] font-bold text-white">
                              <Sparkles className="h-2.5 w-2.5 text-klinik-gold" />
                              <span>Kunjungan ke-{nextVisitNumber}</span>
                            </span>
                          </div>
                          <div className="font-mono text-[11px] text-emerald-800">
                            {whatsapp}
                            {age ? ` • ${age} Thn` : ''}
                            {address ? ` • ${address}` : ''}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleClearSelectedPatient}
                        className="text-[11px] text-emerald-800 underline font-bold hover:text-emerald-950 shrink-0 ml-2"
                      >
                        Ganti Pasien
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <label className="block text-xs font-bold text-gray-800">
                        Cari & Pilih Pasien Lama (1-Klik Otomatis Isi Semua Data)
                      </label>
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
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Ketik nama atau 4 digit WA..."
                          className="w-full rounded-xl border border-gray-200 py-2.5 pl-9 pr-3 text-xs focus:border-klinik-primary focus:outline-hidden focus:ring-1 focus:ring-klinik-primary"
                        />
                      </div>

                      <div className="text-[11px] font-semibold text-gray-500">
                        {searchQuery.trim()
                          ? `Hasil Pencarian (${searchResults.length})`
                          : 'Pasien Terbaru (Klik untuk langsung pilih):'}
                      </div>

                      {isSearching && searchResults.length === 0 ? (
                        <div className="py-6 text-center text-xs text-gray-400 flex items-center justify-center gap-2">
                          <Loader2 className="h-4 w-4 animate-spin text-klinik-primary" />
                          <span>Memuat daftar pasien terbaru...</span>
                        </div>
                      ) : searchResults.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-gray-200 py-6 text-center text-xs text-gray-400">
                          Tidak ditemukan pasien yang cocok.
                        </div>
                      ) : (
                        <div className="rounded-xl border border-gray-200 bg-white shadow-2xs overflow-hidden divide-y divide-gray-100 max-h-60 overflow-y-auto">
                          {searchResults.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => handleSelectPatient(p)}
                              className="w-full text-left px-3.5 py-2.5 text-xs hover:bg-emerald-50/60 flex items-start justify-between gap-2 transition"
                            >
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-bold text-gray-900">{p.full_name}</span>
                                  <span className="rounded-full bg-teal-50 border border-teal-200 px-1.5 py-0.5 text-[9px] font-bold text-teal-800">
                                    {(p.visit_count || 0) > 0
                                      ? `${p.visit_count}x Kunjungan`
                                      : 'Terdaftar'}
                                  </span>
                                </div>
                                <div className="text-[11px] text-gray-500 font-mono">
                                  {p.wa_number || p.whatsapp}
                                  {p.age ? ` • ${p.age} thn` : ''}
                                </div>
                                {p.last_complaint && (
                                  <div className="text-[10px] text-gray-500 truncate max-w-sm">
                                    Keluhan terakhir: {p.last_complaint}
                                  </div>
                                )}
                              </div>
                              <div className="text-right shrink-0 space-y-0.5">
                                {p.last_service_label && (
                                  <span className="inline-block rounded-md bg-gray-100 px-1.5 py-0.5 text-[9px] font-bold text-gray-700">
                                    {p.last_service_label}
                                  </span>
                                )}
                                {p.last_visit_date && (
                                  <div className="text-[10px] text-gray-400">
                                    {new Date(p.last_visit_date).toLocaleDateString('id-ID', {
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
                  )}
                </div>
              )}

              <form id="manual-booking-form" onSubmit={handleSubmit} className="space-y-4">
                {/* Identity Inputs: Shown for Pasien Baru, or collapsed cleanly when Pasien Lama is locked */}
                {bookingTab === 'NEW' && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-gray-700 mb-1">
                          Nama Lengkap <span className="text-red-500">*</span>
                        </label>
                        <div className="relative">
                          <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                            <User className="h-4 w-4 text-gray-400" />
                          </div>
                          <input
                            type="text"
                            required
                            value={fullName}
                            onChange={(e) => setFullName(e.target.value)}
                            placeholder="Contoh: Pak Herman"
                            className="w-full rounded-xl border border-gray-200 py-2 pl-9 pr-3 text-xs focus:border-klinik-primary focus:outline-hidden focus:ring-1 focus:ring-klinik-primary"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-gray-700 mb-1">
                          Nomor WhatsApp <span className="text-red-500">*</span>
                        </label>
                        <div className="relative">
                          <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                            <Phone className="h-4 w-4 text-gray-400" />
                          </div>
                          <input
                            type="tel"
                            required
                            value={whatsapp}
                            onChange={(e) => setWhatsapp(e.target.value)}
                            placeholder="081xxxxxxxx"
                            className="w-full rounded-xl border border-gray-200 py-2 pl-9 pr-3 text-xs font-mono focus:border-klinik-primary focus:outline-hidden focus:ring-1 focus:ring-klinik-primary"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-gray-700 mb-1">
                          Usia (Tahun)
                        </label>
                        <input
                          type="number"
                          min="1"
                          max="120"
                          value={age}
                          onChange={(e) => setAge(e.target.value)}
                          placeholder="Misal: 48"
                          className="w-full rounded-xl border border-gray-200 py-2 px-3 text-xs focus:border-klinik-primary focus:outline-hidden focus:ring-1 focus:ring-klinik-primary"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-xs font-bold text-gray-700 mb-1">
                          Alamat / Wilayah
                        </label>
                        <input
                          type="text"
                          value={address}
                          onChange={(e) => setAddress(e.target.value)}
                          placeholder="Contoh: Panakkukang / Batua"
                          className="w-full rounded-xl border border-gray-200 py-2 px-3 text-xs focus:border-klinik-primary focus:outline-hidden focus:ring-1 focus:ring-klinik-primary"
                        />
                      </div>
                    </div>
                  </>
                )}

                {/* Pilihan Layanan & Paket Terapi */}
                <div className="space-y-2.5">
                  <label className="block text-xs font-bold text-gray-700">
                    Pilihan Layanan & Paket (Totok Saraf / Hipnoterapi Klinis)
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {(
                      [
                        {
                          key: 'SINGLE_150K',
                          title: 'Totok Saraf — 1 Sesi',
                          price: 'Rp 150.000',
                          desc: '1x Terapi Fisik (60 mnt)',
                        },
                        {
                          key: 'PACKAGE_3X_400K',
                          title: 'Totok Saraf — Paket 3 Sesi',
                          price: 'Rp 400.000',
                          desc: 'Hemat Rp 50rb (3x kunjungan)',
                        },
                        {
                          key: 'HIPNOTERAPI_KONSULTASI',
                          title: 'Hipnoterapi — Konsultasi',
                          price: 'Rp 300.000',
                          desc: 'Asesmen Mendalam (90 mnt)',
                        },
                        {
                          key: 'HIPNOTERAPI_LENGKAP',
                          title: 'Hipnoterapi — Sesi Lengkap',
                          price: 'Rp 600.000',
                          desc: 'Konsultasi + Konseling + Hipno (2 jam)',
                        },
                        {
                          key: 'HIPNOTERAPI_PAKET_3',
                          title: 'Hipnoterapi — Paket 3 Sesi',
                          price: 'Rp 1.500.000',
                          desc: '3x Sesi Lengkap + Pendampingan 21 Hari',
                        },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => {
                          setPackageType(opt.key);
                          if (!opt.key.startsWith('HIPNOTERAPI') && sessionFormat === 'ONLINE') {
                            setSessionFormat('OFFLINE');
                          }
                        }}
                        className={`rounded-xl p-3 text-left border transition ${
                          packageType === opt.key
                            ? 'border-klinik-primary bg-emerald-50/50 ring-1 ring-klinik-primary'
                            : 'border-gray-200 bg-white hover:bg-gray-50'
                        }`}
                      >
                        <div className="font-bold text-xs text-klinik-primary">{opt.title}</div>
                        <div className="text-[11px] font-bold text-emerald-700">{opt.price}</div>
                        <div className="text-[10px] text-gray-400">{opt.desc}</div>
                      </button>
                    ))}
                  </div>

                  {/* Format Sesi: Klinik / Online (Hipno) / Homecare (Manual Fee) */}
                  <div className="space-y-2 pt-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-bold text-gray-600">Format Sesi:</span>
                      {(activeCategory === 'HIPNOTERAPI'
                        ? (['OFFLINE', 'ONLINE', 'HOMECARE'] as const)
                        : (['OFFLINE', 'HOMECARE'] as const)
                      ).map((fmt) => (
                        <button
                          key={fmt}
                          type="button"
                          onClick={() => setSessionFormat(fmt)}
                          className={`rounded-lg px-3 py-1.5 text-[11px] font-bold border transition ${
                            sessionFormat === fmt
                              ? fmt === 'HOMECARE'
                                ? 'border-orange-500 bg-orange-50 text-orange-800 ring-1 ring-orange-400'
                                : fmt === 'ONLINE'
                                ? 'border-indigo-600 bg-indigo-50 text-indigo-800'
                                : 'border-klinik-primary bg-emerald-50 text-klinik-primary'
                              : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
                          }`}
                        >
                          {fmt === 'OFFLINE'
                            ? 'Offline (Klinik Makassar)'
                            : fmt === 'ONLINE'
                            ? 'Online (Video Call)'
                            : '🏠 Homecare (Kunjungan Rumah)'}
                        </button>
                      ))}
                    </div>

                    {sessionFormat === 'HOMECARE' && (
                      <div className="rounded-xl border border-orange-200 bg-orange-50/70 p-3 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="text-[11px] font-extrabold text-orange-950">
                            Biaya Homecare (Rp — Isi Manual Sesuai Jarak) <span className="text-red-500">*</span>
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
                          placeholder="Contoh: 250000 (tergantung jarak lokasi pasien)"
                          className="w-full rounded-lg border border-orange-300 bg-white px-3 py-2 text-xs font-mono font-bold text-orange-950 focus:border-orange-500 focus:outline-hidden focus:ring-1 focus:ring-orange-400"
                        />
                        <p className="text-[10px] text-orange-800/90">
                          Tarif ini akan dicatat otomatis pada jadwal, tiket WhatsApp, dan nominal kas saat sesi selesai. Pastikan alamat pasien lengkap di atas.
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Pemilihan Tanggal & Sesi Jam (WITA) — Reguler vs Urgent / Jam Bebas */}
                <div className="space-y-3 pt-2 border-t border-gray-100">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setIsUrgentMode(false);
                        setSkipWaTicket(false);
                      }}
                      className={`flex items-center justify-center gap-1.5 rounded-xl border-2 px-3 py-2 text-xs font-extrabold transition ${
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
                        setCustomTimeWita(nowWita.timeHm);
                        if (selectedDate === nowWita.dateYmd) {
                          setSkipWaTicket(true);
                        }
                      }}
                      className={`flex items-center justify-center gap-1.5 rounded-xl border-2 px-3 py-2 text-xs font-extrabold transition ${
                        isUrgentMode
                          ? 'border-amber-500 bg-amber-50 text-amber-950 shadow-2xs'
                          : 'border-gray-200 bg-white text-gray-600 hover:border-amber-300 hover:bg-amber-50/40'
                      }`}
                    >
                      <Zap className="h-3.5 w-3.5 text-amber-600" />
                      <span>Urgent / Di Luar Jadwal (Jam Bebas)</span>
                    </button>
                  </div>

                  {isUrgentMode ? (
                    <div className="rounded-xl border border-amber-300 bg-amber-50/60 p-3.5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-extrabold text-amber-950">
                          Mode Urgent / Walk-in / Backdate (Bypass Slot & Jam Operasional)
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const nowWita = getCurrentWitaDateAndTime();
                            setSelectedDate(nowWita.dateYmd);
                            setCustomTimeWita(nowWita.timeHm);
                            setSkipWaTicket(true);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-extrabold text-white hover:bg-amber-700 transition"
                        >
                          <Zap className="h-3 w-3" />
                          <span>Sekarang (WITA)</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-bold text-amber-950 mb-1">
                            Tanggal Bebas (Bisa Hari Ini / Backdate / Depan)
                          </label>
                          <input
                            type="date"
                            value={selectedDate}
                            onChange={(e) => {
                              setSelectedDate(e.target.value);
                              if (e.target.value === getCurrentWitaDateAndTime().dateYmd) {
                                setSkipWaTicket(true);
                              }
                            }}
                            className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-bold focus:border-amber-600 focus:outline-hidden"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-amber-950 mb-1">
                            Jam Bebas (WITA)
                          </label>
                          <input
                            type="time"
                            value={customTimeWita}
                            onChange={(e) => setCustomTimeWita(e.target.value)}
                            className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-mono font-bold focus:border-amber-600 focus:outline-hidden"
                          />
                        </div>
                      </div>

                      <label className="flex items-start gap-2 cursor-pointer text-xs text-amber-950 pt-1">
                        <input
                          type="checkbox"
                          checked={skipWaTicket}
                          onChange={(e) => setSkipWaTicket(e.target.checked)}
                          className="mt-0.5 h-4 w-4 rounded-sm border-amber-400 text-amber-700 focus:ring-amber-600"
                        />
                        <span className="font-bold">
                          Pasien sudah di klinik (tidak perlu kirim tiket WA)
                        </span>
                      </label>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
                          <Clock className="h-4 w-4 text-klinik-primary" />
                          <span>Pilih Tanggal & Sesi Jam (WITA)</span>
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

                      {/* Quick 1-Tap Date Shortcuts */}
                      <div className="grid grid-cols-4 gap-1.5">
                        {dateShortcuts.map((sc) => {
                          const isActive = selectedDate === sc.dateStr;
                          return (
                            <button
                              key={sc.label}
                              type="button"
                              onClick={() => setSelectedDate(sc.dateStr)}
                              className={`rounded-xl py-1.5 px-2 text-center border transition ${
                                isActive
                                  ? 'border-klinik-primary bg-klinik-primary text-white shadow-2xs'
                                  : 'border-gray-200 bg-white text-gray-700 hover:border-klinik-primary hover:bg-emerald-50/40'
                              }`}
                            >
                              <div className="text-[11px] font-extrabold">{sc.label}</div>
                              <div
                                className={`text-[10px] ${
                                  isActive ? 'text-emerald-100' : 'text-gray-400'
                                }`}
                              >
                                {new Date(`${sc.dateStr}T12:00:00+08:00`).toLocaleDateString('id-ID', {
                                  day: 'numeric',
                                  month: 'short',
                                })}
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      {/* Slots buttons */}
                      {isLoadingSlots ? (
                        <div className="py-6 text-center text-xs text-gray-400 flex items-center justify-center gap-2">
                          <Loader2 className="h-4 w-4 animate-spin text-klinik-primary" />
                          <span>Memeriksa ketersediaan sesi...</span>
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
                                className={`rounded-xl p-3 text-center border transition relative ${
                                  isSelected
                                    ? 'border-klinik-primary bg-klinik-primary text-white shadow-xs'
                                    : isDisabled
                                    ? 'border-gray-100 bg-gray-100 text-gray-400 cursor-not-allowed opacity-65'
                                    : 'border-gray-200 bg-white hover:border-klinik-primary hover:bg-emerald-50/30 text-gray-800'
                                }`}
                              >
                                <div className="text-[11px] font-bold">
                                  {s.session_name || 'Sesi Praktek'}
                                </div>
                                <div className="text-sm font-black font-mono mt-0.5">
                                  {s.time_label}
                                </div>
                                <div className="text-[10px] mt-1 font-semibold">
                                  {isDisabled
                                    ? s.reason === 'BOOKED'
                                      ? 'Sudah Terisi'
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
                    </>
                  )}
                </div>

                {/* Checkbox Opsional: Termasuk Paket 3 Sesi (Sudah Lunas) */}
                {(bookingTab === 'EXISTING' || selectedPatientId) && (
                  <div className="rounded-xl border border-purple-200 bg-purple-50/60 p-3">
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isPackageSession}
                        onChange={(e) => setIsPackageSession(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded-sm border-purple-300 text-purple-700 focus:ring-purple-600"
                      />
                      <div className="text-xs">
                        <span className="font-bold text-purple-950 flex items-center gap-1">
                          <BadgeCheck className="h-3.5 w-3.5 text-purple-700" />
                          <span>Termasuk Paket 3 Sesi (Sudah Lunas)</span>
                        </span>
                        <p className="text-[11px] text-purple-800/90 mt-0.5">
                          Otomatis menandai sesi ke-{nextVisitNumber} sebagai bagian paket lunas & tiket WA tidak menagih ulang tarif penuh.
                        </p>
                      </div>
                    </label>
                  </div>
                )}

                {/* Catatan Keluhan Pasien (+ Toggle Keluhan Baru vs Lanjutan untuk Pasien Lama) */}
                <div className="pt-1 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
                      <FileText className="h-3.5 w-3.5 text-gray-400" />
                      <span>Catatan Keluhan / Fokus Kunjungan Ini</span>
                    </label>
                    {(bookingTab === 'EXISTING' || selectedPatientId) && (
                      <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => {
                            setComplaintMode('keluhan_baru');
                            setComplaintSummary('');
                          }}
                          className={`rounded-md px-2.5 py-1 font-bold transition ${
                            complaintMode === 'keluhan_baru'
                              ? 'bg-emerald-700 text-white'
                              : 'text-gray-600 hover:bg-gray-100'
                          }`}
                        >
                          Keluhan Baru / Berbeda
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setComplaintMode('lanjutan');
                            if (!complaintSummary.trim() && rememberedLastComplaint) {
                              setComplaintSummary(rememberedLastComplaint);
                            }
                          }}
                          className={`rounded-md px-2.5 py-1 font-bold transition ${
                            complaintMode === 'lanjutan'
                              ? 'bg-teal-700 text-white'
                              : 'text-gray-600 hover:bg-gray-100'
                          }`}
                        >
                          Lanjutan Keluhan Sebelumnya
                        </button>
                      </div>
                    )}
                  </div>
                  <textarea
                    rows={2}
                    value={complaintSummary}
                    onChange={(e) => setComplaintSummary(e.target.value)}
                    placeholder={
                      complaintMode === 'keluhan_baru'
                        ? 'Ketik keluhan baru untuk kunjungan ini...'
                        : 'Contoh: Evaluasi pinggang sesi ke-2 / datang jam 16.00'
                    }
                    className="w-full rounded-xl border border-gray-200 p-2.5 text-xs focus:border-klinik-primary focus:outline-hidden focus:ring-1 focus:ring-klinik-primary"
                  />
                </div>

                {/* Checkbox Kirim WA Notifikasi (disembunyikan jika skipWaTicket aktif) */}
                {!(isUrgentMode && skipWaTicket) && (
                  <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-3">
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={sendWa}
                        onChange={(e) => setSendWa(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded-sm border-gray-300 text-klinik-primary focus:ring-klinik-primary"
                      />
                      <div className="text-xs">
                        <span className="font-bold text-blue-950 flex items-center gap-1">
                          <Send className="h-3 w-3 text-blue-600" />
                          Kirim tiket konfirmasi jadwal langsung via WhatsApp
                        </span>
                        <p className="text-[11px] text-blue-800/80 mt-0.5">
                          Tiket konfirmasi langsung dikirim ke WhatsApp pasien saat disimpan. Pengingat otomatis H-1 & H-2 jam tetap dijadwalkan untuk semua booking aktif.
                        </p>
                      </div>
                    </label>
                  </div>
                )}
              </form>
            </div>

            {/* Footer Actions */}
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-gray-100 px-6 py-4 bg-gray-50/50 rounded-b-2xl">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="rounded-xl border border-gray-200 px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 transition disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="submit"
                form="manual-booking-form"
                disabled={
                  isSubmitting ||
                  (!isUrgentMode && !selectedSlotStart) ||
                  (isUrgentMode && (!selectedDate || !customTimeWita)) ||
                  (bookingTab === 'EXISTING' && !selectedPatientId) ||
                  (sessionFormat === 'HOMECARE' && customHomecareFee.replace(/\D/g, '') === '')
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-700 bg-white px-4 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-50 transition disabled:opacity-50"
              >
                {isSubmitting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                <span>Simpan Jadwal</span>
              </button>
              <button
                type="button"
                onClick={() => submitManualBooking(true)}
                disabled={
                  isSubmitting ||
                  (!isUrgentMode && !selectedSlotStart) ||
                  (isUrgentMode && (!selectedDate || !customTimeWita)) ||
                  (bookingTab === 'EXISTING' && !selectedPatientId) ||
                  (sessionFormat === 'HOMECARE' && customHomecareFee.replace(/\D/g, '') === '')
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-klinik-primary px-4 py-2 text-xs font-extrabold text-white shadow-xs hover:bg-klinik-primaryLight transition disabled:opacity-50"
              >
                {isSubmitting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FolderOpen className="h-3.5 w-3.5 text-klinik-gold" />
                )}
                <span>Simpan & Langsung Buka Rekam Medis (EMR)</span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
