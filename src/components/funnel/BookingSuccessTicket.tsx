'use client';

import { useState, useEffect } from 'react';
import {
  CheckCircle2,
  MapPin,
  Calendar,
  Clock,
  User,
  Phone,
  ExternalLink,
  ArrowRight,
  ShieldCheck,
  Activity,
  HeartPulse,
  Brain,
  AlertTriangle,
  Loader2,
  Sparkles,
} from 'lucide-react';
import { trackPixelEvent } from '@/lib/utils/meta-pixel';
import type { BookingSuccessData } from './SlotBookingForm';

export interface BookingSuccessTicketProps {
  booking: BookingSuccessData;
  onReset?: () => void;
}

export default function BookingSuccessTicket({ booking }: BookingSuccessTicketProps) {
  // Trigger Meta Pixel 'Schedule' event on mount (Privacy-Safe: generic content_name & value only)
  useEffect(() => {
    const is3X = booking.package_type === 'PACKAGE_3X_400K';
    const genericPackageName = is3X ? 'program_b' : 'program_a';
    const packageValue = is3X ? 400000 : 150000;

    trackPixelEvent(
      'Schedule',
      {
        content_name: genericPackageName,
        value: packageValue,
        currency: 'IDR',
      },
      `schedule_${booking.appointment_id}`
    );
  }, [booking]);

  const bookingCode = `#RP-${booking.appointment_id.slice(0, 8).toUpperCase()}`;
  const gmapsUrl =
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_LOCATION_URL ||
    process.env.NEXT_PUBLIC_GMAPS_REVIEW_URL ||
    'https://maps.google.com/?q=Ruang+Pulih+Makassar';

  const isPackage3X = booking.package_type === 'PACKAGE_3X_400K';

  // Questionnaire States
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3 | 'DONE' | 'SKIPPED'>(1);
  const [isSubmittingIntake, setIsSubmittingIntake] = useState(false);
  const [intakeError, setIntakeError] = useState<string | null>(null);

  // Screen 1: Pola Keluhan & Akar Pemicu
  const [sifatRasaWaktu, setSifatRasaWaktu] = useState<string[]>([]);
  const [lamaKeluhan, setLamaKeluhan] = useState<string>('');
  const [pemicuKeluhan, setPemicuKeluhan] = useState<string[]>([]);

  // Screen 2: Sinyal Tubuh, Tidur & Pikiran
  const [tidurPencernaan, setTidurPencernaan] = useState<string[]>([]);
  const [kondisiPikiran, setKondisiPikiran] = useState<string[]>([]);
  const [kebiasaanHarian, setKebiasaanHarian] = useState<string[]>([]);

  // Screen 3: Keamanan & Obat Rutin
  const [obatRutin, setObatRutin] = useState<string[]>([]);
  const [tingkatGangguan, setTingkatGangguan] = useState<string>('');
  const [catatanTambahan, setCatatanTambahan] = useState<string>('');

  const toggleMulti = (list: string[], item: string, setter: (val: string[]) => void) => {
    if (list.includes(item)) {
      setter(list.filter((x) => x !== item));
    } else {
      setter([...list, item]);
    }
  };

  const handleToggleObat = (item: string) => {
    if (item === 'Tidak ada / tidak minum obat rutin') {
      setObatRutin(['Tidak ada / tidak minum obat rutin']);
    } else {
      const filtered = obatRutin.filter((x) => x !== 'Tidak ada / tidak minum obat rutin');
      if (filtered.includes(item)) {
        setObatRutin(filtered.filter((x) => x !== item));
      } else {
        setObatRutin([...filtered, item]);
      }
    }
  };

  const handleSaveIntake = async () => {
    setIsSubmittingIntake(true);
    setIntakeError(null);

    try {
      const res = await fetch('/api/booking/intake', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appointment_id: booking.appointment_id,
          booking_code: bookingCode,
          clinical_intake: {
            sifat_rasa_waktu: sifatRasaWaktu,
            lama_keluhan: lamaKeluhan,
            pemicu_keluhan: pemicuKeluhan,
            tidur_pencernaan: tidurPencernaan,
            kondisi_pikiran: kondisiPikiran,
            kebiasaan_harian: kebiasaanHarian,
            obat_rutin_kondisi_khusus: obatRutin,
            tingkat_gangguan: tingkatGangguan,
            catatan_tambahan: catatanTambahan.trim(),
          },
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal menyimpan data kuesioner.');
      }

      setWizardStep('DONE');
    } catch (err) {
      setIntakeError((err as Error).message);
    } finally {
      setIsSubmittingIntake(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-xl space-y-6">
      {/* 1. Success Notification Header */}
      <div className="text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 shadow-sm">
          <CheckCircle2 className="h-10 w-10 stroke-[2.5]" />
        </div>
        <h1 className="mt-4 text-2xl font-extrabold text-klinik-primary">
          Alhamdulillah, Jadwal Terkunci!
        </h1>
        <p className="mt-1 text-sm text-klinik-muted">
          Reservasi Anda telah tercatat secara resmi di kalender terapis kami.
        </p>
      </div>

      {/* 2. Digital Ticket Card */}
      <div className="overflow-hidden rounded-2xl border border-klinik-border bg-white shadow-md">
        {/* Ticket Header Bar */}
        <div className="flex items-center justify-between bg-klinik-primary px-6 py-4 text-white">
          <div>
            <div className="text-[11px] font-bold tracking-wider text-klinik-gold uppercase">
              Tiket Reservasi Terapi
            </div>
            <div className="text-base font-extrabold">{bookingCode}</div>
          </div>
          <div className="text-right">
            <span className="inline-block rounded-full bg-emerald-500/20 px-2.5 py-1 text-[11px] font-semibold text-emerald-200">
              Terkonfirmasi (BOOKED)
            </span>
          </div>
        </div>

        {/* Ticket Body */}
        <div className="p-6 space-y-5">
          {/* Appointment Time */}
          <div className="flex items-start gap-3 rounded-xl border border-emerald-100 bg-emerald-50/50 p-4">
            <Calendar className="h-5 w-5 shrink-0 text-emerald-700 mt-0.5" />
            <div>
              <div className="text-xs font-semibold text-emerald-800 uppercase tracking-wider">
                Waktu Kedatangan (WITA)
              </div>
              <div className="mt-0.5 text-base font-extrabold text-klinik-primary">
                {booking.time_formatted}
              </div>
              <div className="flex items-center gap-1.5 text-xs text-klinik-muted mt-1">
                <Clock className="h-3.5 w-3.5 text-klinik-gold" />
                <span>Durasi terapi 60 menit • Harap hadir 10 menit lebih awal</span>
              </div>
            </div>
          </div>

          {/* Patient Info */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
            <div className="flex items-center gap-2.5 rounded-lg border border-gray-100 bg-gray-50 p-3">
              <User className="h-4 w-4 text-gray-400" />
              <div>
                <span className="text-gray-400">Nama Pasien:</span>
                <div className="font-bold text-klinik-primary">{booking.full_name}</div>
              </div>
            </div>

            <div className="flex items-center gap-2.5 rounded-lg border border-gray-100 bg-gray-50 p-3">
              <Phone className="h-4 w-4 text-gray-400" />
              <div>
                <span className="text-gray-400">WhatsApp:</span>
                <div className="font-bold text-klinik-primary">{booking.whatsapp}</div>
              </div>
            </div>
          </div>

          {/* Location & Maps Button */}
          <div className="rounded-xl border border-gray-200 p-4">
            <div className="flex items-start gap-3">
              <MapPin className="h-5 w-5 shrink-0 text-klinik-gold mt-0.5" />
              <div className="flex-1">
                <div className="text-xs font-bold text-klinik-primary uppercase tracking-wider">
                  Lokasi Klinik
                </div>
                <div className="mt-0.5 text-sm font-semibold text-klinik-text">
                  Ruang Pulih Makassar
                </div>
                <div className="text-xs text-klinik-muted">
                  Jl. Batua Raya 10B No. 9, Makassar, Sulawesi Selatan
                </div>
              </div>
            </div>
            <a
              href={gmapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 flex items-center justify-center gap-1.5 rounded-lg border border-klinik-primary/20 bg-klinik-bg py-2 text-xs font-bold text-klinik-primary transition hover:bg-klinik-primary/10"
            >
              <span>Buka Petunjuk Arah di Google Maps</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>

          {/* Package & Payment Summary */}
          <div className="border-t border-gray-100 pt-4 flex items-center justify-between text-xs">
            <div>
              <span className="text-klinik-muted">Pilihan Layanan:</span>
              <div className="font-bold text-klinik-primary">
                {isPackage3X ? 'Paket Pemulihan (3x Sesi)' : 'Sesi Awal (1x Sesi 60 Menit)'}
              </div>
            </div>
            <div className="text-right">
              <span className="text-klinik-muted">Biaya:</span>
              <div className="text-sm font-extrabold text-klinik-primary">
                {isPackage3X ? 'Rp 400.000' : 'Rp 150.000'}
              </div>
              <span className="text-[10px] text-gray-400">(Dibayar di klinik saat kedatangan)</span>
            </div>
          </div>
        </div>

        {/* WA Notification Confirmation Note */}
        <div className="border-t border-dashed border-gray-200 bg-emerald-50/40 p-4 text-center text-xs text-emerald-900">
          <p>
            💬 Tiket dan ringkasan jadwal telah kami kirimkan ke WhatsApp Anda (<strong>{booking.whatsapp}</strong>).
          </p>
        </div>
      </div>

      {/* 3. Kuesioner AI-Ready "60 Detik Cukup Ketuk" (Pasca-Booking) */}
      {wizardStep === 'DONE' && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-6 shadow-sm text-center space-y-2.5">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-600 text-white shadow-xs">
            <CheckCircle2 className="h-7 w-7" />
          </div>
          <h3 className="text-base font-bold text-emerald-900">
            Data Pra-Pemeriksaan Berhasil Disimpan!
          </h3>
          <p className="text-xs text-emerald-800 leading-relaxed">
            Terima kasih! Terapis kami akan mempelajari pola tubuh, keluhan, dan obat Anda sebelum sesi dimulai agar penanganan tepat sasaran dan aman.
          </p>
        </div>
      )}

      {wizardStep === 'SKIPPED' && (
        <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm text-center space-y-2">
          <ShieldCheck className="mx-auto h-8 w-8 text-gray-400" />
          <h3 className="text-sm font-bold text-klinik-primary">
            Kuesioner Disimpan untuk Diisi di Klinik
          </h3>
          <p className="text-xs text-klinik-muted leading-relaxed">
            Tidak masalah! Tim terapis kami akan membantu Anda mengecek langsung keluhan dan titik simpul saraf saat Anda tiba di Ruang Pulih Makassar.
          </p>
        </div>
      )}

      {typeof wizardStep === 'number' && (
        <div className="rounded-2xl border border-klinik-border bg-white p-5 shadow-sm sm:p-7 space-y-6">
          {/* Header & Progress */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-klinik-gold" />
                <span className="text-xs font-bold uppercase tracking-wider text-klinik-primary">
                  Bantu Terapis Mempelajari Tubuh Anda (60 Detik)
                </span>
              </div>
              <span className="text-xs font-bold text-klinik-gold">Layar {wizardStep} dari 3</span>
            </div>

            {/* Progress Bar */}
            <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100">
              <div
                className="h-full bg-gradient-to-r from-klinik-gold to-emerald-600 transition-all duration-300"
                style={{ width: `${(wizardStep / 3) * 100}%` }}
              />
            </div>
            <p className="text-xs text-klinik-muted">
              Cukup ketuk pilihan yang sesuai — 0 ketik panjang. Data ini membantu terapis menentukan teknik totok yang paling aman.
            </p>
          </div>

          {/* Screen 1: Pola Keluhan & Akar Pemicu */}
          {wizardStep === 1 && (
            <div className="space-y-5">
              {/* Dimensi 1 */}
              <div>
                <label className="flex items-center gap-1.5 text-xs font-bold text-klinik-primary">
                  <Activity className="h-4 w-4 text-emerald-600" />
                  <span>1. Sifat Rasa Keluhan & Waktu Paling Terasa (Boleh pilih beberapa)</span>
                </label>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {[
                    'Kebas / Kesemutan',
                    'Nyeri Menjalar',
                    'Kaku / Keras',
                    'Berdenyut / Pusing',
                    'Lemas / Berat',
                    'Bangun tidur',
                    'Habis duduk/kerja',
                    'Malam hari',
                    'Terus-menerus',
                  ].map((opt) => {
                    const isSelected = sifatRasaWaktu.includes(opt);
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => toggleMulti(sifatRasaWaktu, opt, setSifatRasaWaktu)}
                        className={`min-h-[44px] rounded-xl border px-3.5 py-2 text-xs font-medium transition active:scale-[0.98] ${
                          isSelected
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-800 font-bold shadow-xs'
                            : 'border-gray-200 bg-gray-50 text-gray-700 hover:border-gray-300 hover:bg-white'
                        }`}
                      >
                        {isSelected ? '✓ ' : ''}{opt}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Dimensi 2 */}
              <div className="border-t border-gray-100 pt-4">
                <label className="block text-xs font-bold text-klinik-primary">
                  2. Sudah Berapa Lama Keluhan Ini Dirasakan?
                </label>
                <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {[
                    '< 1 bulan',
                    '1–6 bulan',
                    '6 bulan–2 tahun',
                    '> 2 tahun (Menahun)',
                  ].map((opt) => {
                    const isSelected = lamaKeluhan === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setLamaKeluhan(opt)}
                        className={`min-h-[44px] rounded-xl border p-2 text-center text-xs font-medium transition active:scale-[0.98] ${
                          isSelected
                            ? 'border-klinik-primary bg-emerald-50 font-bold text-klinik-primary ring-1 ring-klinik-primary'
                            : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-white'
                        }`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Dimensi 3 */}
              <div className="border-t border-gray-100 pt-4">
                <label className="block text-xs font-bold text-klinik-primary">
                  3. Awal Mula / Pemicu yang Dirasa (Boleh pilih beberapa)
                </label>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {[
                    'Pernah jatuh / cedera',
                    'Kerja duduk / angkat berat',
                    'Beban pikiran berat',
                    'Pasca sakit / operasi',
                    'Muncul pelan tanpa sebab jelas',
                  ].map((opt) => {
                    const isSelected = pemicuKeluhan.includes(opt);
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => toggleMulti(pemicuKeluhan, opt, setPemicuKeluhan)}
                        className={`min-h-[44px] rounded-xl border px-3.5 py-2 text-xs font-medium transition active:scale-[0.98] ${
                          isSelected
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-800 font-bold shadow-xs'
                            : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-white'
                        }`}
                      >
                        {isSelected ? '✓ ' : ''}{opt}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Screen 2: Sinyal Tubuh, Tidur & Pikiran */}
          {wizardStep === 2 && (
            <div className="space-y-5">
              {/* Dimensi 4 */}
              <div>
                <label className="flex items-center gap-1.5 text-xs font-bold text-klinik-primary">
                  <HeartPulse className="h-4 w-4 text-emerald-600" />
                  <span>4. Pola Tidur & Energi Tubuh (Boleh pilih beberapa)</span>
                </label>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {[
                    'Susah mulai tidur',
                    'Sering terbangun dini hari',
                    'Bangun tidur badan tetap lelah',
                    'Tidur nyenyak',
                    'Lambung / kembung / begah',
                    'BAB tidak lancar',
                    'Sering mengantuk habis makan',
                    'Tangan/kaki dingin',
                    'Riwayat tensi / gula / kolesterol / asam urat',
                  ].map((opt) => {
                    const isSelected = tidurPencernaan.includes(opt);
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => toggleMulti(tidurPencernaan, opt, setTidurPencernaan)}
                        className={`min-h-[44px] rounded-xl border px-3.5 py-2 text-xs font-medium transition active:scale-[0.98] ${
                          isSelected
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-800 font-bold shadow-xs'
                            : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-white'
                        }`}
                      >
                        {isSelected ? '✓ ' : ''}{opt}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Dimensi 5 */}
              <div className="border-t border-gray-100 pt-4">
                <label className="flex items-center gap-1.5 text-xs font-bold text-klinik-primary">
                  <Brain className="h-4 w-4 text-emerald-600" />
                  <span>5. Kondisi Pikiran 3 Bulan Terakhir (Boleh pilih beberapa)</span>
                </label>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {[
                    'Tenang / stabil',
                    'Pikiran penuh / overthinking',
                    'Cemas / dada berdebar',
                    'Mudah lelah emosi',
                  ].map((opt) => {
                    const isSelected = kondisiPikiran.includes(opt);
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => toggleMulti(kondisiPikiran, opt, setKondisiPikiran)}
                        className={`min-h-[44px] rounded-xl border px-3.5 py-2 text-xs font-medium transition active:scale-[0.98] ${
                          isSelected
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-800 font-bold shadow-xs'
                            : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-white'
                        }`}
                      >
                        {isSelected ? '✓ ' : ''}{opt}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Dimensi 6 */}
              <div className="border-t border-gray-100 pt-4">
                <label className="block text-xs font-bold text-klinik-primary">
                  6. Kebiasaan Harian
                </label>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {[
                    'Minum air < 6 gelas/hari',
                    'Suka manis / gorengan / kopi kental',
                    'Jam makan sering telat / malam',
                    'Duduk > 6 jam / jarang gerak',
                    'Merokok',
                  ].map((opt) => {
                    const isSelected = kebiasaanHarian.includes(opt);
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => toggleMulti(kebiasaanHarian, opt, setKebiasaanHarian)}
                        className={`min-h-[44px] rounded-xl border px-3.5 py-2 text-xs font-medium transition active:scale-[0.98] ${
                          isSelected
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-800 font-bold shadow-xs'
                            : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-white'
                        }`}
                      >
                        {isSelected ? '✓ ' : ''}{opt}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Screen 3: Keamanan Terapi & Obat Rutin (Red Flags) */}
          {wizardStep === 3 && (
            <div className="space-y-5">
              {/* Dimensi 7 */}
              <div>
                <label className="flex items-center gap-1.5 text-xs font-bold text-klinik-primary">
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                  <span>7. Obat Rutin / Kondisi Khusus (Penting untuk Keselamatan)</span>
                </label>
                <p className="mt-1 text-[11px] text-gray-500">
                  Terapis kami perlu mengetahui jika Anda mengonsumsi obat pengencer darah atau memiliki riwayat operasi demi menyesuaikan tekanan totok saraf.
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {[
                    'Obat pengencer darah',
                    'Obat darah tinggi',
                    'Obat gula / insulin',
                    'Obat lambung',
                    'Obat pereda nyeri rutin',
                    'Riwayat operasi tulang belakang / pasang pen',
                    'Sedang hamil',
                    'Tidak ada / tidak minum obat rutin',
                  ].map((opt) => {
                    const isSelected = obatRutin.includes(opt);
                    const isRedFlag =
                      opt === 'Obat pengencer darah' ||
                      opt === 'Riwayat operasi tulang belakang / pasang pen' ||
                      opt === 'Sedang hamil';

                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => handleToggleObat(opt)}
                        className={`min-h-[44px] rounded-xl border px-3.5 py-2 text-xs font-medium transition active:scale-[0.98] ${
                          isSelected
                            ? isRedFlag
                              ? 'border-amber-600 bg-amber-50 text-amber-900 font-bold ring-1 ring-amber-500'
                              : 'border-emerald-600 bg-emerald-50 text-emerald-800 font-bold shadow-xs'
                            : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-white'
                        }`}
                      >
                        {isSelected ? '✓ ' : ''}{opt}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Dimensi 8 */}
              <div className="border-t border-gray-100 pt-4">
                <label className="block text-xs font-bold text-klinik-primary">
                  8. Seberapa Mengganggu Keluhan Ini Terhadap Aktivitas / Ibadah?
                </label>
                <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {[
                    { label: 'Ringan (1–3)', desc: 'Masih bisa aktivitas normal' },
                    { label: 'Sedang (4–6)', desc: 'Mulai terganggu saat sholat/kerja' },
                    { label: 'Sangat Mengganggu (7–10)', desc: 'Sulit tidur & gerak terbatas' },
                  ].map((item) => {
                    const isSelected = tingkatGangguan === item.label;
                    return (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => setTingkatGangguan(item.label)}
                        className={`flex min-h-[48px] flex-col justify-center rounded-xl border p-3 text-left transition active:scale-[0.98] ${
                          isSelected
                            ? 'border-klinik-primary bg-emerald-50 ring-1 ring-klinik-primary'
                            : 'border-gray-200 bg-gray-50 hover:bg-white'
                        }`}
                      >
                        <span className={`text-xs font-bold ${isSelected ? 'text-klinik-primary' : 'text-gray-800'}`}>
                          {item.label}
                        </span>
                        <span className="text-[10px] text-gray-500">{item.desc}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Dimensi 9 */}
              <div className="border-t border-gray-100 pt-4">
                <label className="block text-xs font-bold text-klinik-primary">
                  9. Catatan Lain untuk Terapis (Opsional)
                </label>
                <textarea
                  rows={2}
                  value={catatanTambahan}
                  onChange={(e) => setCatatanTambahan(e.target.value)}
                  placeholder="Contoh: Pinggang lebih sakit kalau ruku', kaki kiri sering kram malam hari..."
                  className="mt-1.5 w-full rounded-xl border border-gray-200 bg-white p-3 text-xs text-klinik-text placeholder-gray-400 focus:border-klinik-primary focus:outline-none focus:ring-1 focus:ring-klinik-primary"
                />
              </div>
            </div>
          )}

          {/* Error Banner */}
          {intakeError && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              {intakeError}
            </div>
          )}

          {/* Action Buttons */}
          <div className="border-t border-gray-100 pt-5 space-y-2.5">
            {wizardStep < 3 ? (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                {wizardStep > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (wizardStep === 2) setWizardStep(1);
                      else if (wizardStep === 3) setWizardStep(2);
                    }}
                    className="min-h-[44px] rounded-xl border border-gray-200 px-4 text-xs font-bold text-gray-600 hover:bg-gray-50"
                  >
                    Kembali
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (wizardStep === 1) setWizardStep(2);
                    else if (wizardStep === 2) setWizardStep(3);
                  }}
                  className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-klinik-primary text-xs font-bold text-white shadow-sm transition hover:bg-klinik-primaryLight active:scale-[0.99]"
                >
                  <span>Lanjut ke Langkah Berikutnya</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <button
                  type="button"
                  onClick={() => setWizardStep(2)}
                  className="min-h-[44px] rounded-xl border border-gray-200 px-4 text-xs font-bold text-gray-600 hover:bg-gray-50"
                >
                  Kembali
                </button>
                <button
                  type="button"
                  disabled={isSubmittingIntake}
                  onClick={handleSaveIntake}
                  className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700 active:scale-[0.99] disabled:opacity-60"
                >
                  {isSubmittingIntake ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Menyimpan ke Terapis...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-4 w-4" />
                      <span>Selesai & Kirim ke Terapis</span>
                    </>
                  )}
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setWizardStep('SKIPPED')}
              className="w-full text-center text-xs text-gray-400 hover:text-gray-600 py-1.5"
            >
              Lewati / Isi Nanti di Klinik
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
