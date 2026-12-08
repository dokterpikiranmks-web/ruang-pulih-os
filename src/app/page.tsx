'use client';

import { useState, useEffect, useRef } from 'react';
import {
  Shield,
  MapPin,
  Clock,
  Activity,
  Brain,
  CheckCircle2,
  ChevronDown,
  MessageCircle,
  Calendar,
  ExternalLink,
  Award,
  FileCheck2,
  Sparkles,
  HeartHandshake,
  Video,
  ArrowRight,
  AlertTriangle,
} from 'lucide-react';
import SlotBookingForm, { type BookingSuccessData } from '@/components/funnel/SlotBookingForm';
import BookingSuccessTicket from '@/components/funnel/BookingSuccessTicket';
import StickyMobileActionBar from '@/components/funnel/StickyMobileActionBar';
import { captureAndStoreUTM, getStoredUTM } from '@/lib/utils/utm';
import { trackPixelEvent } from '@/lib/utils/meta-pixel';
import { buildClinicWaUrl, CLINIC_WA_DISPLAY } from '@/lib/config/clinic';
import type { ServicePackageKey, SessionFormat } from '@/lib/utils/service-meta';

const PHYSICAL_COMPLAINTS = [
  {
    title: 'Pinggang Kaku & Saraf Kejepit Menjalar ke Kaki',
    desc: 'Rasa ngilu, tertarik, atau menusuk dari pinggang bawah hingga bokong, paha, dan betis — terutama saat duduk lama, bangun tidur, atau ruku\'.',
    prefill: 'Pinggang / Saraf Kejepit',
  },
  {
    title: 'Leher, Bahu Berat & Sakit Kepala / Migrain',
    desc: 'Tengkuk terasa keras dan kaku, pundak berat menahan beban kerja/layar HP, hingga kepala sering pusing atau berdenyut.',
    prefill: 'Leher / Bahu Kaku',
  },
  {
    title: 'Tangan atau Kaki Kebas & Kesemutan',
    desc: 'Jari-jari tangan atau telapak kaki terasa tebal, kesemutan berulang, dingin, atau aliran darah terasa kurang lancar.',
    prefill: 'Kebas / Kesemutan',
  },
  {
    title: 'Pegal Menahun & Rentang Gerak Terbatas',
    desc: 'Badan terasa cepat kaku walau sudah pijat biasa, bahu sulit diangkat tinggi, atau pinggang terasa berat setelah beraktivitas.',
    prefill: 'Pinggang / Saraf Kejepit',
  },
  {
    title: 'Pendampingan Relaksasi Vaskular (Tensi & Gula)',
    desc: 'Pendampingan terapi relaksasi saraf otonom & pola hidup terukur untuk membantu tubuh lebih tenang dan sirkulasi lebih nyaman (tetap berdampingan dengan obat medis).',
    prefill: 'Tensi / Gula Darah',
  },
];

const PSYCHOSOMATIC_COMPLAINTS = [
  {
    title: 'Asam Lambung / GERD Sering Kambuh Saat Stres',
    desc: 'Ulu hati begah, dada terasa panas atau mengganjal, dan mual yang mudah muncul kembali setiap kali pikiran sedang penuh.',
    prefill: 'Lambung / Cemas / Tidur',
  },
  {
    title: 'Cemas Berlebih & Dada Terasa Sesak / Berdebar',
    desc: 'Pikiran mudah khawatir, napas terasa pendek, jantung berdebar tanpa sebab fisik berat, dan tubuh sulit benar-benar rileks.',
    prefill: 'Lambung / Cemas / Tidur',
  },
  {
    title: 'Sulit Tidur / Insomnia Menahun',
    desc: 'Mata sulit terpejam meski badan lelah, sering terbangun dini hari, atau bangun pagi dengan tubuh tetap terasa capek.',
    prefill: 'Lambung / Cemas / Tidur',
  },
  {
    title: 'Beban Pikiran, Kelelahan Emosi & Trauma',
    desc: 'Merasa terbebani oleh pengalaman masa lalu, tekanan kerja/keluarga, atau kebiasaan bawah sadar yang ingin ditata ulang dengan tenang.',
    prefill: 'Lambung / Cemas / Tidur',
  },
];

const CLINIC_FLOW_STEPS = [
  {
    step: '01',
    title: 'Datang Sesuai Jam Tanpa Antre Panjang',
    desc: 'Sistem jadwal privat 1 pasien per sesi membuat Anda langsung masuk ruang terapi sesuai jam WITA yang dipilih.',
  },
  {
    step: '02',
    title: 'Asesmen Singkat Langsung di Klinik',
    desc: 'Tidak perlu isi formulir rumit di HP. Praktisi langsung mengecek keluhan, tensi, obat rutin, dan palpasi titik tegang di tempat.',
  },
  {
    step: '03',
    title: 'Sesi Terapi Terukur Sesuai Toleransi Tubuh',
    desc: 'Penekanan totok saraf atau sesi hipnoterapi dilakukan bertahap, tenang, higienis, tanpa hentakan ekstrem yang menakutkan.',
  },
  {
    step: '04',
    title: 'Pulang Membawa Peta Pemulihan 7 Hari Personal',
    desc: 'Anda pulang membawa panduan peregangan, pola makan lokal Makassar, herbal aman obat, serta latihan napas khusus kondisi tubuh Anda.',
  },
];

