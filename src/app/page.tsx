'use client';

import { useState, useEffect } from 'react';
import TriageQuiz from '@/components/funnel/TriageQuiz';
import TriageResult, { type TriageAnalysisData } from '@/components/funnel/TriageResult';
import SlotBookingForm, { type BookingSuccessData } from '@/components/funnel/SlotBookingForm';
import BookingSuccessTicket from '@/components/funnel/BookingSuccessTicket';
import StickyMobileActionBar from '@/components/funnel/StickyMobileActionBar';
import type { TriageInput } from '@/lib/triage/rules';
import { Shield, MapPin, Phone, Clock, Activity, CheckCircle, ChevronRight, HelpCircle, MessageCircle, HeartHandshake, Sparkles, AlertTriangle } from 'lucide-react';
import { captureAndStoreUTM, getStoredUTM, type UTMParams } from '@/lib/utils/utm';
import { trackPixelEvent } from '@/lib/utils/meta-pixel';
import {
  buildClinicWaUrl,
  CLINIC_WA_DISPLAY,
} from '@/lib/config/clinic';

type FunnelStep = 'FAST_TRACK' | 'FULL_QUIZ' | 'ANALYSIS' | 'BOOKING' | 'SUCCESS';

const QUICK_COMPLAINTS = [
  {
    id: 'saraf_pinggang',
    title: 'Kebas, Kesemutan & Pinggang / Saraf Kejepit',
    desc: 'Nyeri pinggang menjalar ke paha/kaki, telapak tebal, kebas, atau kesemutan.',
    category: 'Kebas / Kesemutan Kaki-Tangan',
    badge: 'Paling Sering Dikeluhkan',
  },
  {
    id: 'tensi_gula_gerd',
    title: 'Tensi Tinggi, Gula Darah, Dada Begah / GERD',
    desc: 'Sirkulasi tersumbat, perut kembung, dada berdebar, cemas & susah rileks.',
    category: 'GERD / Asam Lambung / Cemas',
    badge: 'Regulasi Saraf Otonom',
  },
  {
    id: 'leher_kronis',
    title: 'Leher, Pundak Kaku & Keluhan Menahun Lainnya',
    desc: 'Tengkuk tegang, kepala sering pusing/migrain, tidur tidak nyenyak, atau sendi kaku.',
    category: 'Leher / Pundak / Migrain',
    badge: 'Penguraian Ketegangan',
  },
];

