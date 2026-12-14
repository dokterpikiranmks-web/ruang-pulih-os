'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  Calendar,
  Clock,
  User,
  Phone,
  AlertCircle,
  Loader2,
  CheckCircle2,
  MessageCircle,
  Video,
  Building2,
  ShieldCheck,
} from 'lucide-react';
import { trackPixelEvent } from '@/lib/utils/meta-pixel';
import { getStoredUTM } from '@/lib/utils/utm';
import { buildClinicWaUrl } from '@/lib/config/clinic';
import {
  SERVICE_PACKAGE_CATALOG,
  type ServiceCategory,
  type ServicePackageKey,
  type SessionFormat,
} from '@/lib/utils/service-meta';
import { getWITAParts } from '@/lib/utils/timezone';

export interface BookingSuccessData {
  appointment_id: string;
  patient_id: string;
  full_name: string;
  whatsapp: string;
  package_type: string;
  service_key?: ServicePackageKey;
  service_label?: string;
  service_category?: ServiceCategory;
  session_format?: SessionFormat;
  price_idr?: number;
  duration_minutes?: number;
  slot_start: string;
  slot_end: string;
  time_formatted: string;
  magic_token?: string;
  pin_last4?: string;
  location: string;
}

export interface SlotBookingFormProps {
  selectedServiceKey: ServicePackageKey;
  selectedSessionFormat: SessionFormat;
  initialComplaint?: string;
  onServiceChange: (key: ServicePackageKey) => void;
  onFormatChange: (format: SessionFormat) => void;
  onSuccess: (bookingData: BookingSuccessData) => void;
}

interface SlotItem {
  slot_start: string;
  slot_end: string;
  session_name?: string;
  time_label: string;
  available: boolean;
  reason: 'BOOKED' | 'PAST' | null;
  allowed_formats?: Array<'OFFLINE' | 'ONLINE'>;
}

const QUICK_COMPLAINT_CHIPS = [
  'Pinggang / Saraf Kejepit',
  'Kebas / Kesemutan',
  'Leher / Bahu Kaku',
  'Tensi / Gula Darah',
  'Lambung / Cemas / Tidur',
];

const TOTOK_KEYS: ServicePackageKey[] = ['SINGLE_150K', 'PACKAGE_3X_400K'];
const HIPNO_KEYS: ServicePackageKey[] = [
  'HIPNOTERAPI_KONSULTASI',
  'HIPNOTERAPI_LENGKAP',
  'HIPNOTERAPI_PAKET_3',
];

