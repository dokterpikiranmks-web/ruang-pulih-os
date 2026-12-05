'use client';

import Link from 'next/link';
import {
  CheckCircle2,
  MapPin,
  MessageCircle,
  Clock,
  Shield,
  ExternalLink,
  Calendar,
} from 'lucide-react';
import { buildClinicWaUrl, CLINIC_WA_DISPLAY } from '@/lib/config/clinic';

export default function IntakeRetiredFriendlyPage() {
  const gmapsUrl =
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_LOCATION_URL ||
    process.env.NEXT_PUBLIC_GMAPS_REVIEW_URL ||
    'https://maps.google.com/?q=Ruang+Pulih+Makassar';

  const waHelpUrl = buildClinicWaUrl(
    'Halo Admin Ruang Pulih Makassar, saya ingin menanyakan jadwal sesi terapi saya.'
  );

  return (
    <div className="min-h-screen bg-klinik-bg px-4 py-10 text-klinik-text flex items-center justify-center">
      <div className="w-full max-w-lg rounded-3xl border border-klinik-border bg-white p-6 sm:p-8 shadow-md space-y-6">
        {/* Header Badge */}
        <div className="text-center space-y-3">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
            <CheckCircle2 className="h-9 w-9" />
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-klinik-primary/10 px-3.5 py-1 text-xs font-extrabold text-klinik-primary uppercase tracking-wider">
            <Shield className="h-3.5 w-3.5 text-klinik-gold" />
            Ruang Pulih Makassar
          </span>
          <h1 className="text-xl sm:text-2xl font-black text-klinik-primary leading-snug">
            Tidak Perlu Isi Formulir Medis dari HP
          </h1>
          <p className="text-[15px] sm:text-base text-gray-700 leading-relaxed">
            Agar Anda lebih nyaman dan tidak perlu repot mengetik riwayat penyakit di HP, seluruh
            pendataan keluhan, tensi, obat rutin, dan pemeriksaan kini dilakukan{' '}
            <strong className="text-klinik-primary">langsung saat Anda tiba di klinik</strong>{' '}
            bersama <strong>Ahmad Jawahir Zain, CHt</strong>.
          </p>
        </div>

        {/* Clinic Info Box */}
        <div className="rounded-2xl border border-emerald-100 bg-emerald-50/50 p-4 sm:p-5 space-y-3 text-sm sm:text-[15px]">
          <div className="flex items-start gap-3">
            <MapPin className="h-5 w-5 text-klinik-gold shrink-0 mt-0.5" />
            <div>
              <div className="font-extrabold text-klinik-primary">Alamat Klinik</div>
              <p className="text-gray-700">Jl. Batua Raya 10B No. 9, Makassar, Sulawesi Selatan</p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <Clock className="h-5 w-5 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <div className="font-extrabold text-klinik-primary">Persiapan Singkat Sebelum Hadir</div>
              <ul className="mt-1 list-disc pl-4 space-y-1 text-gray-700 text-sm">
                <li>Kenakan pakaian longgar dan nyaman (kaos & celana training).</li>
                <li>Hindari makan berat 1 jam sebelum sesi terapi.</li>
                <li>Hadir 10 menit lebih awal sesuai jadwal WITA Anda.</li>
              </ul>
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="space-y-3">
          <a
            href={gmapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-klinik-primary px-5 text-sm sm:text-[15px] font-bold text-white shadow-sm hover:bg-klinik-primaryLight transition"
          >
            <MapPin className="h-4 w-4 text-klinik-gold" />
            <span>Buka Lokasi di Google Maps</span>
            <ExternalLink className="h-4 w-4" />
          </a>

          <a
            href={waHelpUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 text-sm sm:text-[15px] font-bold text-white shadow-sm hover:bg-emerald-700 transition"
          >
            <MessageCircle className="h-4 w-4 fill-current" />
            <span>Chat WhatsApp Klinik ({CLINIC_WA_DISPLAY})</span>
          </a>

          <Link
            href="/#booking"
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-klinik-border bg-gray-50 px-5 text-sm font-bold text-klinik-primary hover:bg-gray-100 transition"
          >
            <Calendar className="h-4 w-4 text-klinik-gold" />
            <span>Kembali ke Halaman Utama & Jadwal</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
