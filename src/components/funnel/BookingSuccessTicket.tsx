'use client';

import { useEffect } from 'react';
import {
  CheckCircle2,
  MapPin,
  Calendar,
  Clock,
  User,
  Phone,
  ExternalLink,
  MessageCircle,
  ShieldCheck,
  Sparkles,
  RotateCcw,
} from 'lucide-react';
import { trackPixelEvent } from '@/lib/utils/meta-pixel';
import { buildClinicWaUrl } from '@/lib/config/clinic';
import type { BookingSuccessData } from './SlotBookingForm';

export interface BookingSuccessTicketProps {
  booking: BookingSuccessData;
  onReset?: () => void;
}

export default function BookingSuccessTicket({ booking, onReset }: BookingSuccessTicketProps) {
  const isPackage3X = booking.package_type === 'PACKAGE_3X_400K';
  const resolvedPrice = booking.price_idr || (isPackage3X ? 400000 : 150000);
  const resolvedServiceLabel =
    booking.service_label ||
    (isPackage3X ? 'Totok Saraf — Paket Pemulihan 3 Sesi' : 'Totok Saraf — 1 Sesi Awal (60 Menit)');
  const isOnline = booking.session_format === 'ONLINE';
  const isHipnoterapi = booking.service_category === 'HIPNOTERAPI';

  // Trigger Meta Pixel 'Schedule' event on mount (100% Privacy-Safe: generic content_name & value only)
  useEffect(() => {
    const genericPackageName = isPackage3X ? 'program_b' : 'program_a';
    trackPixelEvent(
      'Schedule',
      {
        content_name: genericPackageName,
        value: resolvedPrice,
        currency: 'IDR',
      },
      `schedule_${booking.appointment_id}`
    );
  }, [booking.appointment_id, isPackage3X, resolvedPrice]);

  const bookingCode = `#RP-${booking.appointment_id.slice(0, 8).toUpperCase()}`;
  const gmapsUrl =
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_LOCATION_URL ||
    process.env.NEXT_PUBLIC_GMAPS_REVIEW_URL ||
    'https://maps.google.com/?q=Ruang+Pulih+Makassar';

  // Double-safety net: pre-filled WA message with confirmed schedule details (no PIN, no /intake/ link)
  const waConfirmMessage = `Halo Admin Ruang Pulih Makassar, saya baru saja mengunci jadwal melalui website:

Kode Tiket: ${bookingCode}
Nama: ${booking.full_name}
Layanan: ${resolvedServiceLabel} (Rp ${resolvedPrice.toLocaleString('id-ID')})
Jadwal (WITA): ${booking.time_formatted}
Format: ${isOnline ? 'Online via Video Call' : 'Klinik — Jl. Batua Raya 10B No. 9, Makassar'}

Mohon simpan jadwal saya ya. Terima kasih.`;

  const waClinicSaveUrl = buildClinicWaUrl(waConfirmMessage);

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6">
      {/* 1. Success Header */}
      <div className="text-center space-y-2">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 shadow-sm">
          <CheckCircle2 className="h-10 w-10 stroke-[2.5]" />
        </div>
        <span className="inline-block rounded-full bg-emerald-600 px-3.5 py-1 text-xs font-extrabold uppercase tracking-wider text-white">
          Jadwal Terkonfirmasi
        </span>
        <h2 className="text-2xl sm:text-3xl font-black text-klinik-primary">
          Alhamdulillah, Tiket Jadwal Anda Sudah Aktif!
        </h2>
        <p className="text-[15px] sm:text-base text-gray-600">
          Slot Anda sudah terkunci resmi di kalender praktisi Ruang Pulih Makassar.
        </p>
      </div>

      {/* 2. Official Digital Ticket Card (NO PIN, NO INTAKE LINK) */}
      <div className="overflow-hidden rounded-3xl border-2 border-klinik-primary/20 bg-white shadow-lg">
        {/* Ticket Top Bar */}
        <div className="flex items-center justify-between bg-klinik-primary px-6 py-4 text-white">
          <div>
            <div className="text-xs font-bold tracking-wider text-klinik-gold uppercase">
              Tiket Digital Resmi
            </div>
            <div className="text-lg font-black">{bookingCode}</div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/25 border border-emerald-400/40 px-3 py-1 text-xs font-extrabold text-emerald-100">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Terkonfirmasi
          </span>
        </div>

        {/* Ticket Body */}
        <div className="p-5 sm:p-6 space-y-5">
          {/* Schedule Highlight */}
          <div className="flex items-start gap-3.5 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
            <Calendar className="h-6 w-6 shrink-0 text-emerald-700 mt-0.5" />
            <div>
              <div className="text-xs font-extrabold uppercase tracking-wider text-emerald-800">
                Hari, Tanggal & Jam (WITA)
              </div>
              <div className="mt-1 text-lg font-black text-klinik-primary">
                {booking.time_formatted}
              </div>
              <div className="flex items-center gap-1.5 text-sm text-gray-700 mt-1">
                <Clock className="h-4 w-4 text-klinik-gold shrink-0" />
                <span>
                  Durasi ± {booking.duration_minutes || 60} menit •{' '}
                  {isOnline ? 'Online via Video Call' : 'Mohon hadir 10 menit lebih awal'}
                </span>
              </div>
            </div>
          </div>

          {/* Patient & Service Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm sm:text-[15px]">
            <div className="flex items-center gap-3 rounded-xl border border-gray-200 bg-gray-50 p-3.5">
              <User className="h-5 w-5 text-klinik-primary shrink-0" />
              <div>
                <span className="text-xs font-semibold text-gray-500 block">Nama Pasien</span>
                <strong className="text-klinik-primary">{booking.full_name}</strong>
              </div>
            </div>

            <div className="flex items-center gap-3 rounded-xl border border-gray-200 bg-gray-50 p-3.5">
              <Phone className="h-5 w-5 text-klinik-primary shrink-0" />
              <div>
                <span className="text-xs font-semibold text-gray-500 block">WhatsApp</span>
                <strong className="text-klinik-primary">{booking.whatsapp}</strong>
              </div>
            </div>
          </div>

          {/* Service & Price */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-2xl border border-gray-200 bg-white p-4">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-gray-500">
                Layanan & Paket Terpilih
              </span>
              <div className="text-base font-extrabold text-klinik-primary mt-0.5">
                {resolvedServiceLabel}
              </div>
            </div>
            <div className="sm:text-right">
              <span className="text-xs font-semibold text-gray-500 block">Tarif Transparan</span>
              <div className="text-lg font-black text-klinik-primary">
                Rp {resolvedPrice.toLocaleString('id-ID')}
              </div>
              <span className="text-xs text-gray-500">(Dibayar saat kedatangan)</span>
            </div>
          </div>

          {/* Location */}
          <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/50 p-4">
            <MapPin className="h-5 w-5 shrink-0 text-klinik-gold mt-0.5" />
            <div className="text-sm sm:text-[15px]">
              <div className="font-extrabold text-klinik-primary">
                {isOnline ? 'Format Online (Video Call)' : 'Ruang Pulih Makassar'}
              </div>
              <p className="text-gray-700 mt-0.5">
                {isOnline
                  ? 'Tautan ruang Video Call akan dikirimkan oleh Admin sebelum jam sesi Anda dimulai.'
                  : 'Jl. Batua Raya 10B No. 9, Makassar, Sulawesi Selatan'}
              </p>
            </div>
          </div>

          {/* Reassuring Zero-Intake Note */}
          <div className="rounded-2xl border-2 border-emerald-200 bg-emerald-50/80 p-4 flex items-start gap-3">
            <ShieldCheck className="h-6 w-6 shrink-0 text-emerald-700 mt-0.5" />
            <div className="text-sm sm:text-[15px] text-emerald-950 leading-relaxed">
              <strong className="block font-extrabold text-klinik-primary mb-0.5">
                Tanpa Ribet Formulir & Tanpa PIN!
              </strong>
              Tidak perlu mengisi formulir medis dari HP — keluhan & pemeriksaan akan langsung didata
              bersama praktisi <strong>Ahmad Jawahir Zain, CHt</strong> saat Anda tiba di klinik.
            </div>
          </div>

          {/* 3 Quick Preparations */}
          <div className="rounded-2xl border border-gray-200 bg-gray-50/70 p-4 space-y-2">
            <div className="flex items-center gap-2 text-sm font-extrabold text-klinik-primary">
              <Sparkles className="h-4 w-4 text-klinik-gold" />
              <span>3 Persiapan Singkat Sebelum Sesi:</span>
            </div>
            <ul className="space-y-1.5 text-sm sm:text-[15px] text-gray-700 list-disc pl-5">
              {isOnline ? (
                <>
                  <li>Siapkan ruangan yang tenang, privat, dan koneksi internet stabil.</li>
                  <li>Hindari kopi/kafein berlebih 2 jam sebelum sesi dimulai.</li>
                  <li>Sesi dilakukan dalam kondisi 100% sadar penuh, nyaman, dan terkendali.</li>
                </>
              ) : (
                <>
                  <li>Kenakan pakaian longgar dan nyaman (kaos & celana training).</li>
                  <li>
                    {isHipnoterapi
                      ? 'Hindari konsumsi kafein berlebih 2 jam sebelum sesi.'
                      : 'Tidak makan terlalu berat 1 jam sebelum sesi terapi.'}
                  </li>
                  <li>Hadir 10 menit lebih awal agar bisa duduk tenang sebelum sesi dimulai.</li>
                </>
              )}
            </ul>
          </div>

          {/* 2 Direct Action Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <a
              href={gmapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-[52px] items-center justify-center gap-2 rounded-xl border-2 border-klinik-primary bg-white px-4 text-sm sm:text-[15px] font-extrabold text-klinik-primary transition hover:bg-klinik-bg active:scale-[0.99]"
            >
              <MapPin className="h-4 w-4 text-klinik-gold shrink-0" />
              <span>Buka Lokasi di Google Maps</span>
              <ExternalLink className="h-4 w-4 shrink-0" />
            </a>

            <a
              href={waClinicSaveUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-[52px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm sm:text-[15px] font-extrabold text-white shadow-sm transition hover:bg-emerald-700 active:scale-[0.99]"
            >
              <MessageCircle className="h-5 w-5 fill-current shrink-0" />
              <span>Simpan / Kirim Tiket ke WA Klinik</span>
            </a>
          </div>

          {onReset && (
            <div className="text-center pt-2">
              <button
                type="button"
                onClick={onReset}
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-gray-500 hover:text-klinik-primary"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Daftar untuk anggota keluarga lain</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
