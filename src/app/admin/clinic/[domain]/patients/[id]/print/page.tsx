'use client';

import { useState, useEffect, use, Fragment } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  Printer,
  ArrowLeft,
  ShieldCheck,
  ShieldAlert,
  Loader2,
  AlertTriangle,
  Scissors,
} from 'lucide-react';
import type { ClinicDomain } from '@/types/database';
import {
  buildInternalPractitionerPrintModel,
  buildSafePatientPrintModel,
  type PrintDocumentMode,
} from '@/lib/clinic/print-isolation';
import { CLINIC_WA_DISPLAY } from '@/lib/config/clinic';

const SCRIPT_SEGMENT_TITLES = [
  { key: '1_pretalk_safety', title: 'Segmen 1 — Pre-Talk & Rasa Aman' },
  { key: '2_vakog_induction', title: 'Segmen 2 — Induksi VAKOG' },
  { key: '3_deepening_safe_place', title: 'Segmen 3 — Deepening & Ruang Aman' },
  {
    key: '4_therapeutic_reframing_somatic_release',
    title: 'Segmen 4 — Terapi Inti, Reframing & Pelepasan Somatik',
  },
  {
    key: '5_anchor_and_post_hypnotic_cue',
    title: 'Segmen 5 — Penguncian Anchor & Post-Hypnotic Cue',
  },
  {
    key: '6_emerging_alert_orientation',
    title: 'Segmen 6 — Terminasi (Emerging) Segar & Terorientasi',
  },
] as const;