const FAQ_ITEMS = [
  {
    q: 'Apakah sakit saat ditotok?',
    a: 'Tekanan totok saraf di Ruang Pulih Makassar selalu disesuaikan dengan ambang nyaman tubuh Anda (skala nyaman 4–6 dari 10). Area otot yang sangat kaku mungkin terasa linu hangat sesaat lalu melonggar. Kami tidak melakukan teknik hentakan ekstrem atau paksaan yang menyakitkan.',
  },
  {
    q: 'Berapa kali sesi sampai terasa perubahan?',
    a: 'Banyak pasien merasakan tubuh lebih ringan, lentur, atau tidur lebih nyenyak sejak sesi pertama. Namun untuk keluhan yang sudah menahun, pemulihan yang baik berjalan bertahap — umumnya direkomendasikan 3 sesi terprogram disertai penerapan Peta Pemulihan 7 Hari di rumah. Hasil setiap individu berbeda-beda sesuai kondisi tubuh dan usia.',
  },
  {
    q: 'Apakah harus berhenti obat resep tenaga medis?',
    a: 'TIDAK. Kami justru melarang keras pasien menghentikan atau mengubah dosis obat rutin (seperti obat tensi, gula darah, atau pengencer darah) secara sepihak tanpa persetujuan tenaga medis yang meresepkan. Terapi kami bersifat pendamping komplementer yang aman dan diselaraskan dengan riwayat obat Anda.',
  },
  {
    q: 'Apakah menerima BPJS?',
    a: 'Saat ini Ruang Pulih Makassar adalah layanan terapi komplementer mandiri (privat) dan belum bekerja sama dengan BPJS Kesehatan. Seluruh tarif kami tampilkan secara transparan di awal mulai Rp 150.000 tanpa biaya tersembunyi.',
  },
  {
    q: 'Bisa panggilan ke rumah (home visit)?',
    a: 'Untuk menjaga kualitas ruangan yang tenang, peralatan steril, dan fokus penanganan, layanan Totok Saraf dilakukan langsung di klinik kami di Jl. Batua Raya 10B No. 9, Makassar. Khusus layanan Konseling & Hipnoterapi Klinis tersedia pilihan tatap muka di klinik maupun Online via Video Call.',
  },
  {
    q: 'Apa persiapan sebelum datang ke klinik?',
    a: 'Sangat sederhana: kenakan pakaian longgar dan nyaman (kaos & celana training), hindari makan terlalu berat 1 jam sebelum sesi (dan hindari kafein berlebih 2 jam sebelum sesi hipnoterapi), serta hadir 10 menit lebih awal. Anda tidak perlu mengisi formulir medis di HP.',
  },
  {
    q: 'Bagaimana jika ingin ubah jadwal?',
    a: 'Jika berhalangan hadir atau ingin memajukan/menggeser jam, cukup balas pesan tiket WhatsApp kami atau chat ke Admin Ruang Pulih Makassar minimal beberapa jam sebelum sesi agar slot Anda bisa segera kami bantu jadwalkan ulang tanpa biaya tambahan.',
  },
  {
    q: 'Apakah Hipnoterapi membuat hilang kesadaran atau dikendalikan?',
    a: 'Sama sekali tidak. Hipnoterapi Klinis di Ruang Pulih Makassar dilakukan dalam kondisi 100% sadar penuh, rileks, nyaman, dan sepenuhnya dalam kendali Anda. Anda tetap mendengar setiap panduan, bisa berbicara, dan tidak mungkin dipaksa melakukan atau mengatakan hal di luar keinginan Anda.',
  },
];