export default function SlotBookingForm({
  selectedServiceKey,
  selectedSessionFormat,
  initialComplaint = '',
  onServiceChange,
  onFormatChange,
  onSuccess,
}: SlotBookingFormProps) {
  const activeServiceDef =
    SERVICE_PACKAGE_CATALOG[selectedServiceKey] || SERVICE_PACKAGE_CATALOG.SINGLE_150K;
  const activeCategory: ServiceCategory = activeServiceDef.category;

  // Generate next 7 days in WITA-friendly format ("Min, 6 Des")
  const [availableDates] = useState(() => {
    const dates: Array<{ dateStr: string; dayLabel: string; dateLabel: string; isToday: boolean }> =
      [];
    const now = new Date();
    const dayNames = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
    const monthNames = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'Mei',
      'Jun',
      'Jul',
      'Agu',
      'Sep',
      'Okt',
      'Nov',
      'Des',
    ];

    for (let i = 0; i < 7; i++) {
      const targetTime = new Date(now.getTime() + i * 24 * 60 * 60 * 1000);
      const wita = getWITAParts(targetTime);
      const year = wita.year;
      const month = String(wita.month).padStart(2, '0');
      const day = String(wita.day).padStart(2, '0');
      const dateStr = `${year}-${month}-${day}`;

      dates.push({
        dateStr,
        dayLabel: i === 0 ? 'Hari Ini' : dayNames[wita.dayOfWeek],
        dateLabel: `${wita.day} ${monthNames[wita.month - 1]}`,
        isToday: i === 0,
      });
    }
    return dates;
  });

  const [selectedDate, setSelectedDate] = useState(availableDates[0].dateStr);
  const [slots, setSlots] = useState<SlotItem[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<SlotItem | null>(null);
  const [isLoadingSlots, setIsLoadingSlots] = useState(false);
  const [slotsError, setSlotsError] = useState<string | null>(null);

  // Step 3: Only 3 simple inputs
  const [fullName, setFullName] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [selectedComplaintChip, setSelectedComplaintChip] = useState<string>(initialComplaint || '');
  const [complaintNote, setComplaintNote] = useState(initialComplaint || '');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (initialComplaint) {
      setComplaintNote(initialComplaint);
      if (QUICK_COMPLAINT_CHIPS.includes(initialComplaint)) {
        setSelectedComplaintChip(initialComplaint);
      }
    }
  }, [initialComplaint]);

  // Fetch real-time slots based on selected date + service category
  const fetchSlots = useCallback(async (dateStr: string, category: ServiceCategory) => {
    setIsLoadingSlots(true);
    setSlotsError(null);
    setSelectedSlot(null);

    try {
      const res = await fetch(`/api/appointments/slots?date=${dateStr}&service=${category}`, {
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal memuat jadwal yang tersedia.');
      }
      setSlots(data.slots || []);
    } catch (err) {
      setSlotsError((err as Error).message);
    } finally {
      setIsLoadingSlots(false);
    }
  }, []);

  useEffect(() => {
    fetchSlots(selectedDate, activeCategory);
  }, [selectedDate, activeCategory, fetchSlots]);

  // Clear selected slot if format changes to ONLINE and current slot doesn't support ONLINE
  useEffect(() => {
    if (
      activeCategory === 'HIPNOTERAPI' &&
      selectedSessionFormat === 'ONLINE' &&
      selectedSlot?.allowed_formats &&
      !selectedSlot.allowed_formats.includes('ONLINE')
    ) {
      setSelectedSlot(null);
    }
  }, [activeCategory, selectedSessionFormat, selectedSlot]);

  const handleCategorySwitch = (cat: ServiceCategory) => {
    if (cat === 'TOTOK_SARAF') {
      onServiceChange('SINGLE_150K');
      onFormatChange('OFFLINE');
    } else {
      onServiceChange('HIPNOTERAPI_LENGKAP');
    }
  };

  const handleChipClick = (chip: string) => {
    if (selectedComplaintChip === chip) {
      setSelectedComplaintChip('');
      if (complaintNote === chip) setComplaintNote('');
    } else {
      setSelectedComplaintChip(chip);
      setComplaintNote(chip);
    }
  };

  const handleWaHelpClick = () => {
    const utm = getStoredUTM();
    const refCode = utm.utm_content || utm.utm_campaign || utm.utm_source || 'web_direct';
    trackPixelEvent('Lead', { content_name: 'wa_express_web' }, 'lead_wa_express');
    const text = `Halo Admin Ruang Pulih Makassar, saya melihat website dan ingin dibantu memilih jadwal sesi ${
      activeCategory === 'HIPNOTERAPI' ? 'Hipnoterapi Klinis' : 'Totok Saraf'
    }.\n\n[Sumber: Website | Ref: ${refCode}]`;
    window.open(buildClinicWaUrl(text), '_blank', 'noopener,noreferrer');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!selectedSlot) {
      setFormError('Silakan ketuk salah satu jam yang tersedia pada Langkah 2.');
      return;
    }

    if (!fullName.trim() || fullName.trim().length < 2) {
      setFormError('Mohon isi Nama Lengkap Anda (minimal 2 huruf).');
      return;
    }

    const digitsOnly = whatsapp.replace(/\D/g, '');
    if (digitsOnly.length < 10 || digitsOnly.length > 14) {
      setFormError(
        'Nomor WhatsApp mohon diisi 10–14 digit (contoh: 081234567890 atau 6281234567890).'
      );
      return;
    }

    // Privacy-safe Meta Pixel InitiateCheckout event
    const genericContent =
      activeServiceDef.dbPackageType === 'PACKAGE_3X_400K' ? 'program_b' : 'program_a';
    trackPixelEvent(
      'InitiateCheckout',
      {
        content_name: genericContent,
        value: activeServiceDef.priceIdr,
        currency: 'IDR',
      },
      `checkout_${selectedSlot.slot_start}_${digitsOnly.slice(-4)}`
    );

    setIsSubmitting(true);

    try {
      const utm = getStoredUTM();
      const res = await fetch('/api/appointments/book', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          full_name: fullName.trim(),
          whatsapp: whatsapp.trim(),
          address: 'Makassar',
          complaint_summary:
            complaintNote.trim() || selectedComplaintChip || 'Asesmen langsung di klinik',
          package_type: activeServiceDef.dbPackageType,
          service_key: selectedServiceKey,
          session_format: activeCategory === 'HIPNOTERAPI' ? selectedSessionFormat : 'OFFLINE',
          slot_start: selectedSlot.slot_start,
          disclaimer_accepted: true,
          utm_source: utm.utm_source,
          utm_medium: utm.utm_medium,
          utm_campaign: utm.utm_campaign,
          utm_content: utm.utm_content,
          fbclid: utm.fbclid,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        if (res.status === 409) {
          setFormError(
            data.error ||
              'Maaf, slot jam ini baru saja diambil pasien lain. Silakan ketuk jam tersedia lainnya.'
          );
          fetchSlots(selectedDate, activeCategory);
          return;
        }
        throw new Error(data.error || 'Gagal mengunci jadwal. Silakan coba lagi.');
      }

      onSuccess(data.booking);
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const selectedDateObj = availableDates.find((d) => d.dateStr === selectedDate);
  const summaryTimeText = selectedSlot
    ? `${selectedDateObj?.dayLabel}, ${selectedDateObj?.dateLabel} • ${selectedSlot.time_label}`
    : 'Belum dipilih';

  return (
    <div className="rounded-3xl border-2 border-klinik-primary/15 bg-white p-5 sm:p-8 shadow-lg space-y-8">
      {/* Header */}
      <div className="text-center max-w-xl mx-auto space-y-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3.5 py-1 text-xs font-extrabold uppercase tracking-wider text-emerald-900">
          <Clock className="h-3.5 w-3.5" />
          Booking 3-Ketuk • Selesai dalam 30 Detik
        </span>
        <h2 className="text-2xl sm:text-3xl font-black text-klinik-primary leading-tight">
          Kunci Jadwal Terapi Anda Sekarang
        </h2>
        <p className="text-[15px] sm:text-base text-gray-600 leading-relaxed">
          Tanpa bayar DP & tanpa perlu isi formulir medis panjang di HP. Cukup pilih jadwal, isi nama & nomor WA.
        </p>
      </div>

      {/* ================================================================= */}
      {/* LANGKAH 1 — PILIH LAYANAN & PAKET                                 */}
      {/* ================================================================= */}
      <div className="space-y-4">
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-klinik-primary text-xs font-black text-white shrink-0">
            1
          </span>
          <h3 className="text-base sm:text-lg font-extrabold text-klinik-primary">
            Pilih Layanan & Paket
          </h3>
        </div>

        {/* Service Category Toggle */}
        <div className="grid grid-cols-2 gap-2.5 rounded-2xl bg-gray-100 p-1.5">
          <button
            type="button"
            onClick={() => handleCategorySwitch('TOTOK_SARAF')}
            className={`min-h-[48px] rounded-xl px-3 py-2.5 text-sm sm:text-[15px] font-extrabold transition ${
              activeCategory === 'TOTOK_SARAF'
                ? 'bg-klinik-primary text-white shadow-sm'
                : 'text-gray-700 hover:bg-white/70'
            }`}
          >
            Totok Saraf
          </button>
          <button
            type="button"
            onClick={() => handleCategorySwitch('HIPNOTERAPI')}
            className={`min-h-[48px] rounded-xl px-3 py-2.5 text-sm sm:text-[15px] font-extrabold transition ${
              activeCategory === 'HIPNOTERAPI'
                ? 'bg-klinik-primary text-white shadow-sm'
                : 'text-gray-700 hover:bg-white/70'
            }`}
          >
            Hipnoterapi Klinis
          </button>
        </div>

        {/* Package Cards */}
        {activeCategory === 'TOTOK_SARAF' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {TOTOK_KEYS.map((key) => {
              const def = SERVICE_PACKAGE_CATALOG[key];
              const isSelected = selectedServiceKey === key;
              const isPopular = key === 'PACKAGE_3X_400K';
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onServiceChange(key)}
                  className={`relative flex flex-col justify-between rounded-2xl border-2 p-4 text-left transition active:scale-[0.99] ${
                    isSelected
                      ? 'border-klinik-primary bg-emerald-50/70 ring-1 ring-klinik-primary shadow-sm'
                      : 'border-gray-200 bg-white hover:border-klinik-gold/70'
                  }`}
                >
                  {isPopular && (
                    <span className="absolute -top-2.5 right-3 rounded-full bg-klinik-gold px-2.5 py-0.5 text-[11px] font-extrabold text-white shadow-xs">
                      HEMAT Rp 50rb
                    </span>
                  )}
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[15px] font-extrabold text-klinik-primary">
                      {key === 'SINGLE_150K' ? '1 Sesi Awal (60 Menit)' : 'Paket 3 Sesi Pemulihan'}
                    </span>
                    {isSelected && <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />}
                  </div>
                  <div className="mt-1.5 text-lg font-black text-klinik-primary">
                    Rp {def.priceIdr.toLocaleString('id-ID')}
                  </div>
                  <p className="mt-1 text-sm text-gray-600">
                    {key === 'SINGLE_150K'
                      ? 'Asesmen di klinik + totok saraf terarah + Peta Pemulihan 7 Hari'
                      : 'Direkomendasikan untuk keluhan menahun (3× pertemuan terprogram)'}
                  </p>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {HIPNO_KEYS.map((key) => {
                const def = SERVICE_PACKAGE_CATALOG[key];
                const isSelected = selectedServiceKey === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => onServiceChange(key)}
                    className={`flex flex-col justify-between rounded-2xl border-2 p-4 text-left transition active:scale-[0.99] ${
                      isSelected
                        ? 'border-klinik-primary bg-emerald-50/70 ring-1 ring-klinik-primary shadow-sm'
                        : 'border-gray-200 bg-white hover:border-klinik-gold/70'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-extrabold text-klinik-primary leading-snug">
                        {key === 'HIPNOTERAPI_KONSULTASI'
                          ? 'Konsultasi & Pemetaan'
                          : key === 'HIPNOTERAPI_LENGKAP'
                          ? 'Hipnoterapi Lengkap'
                          : 'Paket 3 Sesi Intensif'}
                      </span>
                      {isSelected && <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />}
                    </div>
                    <div className="mt-2 text-lg font-black text-klinik-primary">
                      Rp {def.priceIdr.toLocaleString('id-ID')}
                    </div>
                    <p className="mt-1 text-xs sm:text-sm text-gray-600">
                      {key === 'HIPNOTERAPI_KONSULTASI'
                        ? '90 menit konseling & asesmen'
                        : key === 'HIPNOTERAPI_LENGKAP'
                        ? '2 jam konseling + hipnoterapi'
                        : '3 sesi + pendampingan 21 hari'}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Format selector for Hipnoterapi (Klinik Makassar vs Online) */}
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3.5 space-y-2">
              <div className="text-sm font-bold text-klinik-primary">
                Pilih Format Sesi Hipnoterapi:
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => onFormatChange('OFFLINE')}
                  className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border-2 px-3 text-sm font-bold transition ${
                    selectedSessionFormat === 'OFFLINE'
                      ? 'border-klinik-primary bg-klinik-primary text-white'
                      : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                  }`}
                >
                  <Building2 className="h-4 w-4 shrink-0" />
                  <span>Klinik Makassar</span>
                </button>
                <button
                  type="button"
                  onClick={() => onFormatChange('ONLINE')}
                  className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border-2 px-3 text-sm font-bold transition ${
                    selectedSessionFormat === 'ONLINE'
                      ? 'border-klinik-primary bg-klinik-primary text-white'
                      : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                  }`}
                >
                  <Video className="h-4 w-4 shrink-0" />
                  <span>Online (Video Call)</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* LANGKAH 2 — PILIH HARI & JAM (WITA)                               */}
      {/* ================================================================= */}
      <div className="space-y-4 border-t border-gray-100 pt-6">
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-klinik-primary text-xs font-black text-white shrink-0">
            2
          </span>
          <h3 className="text-base sm:text-lg font-extrabold text-klinik-primary">
            Pilih Hari & Jam Kedatangan (WITA)
          </h3>
        </div>

        {/* Date Pills (7 Days) */}
        <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
          {availableDates.map((item) => {
            const isSelected = selectedDate === item.dateStr;
            return (
              <button
                key={item.dateStr}
                type="button"
                onClick={() => setSelectedDate(item.dateStr)}
                className={`flex min-h-[58px] flex-col items-center justify-center rounded-xl border-2 px-1.5 py-2 text-center transition active:scale-[0.98] ${
                  isSelected
                    ? 'border-klinik-primary bg-klinik-primary text-white shadow-sm'
                    : 'border-gray-200 bg-white text-klinik-text hover:border-klinik-gold/70 hover:bg-klinik-bg'
                }`}
              >
                <span
                  className={`text-xs font-bold ${
                    isSelected ? 'text-klinik-gold' : 'text-gray-500'
                  }`}
                >
                  {item.dayLabel}
                </span>
                <span className="text-sm font-black mt-0.5">{item.dateLabel}</span>
              </button>
            );
          })}
        </div>

        {/* Time Slots Grid */}
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-sm font-bold text-gray-700">
            <Calendar className="h-4 w-4 text-klinik-gold" />
            <span>Jam Tersedia ({selectedDateObj?.dayLabel}, {selectedDateObj?.dateLabel}):</span>
          </div>

          {isLoadingSlots ? (
            <div className="flex h-24 items-center justify-center rounded-2xl border border-gray-100 bg-gray-50">
              <Loader2 className="h-5 w-5 animate-spin text-klinik-primary" />
              <span className="ml-2.5 text-sm text-gray-600">Memeriksa slot kosong...</span>
            </div>
          ) : slotsError ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700">
              {slotsError}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {slots.map((s) => {
                const isSelected = selectedSlot?.slot_start === s.slot_start;
                const onlineBlocked =
                  activeCategory === 'HIPNOTERAPI' &&
                  selectedSessionFormat === 'ONLINE' &&
                  Array.isArray(s.allowed_formats) &&
                  !s.allowed_formats.includes('ONLINE');

                const isDisabled = !s.available || onlineBlocked;

                if (isDisabled) {
                  return (
                    <div
                      key={s.slot_start}
                      aria-disabled="true"
                      className="flex min-h-[68px] flex-col items-center justify-center rounded-2xl border border-gray-200 bg-gray-100 p-3 text-center opacity-65 cursor-not-allowed"
                    >
                      <span className="text-xs font-bold uppercase tracking-wide text-gray-500">
                        {s.session_name || 'Sesi'}
                      </span>
                      <span className="text-base font-bold text-gray-500 line-through">
                        {s.time_label}
                      </span>
                      <span className="text-xs font-semibold text-gray-500 mt-0.5">
                        {onlineBlocked
                          ? 'Khusus Tatap Muka'
                          : s.reason === 'PAST'
                          ? 'Waktu Lewat'
                          : 'Penuh'}
                      </span>
                    </div>
                  );
                }

                return (
                  <button
                    key={s.slot_start}
                    type="button"
                    onClick={() => setSelectedSlot(s)}
                    className={`flex min-h-[68px] flex-col items-center justify-center rounded-2xl border-2 p-3 text-center transition active:scale-[0.98] ${
                      isSelected
                        ? 'border-klinik-primary bg-emerald-50 text-klinik-primary ring-2 ring-klinik-primary/40 shadow-sm'
                        : 'border-gray-200 bg-white text-klinik-text hover:border-klinik-gold hover:bg-klinik-bg'
                    }`}
                  >
                    <span
                      className={`text-xs font-extrabold uppercase tracking-wide ${
                        isSelected ? 'text-klinik-primary' : 'text-klinik-gold'
                      }`}
                    >
                      {s.session_name || 'Sesi Tersedia'}
                    </span>
                    <span className="text-base font-black text-klinik-primary mt-0.5">
                      {s.time_label}
                    </span>
                    <span className="text-xs font-bold text-emerald-700 mt-0.5">
                      {isSelected ? '✓ Terpilih' : 'Tersedia'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* ================================================================= */}
      {/* LANGKAH 3 — ISI 3 DATA SINGKAT SAJA                               */}
      {/* ================================================================= */}
      <form onSubmit={handleSubmit} className="space-y-5 border-t border-gray-100 pt-6">
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-klinik-primary text-xs font-black text-white shrink-0">
            3
          </span>
          <h3 className="text-base sm:text-lg font-extrabold text-klinik-primary">
            Isi 3 Data Singkat untuk Tiket Jadwal
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* 1. Nama Lengkap */}
          <div>
            <label className="block text-sm font-bold text-klinik-primary mb-1.5">
              Nama Lengkap *
            </label>
            <div className="relative">
              <User className="absolute left-3.5 top-3.5 h-5 w-5 text-gray-400" />
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Contoh: Ibu Hj. Fatimah / Bpk. Hendra"
                className="min-h-[50px] w-full rounded-xl border-2 border-gray-200 bg-white py-3 pl-11 pr-4 text-base text-klinik-text placeholder-gray-400 focus:border-klinik-primary focus:outline-none"
              />
            </div>
          </div>

          {/* 2. Nomor WhatsApp */}
          <div>
            <label className="block text-sm font-bold text-klinik-primary mb-1.5">
              Nomor WhatsApp *
            </label>
            <div className="relative">
              <Phone className="absolute left-3.5 top-3.5 h-5 w-5 text-gray-400" />
              <input
                type="tel"
                required
                value={whatsapp}
                onChange={(e) => setWhatsapp(e.target.value)}
                placeholder="0812xxxxxxxx"
                className="min-h-[50px] w-full rounded-xl border-2 border-gray-200 bg-white py-3 pl-11 pr-4 text-base text-klinik-text placeholder-gray-400 focus:border-klinik-primary focus:outline-none"
              />
            </div>
            <p className="mt-1 text-xs font-medium text-gray-500">
              Tiket konfirmasi dikirim ke nomor ini (format bebas 08... atau 628...)
            </p>
          </div>
        </div>

        {/* 3. Keluhan Utama (Opsional — 1 ketuk chip atau ketik 1 baris) */}
        <div className="space-y-2.5">
          <label className="block text-sm font-bold text-klinik-primary">
            Keluhan Utama <span className="font-normal text-gray-500">(Opsional — cukup ketuk atau ketik 1 baris)</span>
          </label>
          <div className="flex flex-wrap gap-2">
            {QUICK_COMPLAINT_CHIPS.map((chip) => {
              const active = selectedComplaintChip === chip;
              return (
                <button
                  key={chip}
                  type="button"
                  onClick={() => handleChipClick(chip)}
                  className={`min-h-[44px] rounded-xl border-2 px-3.5 py-2 text-sm font-bold transition active:scale-[0.98] ${
                    active
                      ? 'border-emerald-700 bg-emerald-600 text-white shadow-xs'
                      : 'border-gray-200 bg-gray-50 text-gray-800 hover:bg-white hover:border-klinik-primary/50'
                  }`}
                >
                  {active ? '✓ ' : ''}{chip}
                </button>
              );
            })}
          </div>
          <input
            type="text"
            value={complaintNote}
            onChange={(e) => setComplaintNote(e.target.value)}
            placeholder="Atau tulis singkat di sini (contoh: Pinggang sakit saat berdiri lama)..."
            className="min-h-[48px] w-full rounded-xl border-2 border-gray-200 bg-white px-4 py-2.5 text-base text-klinik-text placeholder-gray-400 focus:border-klinik-primary focus:outline-none"
          />
        </div>

        {/* Booking Summary Box Right Above CTA */}
        <div className="rounded-2xl border-2 border-emerald-200 bg-emerald-50/60 p-4 space-y-2 text-sm sm:text-[15px]">
          <div className="flex items-center gap-2 font-extrabold text-klinik-primary">
            <ShieldCheck className="h-5 w-5 text-emerald-700 shrink-0" />
            <span>Ringkasan Jadwal Anda:</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-sm text-gray-800 pt-1">
            <div>
              <span className="block text-xs text-gray-500 font-semibold">Layanan</span>
              <strong className="text-klinik-primary">{activeServiceDef.shortLabel}</strong>
              {activeCategory === 'HIPNOTERAPI' && (
                <span className="block text-xs font-semibold text-emerald-800">
                  ({selectedSessionFormat === 'ONLINE' ? 'Online Video Call' : 'Klinik Makassar'})
                </span>
              )}
            </div>
            <div>
              <span className="block text-xs text-gray-500 font-semibold">Jadwal (WITA)</span>
              <strong className={selectedSlot ? 'text-klinik-primary' : 'text-amber-700'}>
                {summaryTimeText}
              </strong>
            </div>
            <div>
              <span className="block text-xs text-gray-500 font-semibold">Biaya</span>
              <strong className="text-klinik-primary">
                Rp {activeServiceDef.priceIdr.toLocaleString('id-ID')}
              </strong>
              <span className="block text-xs text-gray-500">Dibayar saat kedatangan</span>
            </div>
          </div>
        </div>

        {/* Form Error */}
        {formError && (
          <div className="flex items-start gap-2.5 rounded-xl border border-red-300 bg-red-50 p-3.5 text-sm font-semibold text-red-800">
            <AlertCircle className="h-5 w-5 shrink-0 text-red-600 mt-0.5" />
            <span>{formError}</span>
          </div>
        )}

        {/* Primary Big CTA */}
        <button
          type="submit"
          disabled={isSubmitting}
          className="flex min-h-[58px] w-full items-center justify-center gap-2 rounded-2xl bg-klinik-primary px-6 text-base sm:text-lg font-black text-white shadow-lg transition hover:bg-klinik-primaryLight active:scale-[0.99] disabled:opacity-60"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin text-klinik-gold" />
              <span>Sedang Mengunci Jadwal Anda...</span>
            </>
          ) : (
            <span>Kunci Jadwal Sekarang</span>
          )}
        </button>

        {/* Secondary WA Help */}
        <div className="text-center pt-1">
          <button
            type="button"
            onClick={handleWaHelpClick}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 text-sm font-bold text-emerald-700 hover:text-emerald-800 hover:underline"
          >
            <MessageCircle className="h-4 w-4 text-emerald-600" />
            <span>Butuh bantuan pilih jam? Chat Admin via WhatsApp</span>
          </button>
        </div>
      </form>
    </div>
  );
}
