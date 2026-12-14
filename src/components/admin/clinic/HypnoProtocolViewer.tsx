'use client';

import { useState, Fragment } from 'react';
import {
  Sparkles,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Brain,
  BookOpen,
  Map,
  MessageSquare,
  Copy,
  Check,
  ExternalLink,
  Loader2,
  AlertTriangle,
  Type,
  Compass,
  Heart,
  Zap,
  Printer,
  ChevronDown,
} from 'lucide-react';
import type { HypnoStage1Output, HypnoStage2Output } from '@/lib/ai/v3/staged-engine';
import type { QualityAuditReport } from '@/lib/ai/v3/quality-critic';
import type { StoredMeta } from '@/components/admin/clinic/TotokProtocolViewer';
import { humanizeClinicalObject } from '@/lib/ai/v3/plain-language';

interface HypnoProtocolViewerProps {
  stage1: (HypnoStage1Output & { _meta?: StoredMeta }) | null;
  stage2: (HypnoStage2Output & { quality_audit?: QualityAuditReport | null; _meta?: StoredMeta }) | null;
  patientId?: string;
  encounterId?: string;
  patientWa: string;
  isLocked?: boolean;
  runningStage: 0 | 1 | 2;
  errorState: { stage: 1 | 2; message: string } | null;
  onRunFullPipeline: () => void;
  onRegenerateStage2: () => void;
  onRetryFailedStage: (stage: 1 | 2) => void;
}

const SCRIPT_SEGMENTS = [
  { key: '1_pretalk_safety', shortLabel: '1. Obrolan Awal', title: 'Segmen 1 — Obrolan Pembuka & Rasa Aman' },
  { key: '2_vakog_induction', shortLabel: '2. Relaksasi Awal', title: 'Segmen 2 — Panduan Relaksasi Awal' },
  { key: '3_deepening_safe_place', shortLabel: '3. Ketenangan Dalam', title: 'Segmen 3 — Memperdalam Ketenangan & Ruang Nyaman' },
  {
    key: '4_therapeutic_reframing_somatic_release',
    shortLabel: '4. Terapi & Pelepasan',
    title: 'Segmen 4 — Pengolahan Emosi, Sudut Pandang Baru & Pelepasan Tubuh',
  },
  {
    key: '5_anchor_and_post_hypnotic_cue',
    shortLabel: '5. Jangkar Tenang',
    title: 'Segmen 5 — Penguncian Jangkar Ketenangan Harian',
  },
  {
    key: '6_emerging_alert_orientation',
    shortLabel: '6. Bangun Segar',
    title: 'Segmen 6 — Penutupan Sesi: Bangun Segar & Sadar Penuh',
  },
] as const;

/**
 * Renders vocal/pause cues inside brackets (e.g., `[jeda 3 detik]`, `[perlambat suara]`)
 * with soft amber/violet visual highlights for effortless reading during live sessions.
 */