export default function Home() {
  const [complaintTab, setComplaintTab] = useState<'FISIK' | 'PIKIRAN'>('FISIK');
  const [selectedServiceKey, setSelectedServiceKey] = useState<ServicePackageKey>('SINGLE_150K');
  const [selectedSessionFormat, setSelectedSessionFormat] = useState<SessionFormat>('OFFLINE');
  const [selectedComplaintPrefill, setSelectedComplaintPrefill] = useState<string>('');
  const [bookingResult, setBookingResult] = useState<BookingSuccessData | null>(null);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [isBookingInView, setIsBookingInView] = useState(false);

  const bookingSectionRef = useRef<HTMLElement | null>(null);

  const gmapsUrl =
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_LOCATION_URL ||
    process.env.NEXT_PUBLIC_GMAPS_REVIEW_URL ||
    'https://maps.google.com/?q=Ruang+Pulih+Makassar';

  // 1. Capture UTM parameters & honor optional ?layanan=hipnoterapi | ?layanan=totok URL parameter
  useEffect(() => {
    captureAndStoreUTM();
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const layanan = (params.get('layanan') || params.get('service') || '').trim().toLowerCase();
    if (layanan === 'hipnoterapi' || layanan === 'hipno' || layanan === 'hp') {
      setComplaintTab('PIKIRAN');
      setSelectedServiceKey('HIPNOTERAPI_LENGKAP');
      setSelectedComplaintPrefill('Lambung / Cemas / Tidur');
      if (window.location.hash === '#booking' || params.get('scroll') === 'booking') {
        setTimeout(() => {
          document.getElementById('booking')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 120);
      }
    } else if (layanan === 'totok' || layanan === 'totok_saraf' || layanan === 'ts') {
      setComplaintTab('FISIK');
      setSelectedServiceKey('SINGLE_150K');
      setSelectedSessionFormat('OFFLINE');
      if (window.location.hash === '#booking' || params.get('scroll') === 'booking') {
        setTimeout(() => {
          document.getElementById('booking')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 120);
      }
    }
  }, []);

  // 2. Auto-hide sticky mobile CTA when user is already inside #booking
  useEffect(() => {
    const target = bookingSectionRef.current;
    if (!target || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        setIsBookingInView(entry.isIntersecting);
      },
      { threshold: 0.15 }
    );

    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  const scrollToBooking = () => {
    const el = document.getElementById('booking');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleSelectPackageFromMenu = (
    key: ServicePackageKey,
    format: SessionFormat = 'OFFLINE'
  ) => {
    trackPixelEvent(
      'ViewContent',
      {
        content_name: 'triage_quiz',
        content_category: 'consultation_quiz',
      },
      'viewcontent_triage_quiz'
    );
    setBookingResult(null);
    setSelectedServiceKey(key);
    setSelectedSessionFormat(format);
    scrollToBooking();
  };

  const handleSelectComplaintCard = (prefill: string, serviceKey: ServicePackageKey) => {
    trackPixelEvent(
      'ViewContent',
      {
        content_name: 'triage_quiz',
        content_category: 'consultation_quiz',
      },
      'viewcontent_triage_quiz'
    );
    setBookingResult(null);
    setSelectedComplaintPrefill(prefill);
    setSelectedServiceKey(serviceKey);
    if (serviceKey === 'SINGLE_150K' || serviceKey === 'PACKAGE_3X_400K') {
      setSelectedSessionFormat('OFFLINE');
    }
    scrollToBooking();
  };

  const handleWhatsAppInquiry = (contextLabel = 'konsultasi_awal') => {
    trackPixelEvent('Lead', { content_name: 'wa_express_web' }, 'lead_wa_express');
    const utm = getStoredUTM();
    const refCode = utm.utm_content || utm.utm_campaign || utm.utm_source || 'web_direct';
    const msg = `Halo Admin Ruang Pulih Makassar, saya melihat informasi di website (${contextLabel}) dan ingin bertanya / mendaftar jadwal terapi.\n\n[Sumber: Website | Ref: ${refCode}]`;
    window.open(buildClinicWaUrl(msg), '_blank', 'noopener,noreferrer');
  };

  const handleBookingSuccess = (booking: BookingSuccessData) => {
    setBookingResult(booking);
    setTimeout(() => {
      const el = document.getElementById('booking');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  };

  return (
    <div className="flex min-h-screen flex-col bg-klinik-bg text-klinik-text pb-24 md:pb-0">
      {/* =================================================================== */}
      {/* 1. HEADER RINGKAS                                                   */}
      {/* =================================================================== */}
      <header className="sticky top-0 z-40 border-b border-klinik-border bg-white/95 backdrop-blur-md shadow-2xs">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-klinik-primary text-white shadow-xs">
              <Shield className="h-5 w-5 text-klinik-gold" />
            </div>
            <div>
              <span className="block text-sm sm:text-base font-black tracking-tight text-klinik-primary leading-tight">
                Ruang Pulih Makassar
              </span>
              <span className="block text-[11px] sm:text-xs font-medium text-klinik-muted">
                Totok Saraf & Terapi Holistik Fungsional • 10.00–20.00 WITA
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => handleWhatsAppInquiry('header_wa')}
              className="hidden sm:inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 text-sm font-bold text-emerald-800 hover:bg-emerald-100 transition"
            >
              <MessageCircle className="h-4 w-4 text-emerald-600" />
              <span>{CLINIC_WA_DISPLAY}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                trackPixelEvent(
                  'ViewContent',
                  { content_name: 'triage_quiz', content_category: 'consultation_quiz' },
                  'viewcontent_triage_quiz'
                );
                scrollToBooking();
              }}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-klinik-primary px-4 text-sm font-extrabold text-white shadow-sm hover:bg-klinik-primaryLight active:scale-95 transition"
            >
              <Calendar className="h-4 w-4 text-klinik-gold" />
              <span>Pilih Jadwal</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* =================================================================== */}
        {/* 2. HERO SECTION BERBASIS KELUHAN NYATA & KEPERCAYAAN LOKAL          */}
        {/* =================================================================== */}
        <section className="border-b border-klinik-border bg-gradient-to-b from-white via-[#F6F9F7] to-klinik-bg px-4 pt-8 pb-10 sm:px-6 sm:pt-12 sm:pb-14">
          <div className="mx-auto max-w-5xl space-y-7">
            <div className="mx-auto max-w-3xl text-center space-y-4">
              <span className="inline-flex items-center gap-2 rounded-full border border-klinik-gold/40 bg-amber-50/80 px-4 py-1.5 text-xs sm:text-sm font-extrabold text-klinik-primary">
                <MapPin className="h-4 w-4 text-klinik-gold shrink-0" />
                <span>Klinik Terapi Privat 1-on-1 • Jl. Batua Raya 10B No. 9, Makassar</span>
              </span>

              <h1 className="text-3xl sm:text-4xl md:text-[42px] font-black text-klinik-primary leading-[1.18] tracking-tight">
                Ikhtiar Pemulihan Saraf Kejepit, Pinggang Kaku, Kebas &amp; Beban Psikosomatis
              </h1>

              <p className="text-base sm:text-lg leading-relaxed text-gray-700 max-w-2xl mx-auto">
                Pendekatan terarah <strong>Totok Saraf, Akupresur &amp; Hipnoterapi Klinis</strong>{' '}
                tanpa obat keras dan tanpa operasi — membantu meredakan ketegangan saraf, mendampingi
                relaksasi tensi &amp; gula darah, hingga menenangkan lambung/GERD dan sulit tidur secara
                bertahap.
              </p>

              {/* Dual CTA */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    trackPixelEvent(
                      'ViewContent',
                      { content_name: 'triage_quiz', content_category: 'consultation_quiz' },
                      'viewcontent_triage_quiz'
                    );
                    scrollToBooking();
                  }}
                  className="inline-flex min-h-[56px] items-center justify-center gap-2 rounded-2xl bg-klinik-primary px-7 text-base sm:text-lg font-black text-white shadow-lg hover:bg-klinik-primaryLight active:scale-[0.99] transition"
                >
                  <Calendar className="h-5 w-5 text-klinik-gold shrink-0" />
                  <span>Booking Jadwal Sekarang</span>
                  <ArrowRight className="h-5 w-5 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => handleWhatsAppInquiry('hero_cta')}
                  className="inline-flex min-h-[56px] items-center justify-center gap-2 rounded-2xl border-2 border-emerald-600 bg-white px-6 text-base font-extrabold text-emerald-800 hover:bg-emerald-50 active:scale-[0.99] transition"
                >
                  <MessageCircle className="h-5 w-5 text-emerald-600 shrink-0" />
                  <span>Tanya via WhatsApp</span>
                </button>
              </div>
            </div>

            {/* Trust Strip (4 Poin Konkret) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 pt-2">
              <div className="flex items-start gap-3 rounded-2xl border border-klinik-border bg-white p-4 shadow-xs">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-klinik-gold">
                  <MapPin className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-extrabold text-klinik-primary">Lokasi Jelas di Makassar</div>
                  <p className="text-sm text-gray-600 mt-0.5 leading-snug">
                    Jl. Batua Raya 10B No. 9, Panakkukang / Batua
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-2xl border border-klinik-border bg-white p-4 shadow-xs">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 font-black text-sm">
                  Rp
                </div>
                <div>
                  <div className="text-sm font-extrabold text-klinik-primary">Tarif Transparan di Depan</div>
                  <p className="text-sm text-gray-600 mt-0.5 leading-snug">
                    Mulai Rp 150.000/sesi • Bayar saat datang
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-2xl border border-klinik-border bg-white p-4 shadow-xs">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-klinik-primary/10 text-klinik-primary">
                  <Award className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-extrabold text-klinik-primary">Praktisi Bersertifikat</div>
                  <p className="text-sm text-gray-600 mt-0.5 leading-snug">
                    Ahmad Jawahir Zain, CHt (Privat 1-on-1)
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 shadow-xs">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
                  <FileCheck2 className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-extrabold text-klinik-primary">Tanpa Formulir Panjang di HP</div>
                  <p className="text-sm text-gray-700 mt-0.5 leading-snug">
                    Pemeriksaan &amp; keluhan langsung didata di klinik
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* =================================================================== */}
        {/* 3. APAKAH INI YANG SEDANG ANDA RASAKAN? (2 TAB JELAS)               */}
        {/* =================================================================== */}
        <section className="px-4 py-12 sm:px-6 sm:py-16">
          <div className="mx-auto max-w-5xl space-y-7">
            <div className="text-center max-w-2xl mx-auto space-y-2">
              <span className="inline-block rounded-full bg-emerald-100 px-3.5 py-1 text-xs font-extrabold uppercase tracking-wider text-emerald-900">
                Kenali Sinyal Tubuh Anda
              </span>
              <h2 className="text-2xl sm:text-3xl font-black text-klinik-primary">
                Apakah Ini yang Sedang Anda Rasakan?
              </h2>
              <p className="text-[15px] sm:text-base text-gray-600">
                Pilih kategori keluhan Anda untuk melihat bagaimana Ruang Pulih Makassar mendampingi proses pemulihan Anda.
              </p>
            </div>

            {/* 2 Clear Tabs */}
            <div className="mx-auto max-w-xl grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-2xl border border-klinik-border bg-white p-2 shadow-xs">
              <button
                type="button"
                onClick={() => setComplaintTab('FISIK')}
                className={`flex min-h-[52px] items-center justify-center gap-2 rounded-xl px-4 text-sm sm:text-[15px] font-extrabold transition ${
                  complaintTab === 'FISIK'
                    ? 'bg-klinik-primary text-white shadow-sm'
                    : 'text-gray-700 hover:bg-gray-50'
                }`}
              >
                <Activity className="h-5 w-5 shrink-0 text-klinik-gold" />
                <span>Keluhan Fisik &amp; Saraf</span>
              </button>

              <button
                type="button"
                onClick={() => setComplaintTab('PIKIRAN')}
                className={`flex min-h-[52px] items-center justify-center gap-2 rounded-xl px-4 text-sm sm:text-[15px] font-extrabold transition ${
                  complaintTab === 'PIKIRAN'
                    ? 'bg-klinik-primary text-white shadow-sm'
                    : 'text-gray-700 hover:bg-gray-50'
                }`}
              >
                <Brain className="h-5 w-5 shrink-0 text-klinik-gold" />
                <span>Pikiran &amp; Psikosomatis</span>
              </button>
            </div>

            {/* Complaint Cards */}
            {complaintTab === 'FISIK' ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {PHYSICAL_COMPLAINTS.map((item, idx) => (
                  <div
                    key={idx}
                    className="flex flex-col justify-between rounded-2xl border border-klinik-border bg-white p-5 shadow-xs hover:border-klinik-primary/40 transition space-y-3"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start gap-2.5">
                        <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                        <h3 className="text-base sm:text-lg font-extrabold text-klinik-primary leading-snug">
                          {item.title}
                        </h3>
                      </div>
                      <p className="text-[15px] text-gray-700 leading-relaxed pl-7">{item.desc}</p>
                    </div>
                    <div className="pl-7 pt-1">
                      <button
                        type="button"
                        onClick={() => handleSelectComplaintCard(item.prefill, 'SINGLE_150K')}
                        className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-extrabold text-klinik-primary hover:text-emerald-700"
                      >
                        <span>Pilih Jadwal Totok Saraf untuk Keluhan Ini</span>
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {PSYCHOSOMATIC_COMPLAINTS.map((item, idx) => (
                  <div
                    key={idx}
                    className="flex flex-col justify-between rounded-2xl border border-klinik-border bg-white p-5 shadow-xs hover:border-klinik-primary/40 transition space-y-3"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start gap-2.5">
                        <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                        <h3 className="text-base sm:text-lg font-extrabold text-klinik-primary leading-snug">
                          {item.title}
                        </h3>
                      </div>
                      <p className="text-[15px] text-gray-700 leading-relaxed pl-7">{item.desc}</p>
                    </div>
                    <div className="pl-7 pt-1">
                      <button
                        type="button"
                        onClick={() => handleSelectComplaintCard(item.prefill, 'HIPNOTERAPI_LENGKAP')}
                        className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-extrabold text-klinik-primary hover:text-emerald-700"
                      >
                        <span>Pilih Jadwal Hipnoterapi Klinis</span>
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* =================================================================== */}
        {/* 4. MENU LAYANAN & TARIF TRANSPARAN                                  */}
        {/* =================================================================== */}
        <section id="layanan" className="border-y border-klinik-border bg-white px-4 py-12 sm:px-6 sm:py-16">
          <div className="mx-auto max-w-5xl space-y-10">
            <div className="text-center max-w-2xl mx-auto space-y-2">
              <span className="inline-block rounded-full bg-amber-100 px-3.5 py-1 text-xs font-extrabold uppercase tracking-wider text-amber-950">
                Tarif Transparan di Depan • Tanpa Biaya Tersembunyi
              </span>
              <h2 className="text-2xl sm:text-3xl font-black text-klinik-primary">
                Menu Layanan &amp; Pilihan Paket Pemulihan
              </h2>
              <p className="text-[15px] sm:text-base text-gray-600">
                Ketuk <strong>&ldquo;Pilih Paket Ini&rdquo;</strong> untuk langsung mengunci jadwal tanpa bayar DP.
              </p>
            </div>

            {/* A. TOTOK SARAF */}
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-klinik-primary text-white">
                    <Activity className="h-5 w-5 text-klinik-gold" />
                  </div>
                  <div>
                    <h3 className="text-lg sm:text-xl font-black text-klinik-primary">
                      Layanan Totok Saraf &amp; Akupresur Terarah
                    </h3>
                    <p className="text-sm text-gray-600">
                      Tatap muka privat 1-on-1 di Klinik Makassar (60 menit/sesi)
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {/* Totok 1 Sesi */}
                <div className="flex flex-col justify-between rounded-3xl border-2 border-gray-200 bg-klinik-bg/50 p-6 space-y-5">
                  <div className="space-y-3">
                    <span className="inline-block rounded-full bg-white border border-gray-200 px-3 py-1 text-xs font-bold text-gray-700">
                      Sesi Evaluasi &amp; Terapi Pertama
                    </span>
                    <h4 className="text-xl font-black text-klinik-primary">
                      1 Sesi Awal (60 Menit)
                    </h4>
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-3xl font-black text-klinik-primary">Rp 150.000</span>
                      <span className="text-sm font-semibold text-gray-500">/ 1× sesi</span>
                    </div>
                    <ul className="space-y-2.5 text-[15px] text-gray-700 pt-2">
                      <li className="flex items-start gap-2">
                        <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                        <span>Asesmen fisik, tensi &amp; palpasi titik tegang langsung di klinik</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                        <span>Totok saraf terarah &amp; akupresur sesuai keluhan utama</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                        <span>Pulang membawa <strong>Peta Pemulihan 7 Hari Personal</strong></span>
                      </li>
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleSelectPackageFromMenu('SINGLE_150K', 'OFFLINE')}
                    className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl border-2 border-klinik-primary bg-white px-5 text-base font-extrabold text-klinik-primary hover:bg-klinik-primary hover:text-white transition active:scale-[0.99]"
                  >
                    <span>Pilih Paket Ini</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>

                {/* Totok 3 Sesi (Paling Populer) */}
                <div className="relative flex flex-col justify-between rounded-3xl border-2 border-klinik-primary bg-gradient-to-b from-emerald-50/80 to-white p-6 shadow-md space-y-5">
                  <span className="absolute -top-3.5 right-6 rounded-full bg-klinik-gold px-4 py-1 text-xs font-black uppercase tracking-wider text-white shadow-sm">
                    Paling Populer • Hemat Rp 50.000
                  </span>

                  <div className="space-y-3">
                    <span className="inline-block rounded-full bg-emerald-100 px-3 py-1 text-xs font-extrabold text-emerald-900">
                      Direkomendasikan untuk Keluhan Menahun
                    </span>
                    <h4 className="text-xl font-black text-klinik-primary">
                      Paket 3 Sesi Pemulihan
                    </h4>
                    <div className="flex items-baseline gap-2">
                      <span className="text-3xl font-black text-klinik-primary">Rp 400.000</span>
                      <span className="text-sm font-semibold text-gray-500 line-through">Rp 450.000</span>
                    </div>
                    <ul className="space-y-2.5 text-[15px] text-gray-800 pt-2">
                      <li className="flex items-start gap-2">
                        <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                        <span><strong>3× sesi terapi 60 menit</strong> terprogram (pelepasan awal, koreksi akar &amp; penguncian)</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                        <span>Evaluasi progres skala nyeri, gerak &amp; tensi di setiap pertemuan</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                        <span>Peta Pemulihan 7 Hari Personal + panduan makan lokal Makassar &amp; jadwal sesi 2–3 fleksibel</span>
                      </li>
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleSelectPackageFromMenu('PACKAGE_3X_400K', 'OFFLINE')}
                    className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-klinik-primary px-5 text-base font-black text-white shadow-md hover:bg-klinik-primaryLight transition active:scale-[0.99]"
                  >
                    <span>Pilih Paket Ini</span>
                    <ArrowRight className="h-5 w-5 text-klinik-gold" />
                  </button>
                </div>
              </div>
            </div>

            {/* B. HIPNOTERAPI KLINIS */}
            <div className="space-y-4 pt-2">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-800 text-white">
                    <Brain className="h-5 w-5 text-klinik-gold" />
                  </div>
                  <div>
                    <h3 className="text-lg sm:text-xl font-black text-klinik-primary">
                      Hipnoterapi Klinis &amp; Konseling Psikosomatis (CHt)
                    </h3>
                    <p className="text-sm text-gray-600 flex items-center gap-1.5">
                      <Video className="h-4 w-4 text-emerald-700 shrink-0" />
                      <span>Tersedia Tatap Muka di Klinik Makassar &amp; Online (Video Call) • 100% Sadar Penuh</span>
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* Hipno Konsultasi */}
                <div className="flex flex-col justify-between rounded-3xl border-2 border-gray-200 bg-klinik-bg/50 p-5 space-y-4">
                  <div className="space-y-2.5">
                    <h4 className="text-lg font-black text-klinik-primary">
                      Sesi Konsultasi &amp; Pemetaan
                    </h4>
                    <div className="text-2xl font-black text-klinik-primary">Rp 300.000</div>
                    <p className="text-[15px] text-gray-700 leading-relaxed">
                      Durasi 90 menit konseling mendalam untuk memetakan akar stres, cemas, GERD psikosomatis, atau gangguan tidur Anda.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSelectPackageFromMenu('HIPNOTERAPI_KONSULTASI', 'OFFLINE')}
                    className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl border-2 border-klinik-primary bg-white px-4 text-sm sm:text-[15px] font-extrabold text-klinik-primary hover:bg-klinik-primary hover:text-white transition"
                  >
                    <span>Pilih Paket Ini</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>

                {/* Hipno Lengkap */}
                <div className="flex flex-col justify-between rounded-3xl border-2 border-emerald-700 bg-emerald-50/50 p-5 shadow-xs space-y-4">
                  <div className="space-y-2.5">
                    <span className="inline-block rounded-full bg-emerald-700 px-2.5 py-0.5 text-[11px] font-extrabold text-white">
                      Pilihan Utama
                    </span>
                    <h4 className="text-lg font-black text-klinik-primary">
                      Sesi Hipnoterapi Lengkap
                    </h4>
                    <div className="text-2xl font-black text-klinik-primary">Rp 600.000</div>
                    <p className="text-[15px] text-gray-700 leading-relaxed">
                      Sesi penuh 2 jam (Konsultasi + Konseling + Hipnoterapi Klinis) dalam kondisi sadar penuh, nyaman, dan terjaga privasinya.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSelectPackageFromMenu('HIPNOTERAPI_LENGKAP', 'OFFLINE')}
                    className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-klinik-primary px-4 text-sm sm:text-[15px] font-extrabold text-white hover:bg-klinik-primaryLight transition"
                  >
                    <span>Pilih Paket Ini</span>
                    <ArrowRight className="h-4 w-4 text-klinik-gold" />
                  </button>
                </div>

                {/* Hipno Paket 3x */}
                <div className="flex flex-col justify-between rounded-3xl border-2 border-gray-200 bg-klinik-bg/50 p-5 space-y-4">
                  <div className="space-y-2.5">
                    <h4 className="text-lg font-black text-klinik-primary">
                      Paket 3 Sesi Intensif
                    </h4>
                    <div className="text-2xl font-black text-klinik-primary">Rp 1.500.000</div>
                    <p className="text-[15px] text-gray-700 leading-relaxed">
                      3× sesi hipnoterapi lengkap + pendampingan 21 hari untuk pemulihan mendalam beban pikiran, trauma, atau insomnia kronis.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSelectPackageFromMenu('HIPNOTERAPI_PAKET_3', 'OFFLINE')}
                    className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl border-2 border-klinik-primary bg-white px-4 text-sm sm:text-[15px] font-extrabold text-klinik-primary hover:bg-klinik-primary hover:text-white transition"
                  >
                    <span>Pilih Paket Ini</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* =================================================================== */}
        {/* 5. ALUR 60 MENIT DI KLINIK (MENJAWAB RASA TAKUT PASIEN BARU)        */}
        {/* =================================================================== */}
        <section className="px-4 py-12 sm:px-6 sm:py-16">
          <div className="mx-auto max-w-5xl space-y-8">
            <div className="text-center max-w-2xl mx-auto space-y-2">
              <span className="inline-block rounded-full bg-klinik-primary/10 px-3.5 py-1 text-xs font-extrabold uppercase tracking-wider text-klinik-primary">
                Tenang &amp; Terstruktur
              </span>
              <h2 className="text-2xl sm:text-3xl font-black text-klinik-primary">
                Alur 60 Menit Saat Anda Tiba di Klinik
              </h2>
              <p className="text-[15px] sm:text-base text-gray-600">
                Tidak terburu-buru, tidak antre panjang, dan tidak perlu bingung mengisi data di HP.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {CLINIC_FLOW_STEPS.map((item) => (
                <div
                  key={item.step}
                  className="rounded-2xl border border-klinik-border bg-white p-5 shadow-xs space-y-3"
                >
                  <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-klinik-primary text-sm font-black text-klinik-gold">
                    {item.step}
                  </div>
                  <h3 className="text-base font-extrabold text-klinik-primary leading-snug">
                    {item.title}
                  </h3>
                  <p className="text-[15px] text-gray-600 leading-relaxed">{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* =================================================================== */}
        {/* 6. WIDGET BOOKING 3-KETUK (#booking)                                */}
        {/* =================================================================== */}
        <section
          id="booking"
          ref={bookingSectionRef}
          className="scroll-mt-20 border-y border-klinik-border bg-gradient-to-b from-emerald-50/60 via-klinik-bg to-white px-4 py-12 sm:px-6 sm:py-16"
        >
          <div className="mx-auto max-w-3xl">
            {bookingResult ? (
              <BookingSuccessTicket
                booking={bookingResult}
                onReset={() => {
                  setBookingResult(null);
                  setSelectedComplaintPrefill('');
                }}
              />
            ) : (
              <SlotBookingForm
                selectedServiceKey={selectedServiceKey}
                selectedSessionFormat={selectedSessionFormat}
                initialComplaint={selectedComplaintPrefill}
                onServiceChange={setSelectedServiceKey}
                onFormatChange={setSelectedSessionFormat}
                onSuccess={handleBookingSuccess}
              />
            )}
          </div>
        </section>

        {/* =================================================================== */}
        {/* 7. PROFIL PRAKTISI & LOKASI KLINIK                                  */}
        {/* =================================================================== */}
        <section className="px-4 py-12 sm:px-6 sm:py-16">
          <div className="mx-auto max-w-5xl grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Practitioner Profile Card */}
            <div className="rounded-3xl border border-klinik-border bg-white p-6 sm:p-7 shadow-xs space-y-4">
              <div className="flex items-center gap-3.5">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-klinik-primary text-white font-serif text-xl font-black shadow-sm">
                  AZ
                </div>
                <div>
                  <span className="text-xs font-extrabold uppercase tracking-wider text-klinik-gold">
                    Profil Praktisi Utama
                  </span>
                  <h2 className="text-xl font-black text-klinik-primary">
                    Ahmad Jawahir Zain, CHt
                  </h2>
                  <p className="text-sm font-semibold text-emerald-800">
                    Praktisi Totok Saraf, Akupresur, Herbal Holistik &amp; Hipnoterapi Klinis
                  </p>
                </div>
              </div>

              <p className="text-[15px] sm:text-base text-gray-700 leading-relaxed">
                Mendampingi pasien di Makassar dengan pendekatan holistik fungsional yang tenang,
                terukur, dan menghormati keselamatan medis. Setiap sesi ditangani langsung secara
                privat 1-on-1 untuk membantu mengurai ketegangan fisik-saraf sekaligus menenangkan
                beban pikiran yang sering memicu keluhan berulang.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-sm font-semibold text-klinik-primary">
                <div className="flex items-center gap-2 rounded-xl bg-emerald-50/70 px-3.5 py-2.5">
                  <HeartHandshake className="h-4 w-4 text-emerald-700 shrink-0" />
                  <span>Privat 1 Pasien per Sesi</span>
                </div>
                <div className="flex items-center gap-2 rounded-xl bg-amber-50/70 px-3.5 py-2.5">
                  <Sparkles className="h-4 w-4 text-klinik-gold shrink-0" />
                  <span>Peta Pemulihan 7 Hari Personal</span>
                </div>
              </div>
            </div>

            {/* Clinic Location Card */}
            <div className="flex flex-col justify-between rounded-3xl border border-klinik-border bg-white p-6 sm:p-7 shadow-xs space-y-5">
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-klinik-gold">
                  <MapPin className="h-4 w-4" />
                  <span>Lokasi &amp; Jam Praktik</span>
                </div>
                <h2 className="text-xl font-black text-klinik-primary">
                  Ruang Pulih Makassar
                </h2>
                <p className="text-base font-bold text-gray-800">
                  Jl. Batua Raya 10B No. 9, Makassar, Sulawesi Selatan
                </p>
                <p className="text-[15px] text-gray-600 leading-relaxed">
                  Lokasi mudah dijangkau di kawasan Panakkukang / Batua Raya, Makassar — suasana ruang
                  terapi bersih, sejuk, tenang, dan tersedia area parkir yang nyaman.
                </p>
                <div className="rounded-2xl border border-gray-100 bg-gray-50 p-3.5 text-sm text-gray-700 space-y-1">
                  <div>
                    <strong className="text-klinik-primary">Totok Saraf (WITA):</strong> 10.00 • 16.00 • 19.00
                  </div>
                  <div>
                    <strong className="text-klinik-primary">Hipnoterapi Klinis (WITA):</strong> 12.30 (Klinik) • 20.30 (Klinik/Online)
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <a
                  href={gmapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-[50px] items-center justify-center gap-2 rounded-xl bg-klinik-primary px-4 text-sm sm:text-[15px] font-extrabold text-white shadow-sm hover:bg-klinik-primaryLight transition"
                >
                  <MapPin className="h-4 w-4 text-klinik-gold shrink-0" />
                  <span>Buka Google Maps</span>
                  <ExternalLink className="h-4 w-4 shrink-0" />
                </a>

                <button
                  type="button"
                  onClick={() => handleWhatsAppInquiry('lokasi_card')}
                  className="flex min-h-[50px] items-center justify-center gap-2 rounded-xl border-2 border-emerald-600 bg-white px-4 text-sm sm:text-[15px] font-extrabold text-emerald-800 hover:bg-emerald-50 transition"
                >
                  <MessageCircle className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span>Chat WA Klinik</span>
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* =================================================================== */}
        {/* 8. FAQ INTERAKTIF (8 PERTANYAAN KUNCI)                              */}
        {/* =================================================================== */}
        <section className="border-t border-klinik-border bg-white px-4 py-12 sm:px-6 sm:py-16">
          <div className="mx-auto max-w-3xl space-y-7">
            <div className="text-center space-y-2">
              <span className="inline-block rounded-full bg-emerald-100 px-3.5 py-1 text-xs font-extrabold uppercase tracking-wider text-emerald-900">
                Pertanyaan yang Sering Ditanyakan
              </span>
              <h2 className="text-2xl sm:text-3xl font-black text-klinik-primary">
                Masih Ragu? Baca Jawaban Singkat Ini
              </h2>
            </div>

            <div className="space-y-3">
              {FAQ_ITEMS.map((item, idx) => {
                const isOpen = openFaqIdx === idx;
                return (
                  <div
                    key={idx}
                    className="rounded-2xl border border-klinik-border bg-klinik-bg/40 overflow-hidden transition"
                  >
                    <button
                      type="button"
                      onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                      aria-expanded={isOpen}
                      className="flex min-h-[56px] w-full items-center justify-between gap-4 px-5 py-4 text-left font-extrabold text-[15px] sm:text-base text-klinik-primary hover:bg-white/70 transition"
                    >
                      <span>{item.q}</span>
                      <ChevronDown
                        className={`h-5 w-5 shrink-0 text-klinik-gold transition-transform duration-200 ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="border-t border-gray-100 bg-white px-5 py-4 text-[15px] text-gray-700 leading-relaxed">
                        {item.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Honest Clinical Compliance Box */}
            <div className="rounded-2xl border-2 border-amber-200 bg-amber-50/70 p-5 flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
              <div className="text-sm sm:text-[15px] text-amber-950 leading-relaxed">
                <strong className="font-extrabold block mb-1">Komitmen Jujur Ruang Pulih Makassar:</strong>
                Layanan kami adalah ikhtiar terapi komplementer (pendukung) oleh praktisi{' '}
                <strong>Ahmad Jawahir Zain, CHt</strong>, bukan pengganti layanan medis gawat darurat rumah
                sakit. Hasil dan proses pemulihan berbeda-beda pada setiap individu sesuai kondisi tubuh dan
                konsistensi perawatan mandiri.
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Sticky Mobile CTA (auto-hides inside #booking & on Success Ticket) */}
      <StickyMobileActionBar
        onSelectSchedule={scrollToBooking}
        hidden={isBookingInView || Boolean(bookingResult)}
      />

      {/* Footer */}
      <footer className="border-t border-klinik-border bg-klinik-primary text-white/90 py-8 px-4 text-center text-sm">
        <div className="mx-auto max-w-3xl space-y-2">
          <p className="text-base font-black text-white">
            Ruang Pulih Makassar — Ahmad Jawahir Zain, CHt
          </p>
          <p className="text-sm text-emerald-100">
            Praktisi Totok Saraf, Akupresur &amp; Hipnoterapi Klinis • Jl. Batua Raya 10B No. 9, Makassar (WITA)
          </p>
          <p className="text-xs text-emerald-200/80 pt-2">
            WhatsApp Layanan Klinik: {CLINIC_WA_DISPLAY}
          </p>
        </div>
      </footer>
    </div>
  );
}