function renderPrintScriptCues(text: string) {
  const parts = text.split(/(\[[^\]]+\])/g);
  return parts.map((part, idx) => {
    if (part.startsWith('[') && part.endsWith(']')) {
      return (
        <span
          key={idx}
          className="font-bold italic text-indigo-900 bg-indigo-50 px-1 rounded print:bg-transparent print:text-black"
        >
          {part}
        </span>
      );
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

function formatIndoDate(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Makassar',
  });
}

export default function ClinicA4PrintPage({
  params,
}: {
  params: Promise<{ domain: string; id: string }>;
}) {
  const resolvedParams = use(params);
  const searchParams = useSearchParams();

  const domain: ClinicDomain =
    resolvedParams.domain === 'hipnoterapi' || resolvedParams.domain === 'hp'
      ? 'hipnoterapi'
      : 'totok_saraf';
  const patientId = resolvedParams.id;
  const encounterIdParam = searchParams.get('encounterId');
  const rawMode = searchParams.get('mode');
  const mode: PrintDocumentMode =
    domain === 'hipnoterapi' && rawMode === 'practitioner_script'
      ? 'practitioner_script'
      : 'patient';

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [patient, setPatient] = useState<Record<string, any> | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [encounter, setEncounter] = useState<Record<string, any> | null>(null);
  const [firstBaselineScore, setFirstBaselineScore] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadData() {
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetch(
          `/api/admin/clinic/patients/${encodeURIComponent(patientId)}?domain=${domain}`,
          { cache: 'no-store' }
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Gagal memuat data cetak.');

        if (cancelled) return;
        setPatient(data.patient || null);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const list = (data.encounters || []) as Array<Record<string, any>>;
        const chosen =
          (encounterIdParam && list.find((e) => e.id === encounterIdParam)) || list[0] || null;
        setEncounter(chosen);
        setFirstBaselineScore(
          typeof data.progress?.firstBaselineScore === 'number'
            ? data.progress.firstBaselineScore
            : null
        );
      } catch (err) {
        if (!cancelled) setErrorMsg((err as Error).message);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    loadData();
    return () => {
      cancelled = true;
    };
  }, [patientId, domain, encounterIdParam]);

  const isHipno = domain === 'hipnoterapi';
  const isPractitionerScript = mode === 'practitioner_script';
  const backHref = `/admin/clinic/${domain}/patients/${patientId}`;

  return (
    <div className="min-h-screen bg-slate-100 print:bg-white text-slate-900">
      {/* Native A4 Print Rules — Zero External PDF Dependencies */}
      <style jsx global>{`
        @page {
          size: A4;
          margin: 14mm;
        }
        @media print {
          body {
            background: #ffffff !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .a4-avoid-break {
            break-inside: avoid;
            page-break-inside: avoid;
          }
        }
      `}</style>

      {/* Non-Print Control Toolbar */}
      <div className="print:hidden sticky top-0 z-50 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur-xs shadow-2xs">
        <div className="mx-auto flex max-w-[210mm] flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Link
              href={backHref}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Kembali ke Rekam Medis</span>
            </Link>

            {isPractitionerScript ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-red-300 bg-red-50 px-3 py-1 text-[11px] font-extrabold text-red-900">
                <ShieldAlert className="h-3.5 w-3.5 text-red-600" />
                <span>Dokumen Internal Praktisi — Rahasia</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 text-[11px] font-extrabold text-emerald-900">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                <span>Dokumen Pasien — Aman Dibagikan</span>
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            disabled={isLoading || !patient || !encounter}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold text-white shadow-xs transition disabled:opacity-50 ${
              isPractitionerScript
                ? 'bg-red-700 hover:bg-red-800'
                : isHipno
                ? 'bg-indigo-700 hover:bg-indigo-800'
                : 'bg-emerald-700 hover:bg-emerald-800'
            }`}
          >
            <Printer className="h-4 w-4" />
            <span>Cetak / Simpan PDF (A4)</span>
          </button>
        </div>
      </div>

      {/* A4 Sheet Container */}
      <div className="mx-auto my-6 max-w-[210mm] bg-white px-7 py-8 shadow-lg print:my-0 print:max-w-none print:p-0 print:shadow-none">
        {isLoading ? (
          <div className="py-24 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
            <Loader2 className="h-5 w-5 animate-spin text-emerald-700" />
            <span>Menyiapkan lembar A4 Peta Harta Karun...</span>
          </div>
        ) : errorMsg || !patient || !encounter ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-xs text-red-900 flex items-start gap-2.5">
            <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-extrabold">Dokumen Belum Dapat Dicetak</div>
              <p className="mt-1">
                {errorMsg || 'Belum ada kunjungan dengan hasil Analisa AI pada pasien ini.'}
              </p>
            </div>
          </div>
        ) : isPractitionerScript ? (
          /* =================================================================
             MODE INTERNAL PRAKTISI CHT (RAHASA — JANGAN DIBERIKAN KE PASIEN)
             ================================================================= */
          (() => {
            const doc = buildInternalPractitionerPrintModel({ patient, encounter });
            const script = doc.cockpit?.full_cht_script || null;

            return (
              <article className="space-y-5">
                <div className="rounded-xl border-2 border-red-600 bg-red-50 px-4 py-2.5 text-center">
                  <div className="text-xs font-black tracking-wider text-red-800 uppercase">
                    DOKUMEN INTERNAL PRAKTISI — JANGAN DIBERIKAN KE PASIEN
                  </div>
                  <div className="text-[10px] text-red-700">
                    Ruang Pulih Makassar • Ahmad Jawahir Zain, CHt • Skrip Sesi Hipnoterapi Klinis
                  </div>
                </div>

                {/* Compact Client Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-200 pb-3 text-xs">
                  <div>
                    <div className="text-base font-black text-indigo-950">{doc.patientName}</div>
                    <div className="font-mono text-[11px] text-slate-600">
                      {doc.mrn} • Sesi ke-{doc.visitNumber} • {formatIndoDate(doc.encounterDate)}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
                    {doc.sudsPre !== null && (
                      <span className="rounded bg-indigo-100 px-2 py-0.5 text-indigo-900">
                        SUDS Awal: {doc.sudsPre}/10
                      </span>
                    )}
                    {doc.vakog && (
                      <span className="rounded bg-violet-100 px-2 py-0.5 text-violet-900">
                        VAKOG: {doc.vakog}
                      </span>
                    )}
                    {doc.safePlace && (
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-800">
                        Ruang Aman: {doc.safePlace}
                      </span>
                    )}
                  </div>
                </div>

                {/* Formulasi 4P Ringkas */}
                {doc.stage1 && (
                  <section className="a4-avoid-break rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-2 text-[11px]">
                    <div className="font-black text-indigo-950 uppercase tracking-wide">
                      Ringkasan Formulasi Kasus 4P
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <strong>Predisposing:</strong> {doc.stage1.formulation_4p.predisposing}
                      </div>
                      <div>
                        <strong>Precipitating:</strong> {doc.stage1.formulation_4p.precipitating}
                      </div>
                      <div>
                        <strong>Perpetuating Loop:</strong>{' '}
                        {doc.stage1.formulation_4p.perpetuating_loop}
                      </div>
                      <div>
                        <strong>Protective Assets:</strong>{' '}
                        {doc.stage1.formulation_4p.protective_assets}
                      </div>
                    </div>
                  </section>
                )}

                {/* Pre-Talk Reframing */}
                {doc.cockpit?.pretalk_reframing_points && (
                  <section className="a4-avoid-break rounded-xl border border-slate-200 p-3.5 text-[11px] space-y-1">
                    <div className="font-extrabold text-indigo-950">Poin Kunci Pre-Talk</div>
                    <ul className="list-disc pl-4 space-y-0.5 text-slate-800">
                      {doc.cockpit.pretalk_reframing_points.map((pt, i) => (
                        <li key={i}>{pt}</li>
                      ))}
                    </ul>
                  </section>
                )}

                {/* 6 Segments Full Reading Script (12pt, 1.65 line-height) */}
                {script ? (
                  <div className="space-y-4">
                    {SCRIPT_SEGMENT_TITLES.map((seg) => (
                      <section
                        key={seg.key}
                        className="a4-avoid-break rounded-xl border border-indigo-200 bg-white p-4 space-y-1.5"
                      >
                        <div className="text-xs font-black uppercase tracking-wide text-indigo-800 border-b border-indigo-100 pb-1">
                          {seg.title}
                        </div>
                        <p className="font-serif text-[12pt] leading-[1.65] text-slate-900 whitespace-pre-line">
                          {renderPrintScriptCues(script[seg.key])}
                        </p>
                      </section>
                    ))}
                  </div>
                ) : doc.cockpit?.stabilization_grounding_only ? (
                  <section className="a4-avoid-break rounded-xl border-2 border-red-500 bg-red-50 p-4 space-y-2 text-xs text-red-950">
                    <div className="font-black">
                      MODE KONTRAINDIKASI — STABILISASI SADAR & RUJUKAN SAJA
                    </div>
                    <p>{doc.cockpit.stabilization_grounding_only.safety_notice}</p>
                    <ol className="list-decimal pl-5 space-y-1">
                      {doc.cockpit.stabilization_grounding_only.conscious_grounding_steps.map(
                        (st, i) => (
                          <li key={i}>{st}</li>
                        )
                      )}
                    </ol>
                    <p>
                      <strong>Arahan Rujukan:</strong>{' '}
                      {doc.cockpit.stabilization_grounding_only.referral_guidance}
                    </p>
                  </section>
                ) : (
                  <p className="text-xs text-slate-500 italic">
                    Skrip sesi belum disusun pada kunjungan ini. Jalankan Staged AI Tahap 1 & 2 di
                    halaman Rekam Medis terlebih dahulu.
                  </p>
                )}

                {doc.cockpit?.post_session_suds_guide && (
                  <section className="a4-avoid-break rounded-xl border border-indigo-200 bg-indigo-50/40 p-3 text-[11px] text-indigo-950">
                    <strong>Cek SUDS Pasca-Sesi:</strong> {doc.cockpit.post_session_suds_guide}
                  </section>
                )}
              </article>
            );
          })()
        ) : (
          /* =================================================================
             MODE PASIEN: PETA HARTA KARUN PEMULIHAN 21 HARI (100% AMAN DIBAGIKAN)
             ================================================================= */
          (() => {
            const doc = buildSafePatientPrintModel({
              domain,
              patient,
              encounter,
              firstBaselineScore,
            });

            const headerBorder = isHipno ? 'border-indigo-800' : 'border-emerald-800';
            const accentBg = isHipno ? 'bg-indigo-900' : 'bg-emerald-800';
            const softBg = isHipno ? 'bg-indigo-50/60 border-indigo-200' : 'bg-[#FAF8F2] border-emerald-200';
            const titleColor = isHipno ? 'text-indigo-950' : 'text-emerald-950';

            return (
              <article className="space-y-5">
                {/* Official Clinic Letterhead */}
                <header
                  className={`flex items-start justify-between gap-4 border-b-2 ${headerBorder} pb-3.5`}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${accentBg} text-white font-serif text-lg font-black`}
                    >
                      RP
                    </div>
                    <div>
                      <div className={`text-lg font-black tracking-tight ${titleColor}`}>
                        RUANG PULIH MAKASSAR
                      </div>
                      <div className="text-xs font-bold text-slate-700">{doc.clinicSubtitle}</div>
                      <div className="text-[10.5px] text-slate-500 mt-0.5">
                        Praktisi: <strong>Ahmad Jawahir Zain, CHt</strong> • Jl. Batua Raya 10B No. 9, Makassar • WA: {CLINIC_WA_DISPLAY}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`inline-block rounded-lg ${accentBg} px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-white`}
                    >
                      Peta Harta Karun 21 Hari
                    </div>
                    <div className="mt-1 font-mono text-[11px] font-bold text-slate-700">
                      {doc.mrn}
                    </div>
                  </div>
                </header>

                {/* Patient Identity & Visit Progress Summary */}
                <section
                  className={`a4-avoid-break rounded-xl border ${softBg} px-4 py-3 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs`}
                >
                  <div className="space-y-0.5">
                    <div>
                      <span className="text-slate-500">Nama:</span>{' '}
                      <strong className="text-slate-900">{doc.patientName}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Tanggal Sesi:</span>{' '}
                      <span className="font-semibold">{formatIndoDate(doc.encounterDate)}</span>
                    </div>
                  </div>
                  <div className="sm:text-right space-y-0.5">
                    <div>
                      <span className="text-slate-500">Kunjungan:</span>{' '}
                      <strong>Sesi ke-{doc.visitNumber}</strong>
                    </div>
                    {doc.scoreTrendText && (
                      <div className={`font-extrabold ${titleColor}`}>{doc.scoreTrendText}</div>
                    )}
                  </div>
                </section>

                {/* SAFETY REFERRAL ONLY MODE (Red Flag / Contraindicated) */}
                {doc.isSafetyReferralOnly && doc.safetyReferralSummary ? (
                  <section className="a4-avoid-break rounded-xl border-2 border-red-400 bg-red-50/70 p-5 space-y-3 text-xs text-red-950">
                    <div className="text-sm font-black text-red-800">
                      Catatan Keselamatan & Saran Evaluasi Medis
                    </div>
                    <p className="leading-relaxed">{doc.safetyReferralSummary.notice}</p>
                    <div className="space-y-1">
                      <div className="font-extrabold">Langkah Stabilisasi Aman di Rumah:</div>
                      <ol className="list-decimal pl-5 space-y-1">
                        {doc.safetyReferralSummary.steps.map((st, i) => (
                          <li key={i}>{st}</li>
                        ))}
                      </ol>
                    </div>
                    <div className="rounded-lg bg-white border border-red-200 p-3 font-semibold">
                      {doc.safetyReferralSummary.guidance}
                    </div>
                  </section>
                ) : domain === 'totok_saraf' && doc.totokTreasureMap ? (
                  /* TOTOK SARAF PATIENT TREASURE MAP (EMERALD + WARM IVORY) */
                  <>
                    {/* Blok 1: Cermin Kondisi Tubuh */}
                    <section
                      className={`a4-avoid-break rounded-xl border ${softBg} p-4 space-y-1.5 text-xs`}
                    >
                      <h2 className={`text-xs font-black uppercase tracking-wide ${titleColor}`}>
                        1. Cermin Kondisi Tubuh Anda (Aha! Moment)
                      </h2>
                      <p className="text-slate-800 leading-relaxed whitespace-pre-line">
                        {doc.totokTreasureMap.aha_mirror_letter}
                      </p>
                    </section>

                    {/* Blok 2: Peta 3 Fase Pemulihan 21 Hari */}
                    <section className="a4-avoid-break space-y-2">
                      <h2 className={`text-xs font-black uppercase tracking-wide ${titleColor}`}>
                        2. Peta 3 Fase Pemulihan 21 Hari
                      </h2>
                      <div className="grid grid-cols-3 gap-2.5 text-[11px]">
                        {doc.totokTreasureMap.recovery_phases_21_days.map((pos, idx) => (
                          <div
                            key={idx}
                            className="rounded-xl border border-emerald-200 bg-white p-3 space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-1 border-b border-emerald-100 pb-1">
                              <span className="font-black text-emerald-950">{pos.phase_label}</span>
                              <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9.5px] font-bold text-emerald-900">
                                {pos.days_range}
                              </span>
                            </div>
                            <p className="font-semibold text-slate-800 leading-snug">
                              {pos.objective}
                            </p>
                            <p className="text-[10.5px] text-slate-600 leading-snug">
                              <strong>Reaksi Wajar:</strong> {pos.expected_body_response}
                            </p>
                            <p className="rounded bg-emerald-50 p-1.5 text-[10px] text-emerald-950">
                              <strong>Target Pos:</strong> {pos.milestone_check}
                            </p>
                          </div>
                        ))}
                      </div>
                    </section>

                    {/* Blok 3: Ritual Harian Presisi di Rumah */}
                    <section className="a4-avoid-break space-y-2.5">
                      <h2 className={`text-xs font-black uppercase tracking-wide ${titleColor}`}>
                        3. Ritual Harian Presisi di Rumah
                      </h2>
                      <div className="grid grid-cols-2 gap-3 text-[11px]">
                        <div className="rounded-xl border border-emerald-200 bg-white p-3.5 space-y-2">
                          <div className="font-extrabold text-emerald-950">
                            Gerakan Korektif Harian
                          </div>
                          {doc.totokTreasureMap.daily_precision_rituals.corrective_movements.map(
                            (mv, i) => (
                              <div key={i} className="border-l-2 border-emerald-500 pl-2.5 space-y-0.5">
                                <div className="font-bold text-slate-900">
                                  {i + 1}. {mv.name}
                                </div>
                                <div className="text-[10.5px] font-bold text-emerald-800">
                                  {mv.dosage}
                                </div>
                                <div className="text-[10px] text-slate-600">{mv.purpose}</div>
                              </div>
                            )
                          )}
                        </div>

                        <div className="space-y-2.5">
                          <div className="rounded-xl border border-teal-200 bg-teal-50/40 p-3 space-y-1">
                            <div className="font-extrabold text-teal-950">
                              Herbal Nusantara:{' '}
                              {doc.totokTreasureMap.daily_precision_rituals.herbal_nusantara.name}
                            </div>
                            <p className="text-[10.5px] text-slate-800">
                              <strong>Takaran:</strong>{' '}
                              {
                                doc.totokTreasureMap.daily_precision_rituals.herbal_nusantara
                                  .exact_recipe
                              }
                            </p>
                            <p className="text-[10.5px] text-teal-900">
                              <strong>Waktu & Jeda Obat:</strong>{' '}
                              {
                                doc.totokTreasureMap.daily_precision_rituals.herbal_nusantara
                                  .timing_and_drug_gap
                              }
                            </p>
                          </div>

                          <div className="rounded-xl border border-slate-200 bg-[#FAF8F2] p-3 space-y-1">
                            <div className="font-extrabold text-slate-900">
                              Pola Makan Harian Makassar
                            </div>
                            <p className="text-[10px] text-slate-700">
                              <strong>Pagi:</strong>{' '}
                              {doc.totokTreasureMap.daily_precision_rituals.makassar_meal_plan.pagi}
                            </p>
                            <p className="text-[10px] text-slate-700">
                              <strong>Siang:</strong>{' '}
                              {
                                doc.totokTreasureMap.daily_precision_rituals.makassar_meal_plan
                                  .siang
                              }
                            </p>
                            <p className="text-[10px] text-slate-700">
                              <strong>Malam:</strong>{' '}
                              {
                                doc.totokTreasureMap.daily_precision_rituals.makassar_meal_plan
                                  .malam
                              }
                            </p>
                            <p className="text-[10px] text-emerald-900">
                              <strong>Hidrasi:</strong>{' '}
                              {
                                doc.totokTreasureMap.daily_precision_rituals.makassar_meal_plan
                                  .hidrasi
                              }
                            </p>
                          </div>
                        </div>
                      </div>
                    </section>

                    {/* Blok 4: Kompas Darurat */}
                    <section className="a4-avoid-break space-y-1.5">
                      <h2 className={`text-xs font-black uppercase tracking-wide ${titleColor}`}>
                        4. Kompas Darurat (Jika Terjadi X → Lakukan Y)
                      </h2>
                      <table className="w-full border-collapse rounded-xl overflow-hidden border border-slate-300 text-[11px]">
                        <thead>
                          <tr className="bg-emerald-800 text-white text-left">
                            <th className="py-1.5 px-3 w-2/5">Jika Terjadi</th>
                            <th className="py-1.5 px-3">Langkah yang Dilakukan</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {doc.totokTreasureMap.emergency_compass.map((row, i) => (
                            <tr key={i} className="bg-white">
                              <td className="py-2 px-3 font-bold text-slate-800">
                                {row.trigger_if}
                              </td>
                              <td className="py-2 px-3 text-slate-700">{row.action_do}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </section>
                  </>
                ) : domain === 'hipnoterapi' && doc.hypnoTreasureMap ? (
                  /* HIPNOTERAPI PATIENT TREASURE MAP (DEEP INDIGO + WARM GOLD) */
                  <>
                    {/* Blok 1: Cermin Pemahaman Diri */}
                    <section
                      className={`a4-avoid-break rounded-xl border ${softBg} p-4 space-y-1.5 text-xs`}
                    >
                      <h2 className={`text-xs font-black uppercase tracking-wide ${titleColor}`}>
                        1. Cermin Pemahaman Diri (Aha! Moment)
                      </h2>
                      <p className="text-slate-800 leading-relaxed whitespace-pre-line">
                        {doc.hypnoTreasureMap.aha_mirror_letter}
                      </p>
                    </section>

                    {/* Blok 2: Peta 3 Fase Pemulihan 21 Hari */}
                    <section className="a4-avoid-break space-y-2">
                      <h2 className={`text-xs font-black uppercase tracking-wide ${titleColor}`}>
                        2. Peta 3 Fase Pemulihan 21 Hari
                      </h2>
                      <div className="grid grid-cols-3 gap-2.5 text-[11px]">
                        {doc.hypnoTreasureMap.recovery_phases_21_days.map((pos, idx) => (
                          <div
                            key={idx}
                            className="rounded-xl border border-indigo-200 bg-white p-3 space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-1 border-b border-indigo-100 pb-1">
                              <span className="font-black text-indigo-950">{pos.phase_label}</span>
                              <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[9.5px] font-bold text-indigo-900">
                                {pos.days_range}
                              </span>
                            </div>
                            <p className="font-semibold text-slate-800 leading-snug">
                              {pos.objective}
                            </p>
                            <p className="text-[10.5px] text-slate-600 leading-snug">
                              <strong>Perubahan Batin:</strong> {pos.expected_inner_shift}
                            </p>
                            <p className="rounded bg-indigo-50 p-1.5 text-[10px] text-indigo-950">
                              <strong>Pos Cek:</strong> {pos.milestone_check}
                            </p>
                          </div>
                        ))}
                      </div>
                    </section>

                    {/* Blok 3: Self-Hypnosis 5 Menit + Cut-Out Kartu Penguatan Personal */}
                    <section className="a4-avoid-break grid grid-cols-2 gap-3 text-[11px]">
                      <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3.5 space-y-1.5">
                        <h2 className="text-xs font-black uppercase tracking-wide text-indigo-950">
                          3. Panduan Self-Hypnosis 5 Menit Sebelum Tidur
                        </h2>
                        <p className="text-slate-800 leading-relaxed whitespace-pre-line">
                          {doc.hypnoTreasureMap.self_hypnosis_5_min_guide}
                        </p>
                      </div>

                      <div className="rounded-xl border-2 border-dashed border-amber-500 bg-[#FFFDF7] p-3.5 space-y-2">
                        <div className="flex items-center justify-between text-xs font-black text-indigo-950">
                          <span>Kartu Penguatan Personal</span>
                          <span className="inline-flex items-center gap-1 text-[9.5px] font-bold text-amber-700">
                            <Scissors className="h-3 w-3" />
                            <span>Simpan / Gunting</span>
                          </span>
                        </div>
                        <div className="space-y-1.5">
                          {doc.hypnoTreasureMap.personal_affirmation_card.map((aff, i) => (
                            <div
                              key={i}
                              className="rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 font-serif italic text-[11px] text-indigo-950"
                            >
                              &ldquo;{aff}&rdquo;
                            </div>
                          ))}
                        </div>
                      </div>
                    </section>

                    {/* Blok 4: Protokol Darurat 90 Detik & Kompas Darurat */}
                    <section className="a4-avoid-break space-y-2.5">
                      <div className="rounded-xl border border-violet-300 bg-violet-50/50 p-3.5 text-[11px] space-y-1">
                        <h2 className="text-xs font-black uppercase tracking-wide text-indigo-950">
                          4. Protokol Darurat 90 Detik (Saat Cemas / Overthinking Mendadak)
                        </h2>
                        <ol className="list-decimal pl-5 space-y-1 text-slate-800">
                          {doc.hypnoTreasureMap.emergency_90_sec_protocol.map((step, i) => (
                            <li key={i}>{step}</li>
                          ))}
                        </ol>
                      </div>

                      <table className="w-full border-collapse rounded-xl overflow-hidden border border-slate-300 text-[11px]">
                        <thead>
                          <tr className="bg-indigo-900 text-white text-left">
                            <th className="py-1.5 px-3 w-2/5">Jika Terjadi</th>
                            <th className="py-1.5 px-3">Langkah yang Dilakukan</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {doc.hypnoTreasureMap.emergency_compass.map((row, i) => (
                            <tr key={i} className="bg-white">
                              <td className="py-2 px-3 font-bold text-slate-800">
                                {row.trigger_if}
                              </td>
                              <td className="py-2 px-3 text-slate-700">{row.action_do}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </section>
                  </>
                ) : (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-xs text-amber-950">
                    Peta Harta Karun 21 Hari belum disusun untuk kunjungan ini. Silakan kembali ke
                    Rekam Medis dan jalankan Staged AI Tahap 1 & 2 terlebih dahulu.
                  </div>
                )}

                {/* Official Footer & Digital Signature */}
                <footer className="a4-avoid-break border-t border-slate-300 pt-3 flex items-end justify-between gap-4 text-[10px] text-slate-600">
                  <div className="max-w-md space-y-0.5 leading-snug">
                    <div className="font-bold text-slate-800">Catatan Keamanan & Jadwal Kontrol</div>
                    <p>
                      Panduan ini merupakan ikhtiar pemulihan terarah pendamping dan tidak
                      menggantikan diagnosis maupun penanganan darurat fasilitas medis. Jangan
                      menghentikan obat rutin tanpa persetujuan tenaga medis yang meresepkan.
                    </p>
                    <p>
                      Konfirmasi jadwal sesi evaluasi berikutnya via WA Admin Ruang Pulih Makassar:
                      <strong> {CLINIC_WA_DISPLAY}</strong>.
                    </p>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-[10px] text-slate-500">Makassar, Ruang Pulih</div>
                    <div className="mt-3 font-serif text-sm font-bold italic text-slate-900">
                      Ahmad Jawahir Zain, CHt
                    </div>
                    <div className="text-[9.5px] font-bold text-slate-600">
                      Praktisi Totok Saraf & Hipnoterapi Klinis
                    </div>
                  </div>
                </footer>
              </article>
            );
          })()
        )}
      </div>
    </div>
  );
}