export default function Home() {
  const [step, setStep] = useState<FunnelStep>('FAST_TRACK');
  const [isLoadingAnalysis, setIsLoadingAnalysis] = useState(false);

  // Capture UTM parameters upon landing
  useEffect(() => {
    captureAndStoreUTM();
  }, []);

  // Funnel State
  const [triageAnswers, setTriageAnswers] = useState<TriageInput | null>(null);
  const [analysisResult, setAnalysisResult] = useState<TriageAnalysisData | null>(null);
  const [leadId, setLeadId] = useState<string | null>(null);
  const [selectedPackage, setSelectedPackage] = useState<'SINGLE_150K' | 'PACKAGE_3X_400K'>('SINGLE_150K');
  const [bookingResult, setBookingResult] = useState<BookingSuccessData | null>(null);
  const [selectedComplaintLabel, setSelectedComplaintLabel] = useState<string>('');

  // 1-Tap Fast Track Complaint Selection (High-Conversion Mobile)
  const handleQuickComplaintSelect = async (complaintCategory: string, complaintTitle: string) => {
    // 1. Fire ViewContent event on explicit user action
    trackPixelEvent(
      'ViewContent',
      {
        content_name: 'triage_quiz',
        content_category: 'consultation_quiz',
      },
      'viewcontent_triage_quiz'
    );

    setSelectedComplaintLabel(complaintTitle);
    const answers: TriageInput = {
      complaint_category: complaintCategory,
      duration: '1 – 6 bulan',
      prior_treatments: ['Belum pernah ditangani'],
      disrupted_activity: 'Kerja / duduk lama tersiksa',
      readiness_choice: 'Siap datang ke klinik & ikut proses bertahap',
    };
    setTriageAnswers(answers);
    setSelectedPackage('SINGLE_150K');
    setStep('BOOKING');

    // Asynchronously register lead into DB with UTM tracking
    try {
      const utm = getStoredUTM();
      const res = await fetch('/api/triage/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          complaint_category: answers.complaint_category,
          duration: answers.duration,
          prior_treatments: answers.prior_treatments,
          disrupted_activity: answers.disrupted_activity,
          readiness_choice: answers.readiness_choice,
          utm_source: utm.utm_source,
          utm_medium: utm.utm_medium,
          utm_campaign: utm.utm_campaign,
          utm_content: utm.utm_content,
          fbclid: utm.fbclid,
        }),
      });
      const data = await res.json();
      if (data.lead_id) {
        setLeadId(data.lead_id);
      }
      if (data.analysis) {
        setAnalysisResult(data.analysis);
      }
    } catch (err) {
      console.warn('[Funnel] Fast-track background triage notice:', err);
    }
  };

  // Handle Full Quiz Completion -> call /api/triage/analyze
  const handleQuizComplete = async (answers: TriageInput, utm: UTMParams) => {
    setTriageAnswers(answers);
    setSelectedComplaintLabel(answers.complaint_category);
    setIsLoadingAnalysis(true);

    try {
      const res = await fetch('/api/triage/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          complaint_category: answers.complaint_category,
          duration: answers.duration,
          prior_treatments: answers.prior_treatments,
          disrupted_activity: answers.disrupted_activity,
          readiness_choice: answers.readiness_choice,
          utm_source: utm.utm_source,
          utm_medium: utm.utm_medium,
          utm_campaign: utm.utm_campaign,
          utm_content: utm.utm_content,
          fbclid: utm.fbclid,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal menganalisa keluhan');
      }

      setLeadId(data.lead_id || null);
      setAnalysisResult(data.analysis);
      setSelectedPackage(data.analysis.suggested_package || 'SINGLE_150K');
      setStep('ANALYSIS');
    } catch (err) {
      console.error('[Funnel] Analysis error:', err);
      setStep('ANALYSIS');
    } finally {
      setIsLoadingAnalysis(false);
    }
  };

  // Handle Proceed to Booking from Analysis
  const handleProceedToBooking = (pkg: 'SINGLE_150K' | 'PACKAGE_3X_400K') => {
    setSelectedPackage(pkg);
    setStep('BOOKING');
  };

  // Handle Booking Success
  const handleBookingSuccess = (booking: BookingSuccessData) => {
    setBookingResult(booking);
    setStep('SUCCESS');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Scroll to booking flow from Sticky CTA
  const scrollToBookingFlow = () => {
    if (step === 'FAST_TRACK') {
      const el = document.getElementById('fast-track-section');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth' });
        return;
      }
    } else if (step === 'FULL_QUIZ') {
      setStep('FAST_TRACK');
    }
    const target = document.getElementById('booking-container');
    if (target) {
      target.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-klinik-bg text-klinik-text pb-20 md:pb-8">
      {/* Top Clinic Branding Bar */}
      <header className="sticky top-0 z-40 border-b border-klinik-border bg-white/95 py-3 shadow-xs backdrop-blur-md">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-klinik-primary text-white shadow-xs">
              <Shield className="h-5 w-5 text-klinik-gold" />
            </div>
            <div>
              <span className="block text-sm font-black tracking-tight text-klinik-primary">
                RUANG PULIH MAKASSAR
              </span>
              <span className="block text-[10px] font-medium text-klinik-muted">
                Totok Saraf & Terapi Holistik Fungsional
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-4 text-xs font-semibold text-klinik-muted">
            <span className="hidden sm:flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5 text-klinik-gold" />
              Jl. Batua Raya 10B No. 9
            </span>
            <a
              href={buildClinicWaUrl()}
              onClick={(e) => {
                e.preventDefault();
                trackPixelEvent(
                  'Lead',
                  { content_name: 'wa_express_web' },
                  'lead_wa_express'
                );
                const utm = getStoredUTM();
                const refCode = utm.utm_content || utm.utm_campaign || utm.utm_source || 'web_direct';
                const msg = `Halo Admin Ruang Pulih, saya melihat info dari Website Ruang Pulih Makassar dan ingin tanya/daftar sesi Totok Saraf.\n\n[Sumber: Website | Ref: ${refCode}]`;
                window.open(buildClinicWaUrl(msg), '_blank', 'noopener,noreferrer');
              }}
              className="flex items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 py-1.5 text-white font-bold text-xs sm:text-sm shadow-sm hover:bg-emerald-700 active:scale-95 transition"
            >
              <MessageCircle className="h-4 w-4 fill-current shrink-0" />
              <span className="hidden sm:inline">Chat WA Admin • {CLINIC_WA_DISPLAY}</span>
              <span className="sm:hidden">Chat WA Admin</span>
            </a>
          </div>
        </div>
      </header>

      {/* Main Funnel Container */}
      <main className="flex-1 px-4 py-5 sm:py-8 md:py-10">
        <div id="booking-container" className="mx-auto max-w-2xl">
          {/* STEP 1: FAST TRACK (ABOVE THE FOLD CLARITY & 1-TAP COMPLAINT) */}
          {step === 'FAST_TRACK' && (
            <div className="space-y-6">
              {/* 1. Above The Fold Clarity Hero */}
              <section className="rounded-2xl border border-klinik-border bg-white p-5 shadow-xs sm:p-7">
                <div className="text-center max-w-xl mx-auto">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-klinik-primary/10 px-3.5 py-1 text-xs font-black tracking-wide text-klinik-primary uppercase">
                    <Shield className="h-3.5 w-3.5 text-klinik-gold" />
                    <span>Terapi Privat 1-on-1 di Makassar</span>
                  </span>

                  <h1 className="mt-3 text-2xl font-black text-klinik-primary sm:text-3xl leading-snug">
                    Ikhtiar Pemulihan Saraf Kejepit, Kebas & Ketegangan Tubuh
                  </h1>

                  <p className="mt-2 text-sm sm:text-base leading-relaxed text-gray-700">
                    Kombinasi totok saraf terarah dan pemulihan sirkulasi alami. 1 pasien per sesi, tenang, higienis, dan tidak terburu-buru.
                  </p>
                </div>

                {/* 3 Kotak Transparansi Instan (Tarif, Lokasi, 3 Sesi Privat) */}
                <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {/* Tarif Terbuka */}
                  <div className="flex items-start gap-3 rounded-xl border border-emerald-100 bg-emerald-50/70 p-3.5">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white font-black text-sm">
                      Rp
                    </div>
                    <div>
                      <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                        Tarif Terbuka
                      </div>
                      <div className="text-base sm:text-lg font-black text-klinik-primary">
                        Rp 150.000 <span className="text-xs font-normal text-gray-500">/ 60 mnt</span>
                      </div>
                      <div className="text-[11px] text-gray-600">
                        Paket 3 Sesi: Rp 400.000
                      </div>
                    </div>
                  </div>

                  {/* Lokasi Praktik */}
                  <div className="flex items-start gap-3 rounded-xl border border-amber-100 bg-amber-50/70 p-3.5">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-600 text-white">
                      <MapPin className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="text-[11px] font-bold uppercase tracking-wider text-amber-900">
                        Lokasi Klinik
                      </div>
                      <div className="text-sm sm:text-base font-extrabold text-klinik-primary leading-tight mt-0.5">
                        Jl. Batua Raya 10B No. 9
                      </div>
                      <div className="text-[11px] text-gray-600">
                        Makassar (Panakkukang/Batua)
                      </div>
                    </div>
                  </div>

                  {/* 3 Sesi Privat Harian */}
                  <div className="flex items-start gap-3 rounded-xl border border-blue-100 bg-blue-50/70 p-3.5">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white">
                      <Clock className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="text-[11px] font-bold uppercase tracking-wider text-blue-900">
                        3 Sesi Privat (WITA)
                      </div>
                      <div className="text-sm sm:text-base font-extrabold text-klinik-primary mt-0.5">
                        10.00 • 16.00 • 19.00
                      </div>
                      <div className="text-[11px] text-gray-600">
                        Pagi, Sore & Malam
                      </div>
                    </div>
                  </div>
                </div>

                {/* Blok Edukasi Bahasa Awam (3 Kartu Ringkas) */}
                <div className="mt-6 border-t border-gray-100 pt-6">
                  <div className="text-center mb-4">
                    <span className="inline-block rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800 uppercase tracking-wider">
                      Mengenal Layanan Kami
                    </span>
                    <h3 className="mt-1.5 text-lg sm:text-xl font-bold text-klinik-primary">
                      Panduan Pemulihan Bertahap & Nyaman
                    </h3>
                  </div>

                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                    {/* Kartu 1: Apa Itu Totok Saraf? */}
                    <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-2xs hover:border-klinik-gold/60 transition">
                      <div className="flex items-center gap-2 mb-2 text-klinik-primary font-bold text-sm sm:text-base">
                        <Activity className="h-4 w-4 text-emerald-600 shrink-0" />
                        <h4>Apa Itu Totok Saraf?</h4>
                      </div>
                      <p className="text-xs sm:text-[13px] leading-relaxed text-gray-600">
                        Bayangkan jalur saraf dan pembuluh darah seperti selang air di dalam tubuh. Saat otot menegang bertahun-tahun, alirannya tersendat—memicu kebas, pinggang kaku, tengkuk berat, hingga badan mudah lemas. Totok Saraf menggunakan penekanan terarah pada titik simpul saraf (tanpa obat kimia & tanpa jarum) untuk membantu melonggarkan sumbatan agar aliran darah, oksigen, dan sinyal saraf kembali lancar.
                      </p>
                    </div>

                    {/* Kartu 2: Cari Akar Masalah (Holistik Fungsional) */}
                    <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-2xs hover:border-klinik-gold/60 transition">
                      <div className="flex items-center gap-2 mb-2 text-klinik-primary font-bold text-sm sm:text-base">
                        <Sparkles className="h-4 w-4 text-amber-600 shrink-0" />
                        <h4>Cari Akar Masalah</h4>
                      </div>
                      <p className="text-xs sm:text-[13px] leading-relaxed text-gray-600">
                        Pijat biasa sering hanya lega sebentar lalu kambuh lagi. Kami memadukan Totok Saraf dengan pendekatan Holistik Fungsional: mengevaluasi pola makan, kualitas tidur, beban pikiran, dan kebiasaan harian Anda untuk menemukan akar pemicu keluhan, lalu menyusun Panduan Pemulihan Lengkap yang terarah untuk dijalankan di rumah.
                      </p>
                    </div>

                    {/* Kartu 3: Kenapa Layak Anda Coba? */}
                    <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-2xs hover:border-klinik-gold/60 transition">
                      <div className="flex items-center gap-2 mb-2 text-klinik-primary font-bold text-sm sm:text-base">
                        <HeartHandshake className="h-4 w-4 text-blue-600 shrink-0" />
                        <h4>Kenapa Layak Anda Coba?</h4>
                      </div>
                      <p className="text-xs sm:text-[13px] leading-relaxed text-gray-600">
                        Setiap sesi berlangsung penuh 60 menit privat (1 pasien, 1 terapis)—tenang, higienis, tidak terburu-buru. Anda tidak hanya diterapi fisik, tetapi pulang membawa kejelasan langkah perbaikan tubuh secara terarah.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Kotak Disclaimer Jujur */}
                <div className="mt-5 rounded-2xl border-2 border-amber-300 bg-amber-50/80 p-4 sm:p-5 text-amber-950 shadow-xs">
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <h4 className="text-xs sm:text-sm font-black uppercase tracking-wider text-amber-900">
                        Catatan Jujur Sebelum Mendaftar:
                      </h4>
                      <p className="text-xs sm:text-[13px] leading-relaxed text-amber-900">
                        Layanan ini adalah ikhtiar terapi komplementer (pendukung) oleh praktisi terapi holistik, bukan layanan rumah sakit. Tidak ada jaminan kesembuhan 100% karena kondisi tubuh, usia, dan respons setiap orang berbeda-beda. Pemulihan yang baik butuh proses bertahap—jika Anda mencari hasil instan sekali datang langsung sembuh, layanan ini bukan untuk Anda. Untuk kondisi darurat, tetap utamakan penanganan rumah sakit.
                      </p>
                    </div>
                  </div>
                </div>
              </section>

              {/* 2. 1-Tap Keluhan Selector (Pangkas Friksi Formulir) */}
              <section id="fast-track-section" className="rounded-2xl border border-klinik-border bg-white p-5 shadow-xs sm:p-7">
                <div className="text-center max-w-xl mx-auto">
                  <span className="inline-block rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800 uppercase tracking-wider">
                    Langkah 1: Cukup 1 Tap
                  </span>
                  <h2 className="mt-2 text-xl sm:text-2xl font-black text-klinik-primary">
                    Pilih Keluhan Tubuh yang Paling Mengganggu
                  </h2>
                  <p className="mt-1 text-xs sm:text-sm text-klinik-muted">
                    Ketuk salah satu pilihan di bawah untuk langsung membuka slot jam terapi yang masih kosong:
                  </p>
                </div>

                <div className="mt-5 space-y-3">
                  {QUICK_COMPLAINTS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleQuickComplaintSelect(item.category, item.title)}
                      className="group flex w-full items-start justify-between gap-3 rounded-2xl border-2 border-klinik-border bg-white p-4 text-left transition-all hover:border-klinik-primary hover:bg-emerald-50/40 active:scale-[0.99] shadow-xs"
                    >
                      <div className="flex items-start gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-klinik-primary/10 text-klinik-primary group-hover:bg-klinik-primary group-hover:text-white transition">
                          <Activity className="h-5 w-5" />
                        </div>
                        <div>
                          <div className="inline-block rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-bold text-gray-600 group-hover:bg-emerald-100 group-hover:text-emerald-800 transition">
                            {item.badge}
                          </div>
                          <h3 className="mt-1 text-sm sm:text-base font-bold text-klinik-primary">
                            {item.title}
                          </h3>
                          <p className="mt-0.5 text-xs text-klinik-muted leading-relaxed">
                            {item.desc}
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="h-5 w-5 shrink-0 text-gray-400 group-hover:text-klinik-primary group-hover:translate-x-0.5 transition mt-2" />
                    </button>
                  ))}
                </div>

                {/* Secondary Option: Skrining 5 Pertanyaan */}
                <div className="mt-6 border-t border-gray-100 pt-4 text-center">
                  <button
                    type="button"
                    onClick={() => setStep('FULL_QUIZ')}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-klinik-muted hover:text-klinik-primary transition"
                  >
                    <HelpCircle className="h-3.5 w-3.5" />
                    <span>Ingin skrining lengkap 5 pertanyaan? Klik di sini</span>
                  </button>
                </div>
              </section>
            </div>
          )}

          {/* STEP: FULL QUIZ (5 PERTANYAAN MENDALAM) */}
          {step === 'FULL_QUIZ' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setStep('FAST_TRACK')}
                  className="text-xs text-klinik-primary underline hover:text-klinik-gold font-semibold"
                >
                  ← Kembali ke Pilih Cepat 1-Tap
                </button>
                <span className="text-xs text-klinik-muted font-medium">
                  Skrining Klinis Mandiri
                </span>
              </div>

              <TriageQuiz
                onComplete={handleQuizComplete}
                isLoading={isLoadingAnalysis}
              />
            </div>
          )}

          {/* STEP: ANALYSIS RESULT */}
          {step === 'ANALYSIS' && analysisResult && (
            <TriageResult
              analysis={analysisResult}
              onProceedToBooking={handleProceedToBooking}
            />
          )}

          {/* STEP: BOOKING FORM (PILIH TANGGAL & 3 SLOT JAM KOSONG) */}
          {step === 'BOOKING' && (
            <div className="space-y-4">
              {selectedComplaintLabel && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-3.5 text-xs text-emerald-950 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CheckCircle className="h-4 w-4 text-emerald-600 shrink-0" />
                    <div>
                      <span className="text-emerald-700 font-semibold">Keluhan Terpilih: </span>
                      <strong>{selectedComplaintLabel}</strong>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStep('FAST_TRACK')}
                    className="text-[11px] text-klinik-primary font-bold underline shrink-0 ml-2"
                  >
                    Ubah
                  </button>
                </div>
              )}

              <SlotBookingForm
                leadId={leadId}
                packageType={selectedPackage}
                initialComplaint={triageAnswers?.complaint_category || selectedComplaintLabel || ''}
                onSuccess={handleBookingSuccess}
                onBack={() => setStep('FAST_TRACK')}
              />
            </div>
          )}

          {/* STEP: BOOKING SUCCESS TICKET */}
          {step === 'SUCCESS' && bookingResult && (
            <BookingSuccessTicket
              booking={bookingResult}
              onReset={() => {
                setStep('FAST_TRACK');
                setSelectedComplaintLabel('');
                setLeadId(null);
                setAnalysisResult(null);
              }}
            />
          )}
        </div>
      </main>

      {/* Sticky Mobile Action Bar (Penyelamat Drop-Off via WA & Booking Online) */}
      {step !== 'SUCCESS' && (
        <StickyMobileActionBar onSelectSchedule={scrollToBookingFlow} />
      )}

      {/* Footer */}
      <footer className="mt-auto border-t border-klinik-border bg-white py-6 text-center text-xs text-klinik-muted">
        <div className="mx-auto max-w-xl px-4 space-y-2">
          <p className="font-semibold text-klinik-primary">
            Ruang Pulih Makassar • Totok Saraf & Terapi Holistik Fungsional
          </p>
          <p>
            Jl. Batua Raya 10B No. 9, Makassar, Sulawesi Selatan (WITA / UTC+8) • WhatsApp: {CLINIC_WA_DISPLAY}
          </p>
          <p className="text-[11px] leading-relaxed text-gray-400 pt-2 border-t border-gray-100">
            *Disclaimer Layanan: Ruang Pulih Makassar menyediakan terapi komplementer holistik dan totok saraf integratif sebagai ikhtiar pendukung pemulihan tubuh. Layanan ini bukan pengganti penanganan medis gawat darurat dan tidak menganjurkan penghentian obat resep medis secara mendadak tanpa konsultasi dengan tenaga medis yang merawat. Hasil dan durasi pemulihan dapat bervariasi pada setiap individu sesuai kondisi biologis tubuh.
          </p>
        </div>
      </footer>
    </div>
  );
}