function renderScriptWithCueHighlights(text: string) {
  const parts = text.split(/(\[[^\]]+\])/g);
  return parts.map((part, idx) => {
    if (part.startsWith('[') && part.endsWith(']')) {
      return (
        <span
          key={idx}
          className="mx-1 inline-block rounded-md border border-amber-300 bg-amber-100/90 px-2 py-0.5 font-sans text-xs font-extrabold text-amber-950 align-middle"
        >
          {part}
        </span>
      );
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

export default function HypnoProtocolViewer({
  stage1,
  stage2,
  patientId,
  encounterId,
  patientWa,
  isLocked = false,
  runningStage,
  errorState,
  onRunFullPipeline,
  onRegenerateStage2,
  onRetryFailedStage,
}: HypnoProtocolViewerProps) {
  const [subTab, setSubTab] = useState<'SCRIPT' | 'TREASURE_MAP' | 'WA'>('SCRIPT');
  const [largeFont, setLargeFont] = useState(false);
  const [copiedWa, setCopiedWa] = useState(false);
  const [showClinicalDetails, setShowClinicalDetails] = useState(false);

  // Convert any previously saved encounter outputs into plain everyday Indonesian automatically
  const displayStage1 = stage1
    ? humanizeClinicalObject(stage1, { stripPointCodes: !showClinicalDetails })
    : null;
  const displayStage2 = stage2
    ? humanizeClinicalObject(stage2, { stripPointCodes: !showClinicalDetails })
    : null;

  const hasStage1 = Boolean(displayStage1 && displayStage1.formulation_4p);
  const hasStage2 = Boolean(displayStage2 && displayStage2.practitioner_cockpit && displayStage2.patient_treasure_map);

  const audit = displayStage2?.quality_audit || null;
  const meta = stage2?._meta || stage1?._meta || null;
  const sourceLabel =
    meta?.source === 'gemini_live'
      ? `Gemini Live (${meta.model || 'Flash'})`
      : meta?.source === 'grounded_fallback'
      ? 'Mesin Lokal Terkalibrasi'
      : null;

  const isContraindicated =
    displayStage1?.safety_verdict === 'KONTRAINDIKASI_RUJUK' ||
    Boolean(displayStage2?.practitioner_cockpit?.stabilization_grounding_only);

  const waText = displayStage2?.patient_treasure_map?.wa_summary_text || '';
  const cleanWaDigits = (patientWa || '').replace(/\D/g, '');
  const waUrl = cleanWaDigits
    ? `https://wa.me/${cleanWaDigits}?text=${encodeURIComponent(waText)}`
    : '#';
  const printPatientUrl =
    patientId && encounterId
      ? `/admin/clinic/hipnoterapi/patients/${encodeURIComponent(patientId)}/print?encounterId=${encodeURIComponent(encounterId)}&mode=patient`
      : null;
  const printPractitionerScriptUrl =
    patientId && encounterId
      ? `/admin/clinic/hipnoterapi/patients/${encodeURIComponent(patientId)}/print?encounterId=${encodeURIComponent(encounterId)}&mode=practitioner_script`
      : null;

  const handleCopyWa = () => {
    if (!waText) return;
    navigator.clipboard.writeText(waText);
    setCopiedWa(true);
    setTimeout(() => setCopiedWa(false), 2000);
  };

  if (!hasStage1 && !hasStage2 && runningStage === 0 && !errorState) {
    return (
      <div className="rounded-2xl border border-dashed border-indigo-300 bg-indigo-50/40 p-6 text-center space-y-3">
        <div className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-700 text-white shadow-xs">
          <Brain className="h-5 w-5 text-amber-300" />
        </div>
        <div className="space-y-1">
          <h3 className="text-sm font-extrabold text-indigo-950">
            Staged AI Pipeline Hipnoterapi Klinis CHt (2 Tahap)
          </h3>
          <p className="text-xs text-indigo-800 max-w-lg mx-auto">
            Tahap 1 menyusun Formulasi Kasus 4P, kaitan Somatik-Emosi, & kalibrasi VAKOG. Tahap 2
            menghasilkan Skrip Penuh CHt 6-Segmen Siap Baca + Peta Harta Karun 21 Hari.
          </p>
        </div>
        {!isLocked && (
          <button
            type="button"
            onClick={onRunFullPipeline}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-700 px-5 py-2.5 text-xs font-extrabold text-white shadow-xs hover:bg-indigo-800 transition"
          >
            <Sparkles className="h-4 w-4 text-amber-300" />
            <span>Susun Formulasi 4P & Skrip CHt Sekarang</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-indigo-200 bg-white shadow-xs overflow-hidden">
      {/* Header & Quality Badge */}
      <div className="border-b border-indigo-100 bg-indigo-50/70 px-5 py-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-700 text-white shadow-xs">
              <Brain className="h-4 w-4 text-amber-300" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-extrabold text-indigo-950">
                  Hasil Staged AI — Klinik Hipnoterapi Klinis (CHt)
                </h3>
                {audit && (
                  <span className="rounded-full bg-indigo-700 px-2.5 py-0.5 text-[10px] font-extrabold text-white">
                    Skor Personalisasi {audit.score_0_to_100}/100
                  </span>
                )}
                {sourceLabel && (
                  <span className="rounded-full border border-indigo-200 bg-white px-2.5 py-0.5 text-[10px] font-bold text-indigo-900">
                    Sumber: {sourceLabel}
                  </span>
                )}
              </div>
              {audit && audit.anchors_matched.length > 0 && (
                <p className="text-[10px] text-indigo-800 mt-0.5">
                  Jangkar personalisasi terverifikasi: {audit.anchors_matched.join(' • ')}
                </p>
              )}
            </div>
          </div>

          {runningStage === 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {hasStage2 && printPatientUrl && (
                <a
                  href={printPatientUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-xl bg-indigo-800 px-3 py-1.5 text-[11px] font-extrabold text-white shadow-2xs hover:bg-indigo-900 transition"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Cetak / Simpan PDF Peta Pasien (A4)</span>
                </a>
              )}
              {!isLocked && hasStage1 && (
                <button
                  type="button"
                  onClick={onRegenerateStage2}
                  className="inline-flex items-center gap-1 rounded-xl border border-indigo-300 bg-white px-3 py-1.5 text-[11px] font-extrabold text-indigo-900 hover:bg-indigo-50 transition"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Regenerasi Tahap 2</span>
                </button>
              )}
              {!isLocked && (
                <button
                  type="button"
                  onClick={onRunFullPipeline}
                  className="inline-flex items-center gap-1 rounded-xl bg-indigo-700 px-3 py-1.5 text-[11px] font-extrabold text-white hover:bg-indigo-800 transition"
                >
                  <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                  <span>Susun Ulang Penuh</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Real-Time 2-Stage Progress Bar */}
        {runningStage > 0 && (
          <div className="rounded-xl border border-indigo-300 bg-white p-3.5 flex items-center gap-3 text-xs text-indigo-950">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-700 shrink-0" />
            <div className="space-y-0.5">
              <div className="font-extrabold">
                {runningStage === 1
                  ? 'Tahap 1/2: Menyusun Formulasi Kasus 4P & Kalibrasi VAKOG...'
                  : 'Tahap 2/2: Menulis Skrip Sesi CHt Penuh Siap Baca & Peta 21 Hari...'}
              </div>
              <p className="text-[11px] text-indigo-700">
                {runningStage === 1
                  ? 'Menganalisa pemicu, lingkaran pengulang, sinyal somatik, dan keamanan CHt.'
                  : 'Tahap 1 selesai — Formulasi 4P sudah tampil di bawah sambil Skrip Penuh CHt dirangkai.'}
              </p>
            </div>
          </div>
        )}

        {/* Inline Error with Stage-Specific Retry */}
        {errorState && (
          <div className="rounded-xl border border-red-300 bg-red-50 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-red-900">
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
              <span>
                <strong>Gagal di Tahap {errorState.stage}:</strong> {errorState.message}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onRetryFailedStage(errorState.stage)}
              className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-red-700 shrink-0"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Coba Lagi Tahap {errorState.stage}</span>
            </button>
          </div>
        )}

        {/* 3 Clear Sub-Tabs */}
        <div className="flex flex-wrap gap-1.5 pt-1">
          {(
            [
              { key: 'SCRIPT', label: '1. Formulasi 4P & Skrip CHt', icon: BookOpen },
              { key: 'TREASURE_MAP', label: '2. Peta Harta Karun (21 Hari)', icon: Map },
              { key: 'WA', label: '3. Ringkasan WA Klien', icon: MessageSquare },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setSubTab(tab.key)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition ${
                  active
                    ? 'bg-indigo-700 text-white shadow-2xs'
                    : 'bg-white text-indigo-950 border border-indigo-200 hover:bg-indigo-100/60'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Body */}
      <div className="p-5 space-y-5">
        {/* TAB 1: FORMULASI 4P & FULL CHT READING SCRIPT */}
        {subTab === 'SCRIPT' && (
          <div className="space-y-5">
            {hasStage1 && displayStage1 && (
              <>
                {/* Safety Verdict Banner */}
                <div
                  className={`rounded-xl border-2 p-4 flex items-start gap-3 text-xs ${
                    isContraindicated
                      ? 'border-red-500 bg-red-50 text-red-950'
                      : displayStage1.safety_verdict === 'HATI_HATI_STABILISASI'
                      ? 'border-amber-400 bg-amber-50 text-amber-950'
                      : 'border-indigo-300 bg-indigo-50 text-indigo-950'
                  }`}
                >
                  {isContraindicated ? (
                    <ShieldAlert className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
                  ) : (
                    <ShieldCheck className="h-5 w-5 text-indigo-700 shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-1">
                    <div className="font-black">
                      Status Kesiapan Sesi:{' '}
                      {isContraindicated
                        ? 'TUNDA SESI RELAKSASI DALAM — TENANGKAN SECARA SADAR SAJA'
                        : displayStage1.safety_verdict === 'HATI_HATI_STABILISASI'
                        ? 'PERLU PENENANGAN LEMBUT'
                        : 'AMAN DILANJUTKAN'}
                    </div>
                    <p className="leading-relaxed">{displayStage1.session_1_breakthrough_focus}</p>
                    <p className="text-[11px] opacity-85">
                      <strong>Gaya Komunikasi Klien:</strong> {displayStage1.vakog_calibration}
                    </p>
                  </div>
                </div>

                {displayStage1.delta_progress_analysis && (
                  <div className="rounded-xl border border-violet-200 bg-violet-50/70 p-3.5 text-xs text-violet-950">
                    <div className="font-extrabold mb-1">Perbandingan Progres Ketenangan Antar Sesi</div>
                    <p className="leading-relaxed">{displayStage1.delta_progress_analysis}</p>
                  </div>
                )}

                {/* Plain-Language First 4P Formulation Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-xl border border-indigo-100 bg-indigo-50/30 p-3.5">
                    <div className="text-[10px] font-black uppercase text-indigo-700">
                      1. Akar Kerentanan (Latar Belakang)
                    </div>
                    <p className="mt-1 text-gray-800 leading-relaxed">
                      {displayStage1.formulation_4p.predisposing}
                    </p>
                  </div>
                  <div className="rounded-xl border border-indigo-100 bg-indigo-50/30 p-3.5">
                    <div className="text-[10px] font-black uppercase text-indigo-700">
                      2. Pemicu Awal Masalah
                    </div>
                    <p className="mt-1 text-gray-800 leading-relaxed">
                      {displayStage1.formulation_4p.precipitating}
                    </p>
                  </div>
                  <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3.5">
                    <div className="text-[10px] font-black uppercase text-amber-800">
                      3. Kenapa Terus Berulang (Lingkaran Kebiasaan)
                    </div>
                    <p className="mt-1 text-gray-800 leading-relaxed">
                      {displayStage1.formulation_4p.perpetuating_loop}
                    </p>
                  </div>
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5">
                    <div className="text-[10px] font-black uppercase text-emerald-800">
                      4. Modal Kekuatan Klien
                    </div>
                    <p className="mt-1 text-gray-800 leading-relaxed">
                      {displayStage1.formulation_4p.protective_assets}
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-3.5 text-xs space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-extrabold text-indigo-950">
                      Sudut Pandang Penenang Untuk Klien
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowClinicalDetails((prev) => !prev)}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700 hover:underline"
                    >
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform ${
                          showClinicalDetails ? 'rotate-180' : ''
                        }`}
                      />
                      <span>
                        {showClinicalDetails ? 'Sembunyikan Detail Klinis' : 'Lihat Detail Klinis & Reaksi Tubuh'}
                      </span>
                    </button>
                  </div>
                  <p className="text-indigo-900 font-semibold italic">
                    &ldquo;{displayStage1.reframing_angle}&rdquo;
                  </p>
                  {showClinicalDetails && (
                    <div className="pt-2 border-t border-gray-200 text-[11px] text-gray-700 space-y-1">
                      <div className="font-bold text-gray-900">Kaitan Sinyal Tubuh ↔ Emosi:</div>
                      <p>{displayStage1.somatic_emotion_link}</p>
                    </div>
                  )}
                </div>
              </>
            )}

            {/* Stage 2: Pre-Talk Reframing + Full CHt Reading Script OR Hard Safety Stabilization */}
            {hasStage2 && displayStage2 && (
              <>
                <div className="rounded-xl border border-indigo-200 bg-white p-4 space-y-2 text-xs">
                  <div className="font-extrabold text-indigo-950">
                    Kalimat Pembuka Untuk Menenangkan Klien
                  </div>
                  <ul className="list-disc pl-4 space-y-1 text-gray-700">
                    {displayStage2.practitioner_cockpit.pretalk_reframing_points.map((pt, i) => (
                      <li key={i}>{pt}</li>
                    ))}
                  </ul>
                </div>

                {displayStage2.practitioner_cockpit.stabilization_grounding_only ||
                !displayStage2.practitioner_cockpit.full_cht_script ? (
                  /* HARD SAFETY BRAKE VIEW: Grounding Only, ZERO Induction/Regression */
                  <div className="rounded-2xl border-2 border-red-500 bg-red-50 p-5 space-y-3 text-xs text-red-950">
                    <div className="flex items-center gap-2 font-black text-sm text-red-800">
                      <ShieldAlert className="h-5 w-5 text-red-600" />
                      <span>
                        REM KEAMANAN — Mode Penenangan Sadar & Rujukan (Tanpa Panduan Tidur/Trance)
                      </span>
                    </div>
                    <p className="font-semibold">
                      {displayStage2.practitioner_cockpit.stabilization_grounding_only?.safety_notice}
                    </p>
                    <ol className="list-decimal pl-5 space-y-1.5 text-red-900">
                      {(
                        displayStage2.practitioner_cockpit.stabilization_grounding_only
                          ?.conscious_grounding_steps || []
                      ).map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </ol>
                    <div className="rounded-xl bg-white border border-red-200 p-3 text-red-900">
                      <strong>Arahan Rujukan:</strong>{' '}
                      {displayStage2.practitioner_cockpit.stabilization_grounding_only?.referral_guidance}
                    </div>
                  </div>
                ) : (
                  /* COMFORTABLE FULL CHT READING MODE */
                  <div className="rounded-2xl border-2 border-indigo-200 bg-indigo-50/25 overflow-hidden">
                    <div className="border-b border-indigo-200 bg-indigo-100/70 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-black text-indigo-950">
                          Mode Baca Skrip Penuh CHt (6 Segmen Siap Baca di Kursi Terapi)
                        </div>
                        <div className="text-[11px] text-indigo-800">
                          Penanda jeda & intonasi disorot warna kuning lembut agar mudah dipandu.
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {printPractitionerScriptUrl && (
                          <a
                            href={printPractitionerScriptUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-xl border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-extrabold text-red-900 hover:bg-red-100 transition"
                            title="Cetak skrip sesi khusus pegangan praktisi (jangan diberikan ke pasien)"
                          >
                            <Printer className="h-3.5 w-3.5 text-red-700" />
                            <span>Cetak Skrip Sesi (Internal)</span>
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => setLargeFont((v) => !v)}
                          className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-extrabold transition ${
                            largeFont
                              ? 'border-indigo-700 bg-indigo-700 text-white'
                              : 'border-indigo-300 bg-white text-indigo-900 hover:bg-indigo-50'
                          }`}
                        >
                          <Type className="h-3.5 w-3.5" />
                          <span>{largeFont ? 'Huruf Besar Aktif (A+)' : 'Perbesar Huruf (A+)'}</span>
                        </button>
                      </div>
                    </div>

                    {/* Quick Jump Pills across 6 segments */}
                    <div className="flex flex-wrap gap-1.5 px-4 py-2.5 bg-white border-b border-indigo-100">
                      {SCRIPT_SEGMENTS.map((seg) => (
                        <a
                          key={seg.key}
                          href={`#cht-seg-${seg.key}`}
                          className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-2.5 py-1 text-[11px] font-bold text-indigo-900 hover:bg-indigo-100 transition"
                        >
                          {seg.shortLabel}
                        </a>
                      ))}
                    </div>

                    {/* 6 Script Segments */}
                    <div className="p-4 sm:p-5 space-y-4">
                      {SCRIPT_SEGMENTS.map((seg) => {
                        const content =
                          displayStage2.practitioner_cockpit.full_cht_script?.[seg.key] || '';
                        return (
                          <section
                            key={seg.key}
                            id={`cht-seg-${seg.key}`}
                            className="rounded-xl border border-indigo-200 bg-white p-4 sm:p-5 space-y-2 shadow-2xs scroll-mt-24"
                          >
                            <div className="text-xs font-black uppercase tracking-wide text-indigo-700">
                              {seg.title}
                            </div>
                            <p
                              className={`text-gray-800 whitespace-pre-line font-serif ${
                                largeFont
                                  ? 'text-lg leading-loose'
                                  : 'text-base leading-relaxed'
                              }`}
                            >
                              {renderScriptWithCueHighlights(content)}
                            </p>
                          </section>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Post-Session SUDS Guide */}
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 text-xs text-indigo-950">
                  <strong>Panduan Cek Skala Ketegangan Setelah Sesi:</strong>{' '}
                  {displayStage2.practitioner_cockpit.post_session_suds_guide}
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 2: PETA HARTA KARUN PASIEN (21 HARI) */}
        {subTab === 'TREASURE_MAP' && (
          <div className="space-y-5">
            {!hasStage2 || !displayStage2 ? (
              <div className="py-8 text-center text-xs text-gray-400">
                Peta Harta Karun 21 Hari akan tampil setelah Tahap 2 selesai disusun.
              </div>
            ) : (
              <>
                {printPatientUrl && (
                  <div className="flex justify-end">
                    <a
                      href={printPatientUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-700 px-4 py-2 text-xs font-extrabold text-white shadow-xs hover:bg-indigo-800 transition"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      <span>Cetak / Simpan PDF Peta Pasien (A4)</span>
                    </a>
                  </div>
                )}
                <div className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-5 space-y-2 text-xs">
                  <div className="font-black text-indigo-950 text-sm">
                    Surat Cermin Bebas Menyalahkan Diri — Ahmad Jawahir Zain, CHt
                  </div>
                  <p className="text-gray-800 leading-relaxed whitespace-pre-line">
                    {displayStage2.patient_treasure_map.aha_mirror_letter}
                  </p>
                </div>

                {/* 3 Pos Pemulihan 21 Hari */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {displayStage2.patient_treasure_map.recovery_phases_21_days.map((pos, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-indigo-200 bg-white p-4 space-y-2 text-xs shadow-2xs"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-black text-indigo-950">{pos.phase_label}</span>
                        <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-900">
                          {pos.days_range}
                        </span>
                      </div>
                      <p className="text-gray-800 font-semibold">{pos.objective}</p>
                      <p className="text-[11px] text-gray-600 leading-relaxed">
                        <strong>Perubahan Batin:</strong> {pos.expected_inner_shift}
                      </p>
                      <div className="rounded-lg bg-indigo-50 px-2.5 py-1.5 text-[11px] text-indigo-900">
                        <strong>Pos Cek:</strong> {pos.milestone_check}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Self-Hypnosis 5 Min + Affirmation Card */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-violet-200 bg-violet-50/40 p-4 space-y-2 text-xs">
                    <div className="font-extrabold text-violet-950">
                      Panduan Relaksasi Mandiri 5 Menit Sebelum Tidur (Jangkar & Ruang Aman)
                    </div>
                    <p className="text-gray-800 leading-relaxed whitespace-pre-line">
                      {displayStage2.patient_treasure_map.self_hypnosis_5_min_guide}
                    </p>
                  </div>

                  <div className="rounded-xl border border-indigo-200 bg-white p-4 space-y-2 text-xs">
                    <div className="flex items-center gap-1.5 font-extrabold text-indigo-950">
                      <Heart className="h-4 w-4 text-rose-500" />
                      <span>Kartu Penguatan Personal Klien</span>
                    </div>
                    <div className="space-y-2">
                      {displayStage2.patient_treasure_map.personal_affirmation_card.map((aff, i) => (
                        <div
                          key={i}
                          className="rounded-lg bg-indigo-50/70 border border-indigo-100 px-3 py-2 font-serif italic text-indigo-950"
                        >
                          &ldquo;{aff}&rdquo;
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Protokol Darurat 90 Detik */}
                <div className="rounded-xl border-2 border-violet-300 bg-violet-50/50 p-4 space-y-2.5 text-xs">
                  <div className="flex items-center gap-1.5 font-black text-violet-950">
                    <Zap className="h-4 w-4 text-violet-700" />
                    <span>Protokol Darurat 90 Detik (Saat Cemas / Overthinking Mendadak)</span>
                  </div>
                  <ol className="list-decimal pl-5 space-y-1.5 text-gray-800">
                    {displayStage2.patient_treasure_map.emergency_90_sec_protocol.map((step, i) => (
                      <li key={i} className="leading-relaxed">
                        {step}
                      </li>
                    ))}
                  </ol>
                </div>

                {/* Kompas Darurat */}
                <div className="space-y-2">
                  <h4 className="text-xs font-extrabold text-gray-800 flex items-center gap-1.5">
                    <Compass className="h-4 w-4 text-indigo-600" />
                    <span>Kompas Darurat (Jika Terjadi X → Lakukan Y)</span>
                  </h4>
                  <div className="overflow-x-auto rounded-xl border border-gray-200">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-gray-50 text-[11px] font-bold text-gray-500">
                        <tr>
                          <th className="py-2.5 px-3">Jika Terjadi</th>
                          <th className="py-2.5 px-3">Lakukan Ini</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {displayStage2.patient_treasure_map.emergency_compass.map((item, i) => (
                          <tr key={i}>
                            <td className="py-2.5 px-3 font-bold text-gray-800 w-2/5">
                              {item.trigger_if}
                            </td>
                            <td className="py-2.5 px-3 text-gray-700">{item.action_do}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 3: RINGKASAN WA KLIEN */}
        {subTab === 'WA' && (
          <div className="space-y-4">
            {!waText ? (
              <div className="py-8 text-center text-xs text-gray-400">
                Ringkasan WhatsApp siap kirim akan tampil setelah Tahap 2 selesai disusun.
              </div>
            ) : (
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-indigo-950">
                    Pratinjau Pesan WA Klien (Bebas Tautan https:// — Aman Fonnte Free)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyWa}
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-xs font-bold text-indigo-900 hover:bg-indigo-50"
                    >
                      {copiedWa ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                          <span>Tersalin!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>Salin Teks WA</span>
                        </>
                      )}
                    </button>

                    {cleanWaDigits && (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"
                      >
                        <span>Buka WhatsApp Klien</span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                </div>
                <pre className="whitespace-pre-wrap font-sans text-xs text-gray-800 leading-relaxed rounded-lg bg-white border border-indigo-100 p-3.5">
                  {waText}
                </pre>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
