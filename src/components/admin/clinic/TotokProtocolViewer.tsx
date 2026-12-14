'use client';

import { useState } from 'react';
import {
  Sparkles,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ArrowDown,
  Clock,
  CheckCircle2,
  Map,
  MessageSquare,
  Copy,
  Check,
  ExternalLink,
  Loader2,
  AlertTriangle,
  Stethoscope,
  Leaf,
  Utensils,
  Compass,
  Printer,
  ChevronDown,
} from 'lucide-react';
import type { TotokStage1Output, TotokStage2Output } from '@/lib/ai/v3/staged-engine';
import type { QualityAuditReport } from '@/lib/ai/v3/quality-critic';
import { humanizeClinicalObject } from '@/lib/ai/v3/plain-language';
import BodyPointMapSvg from '@/components/admin/clinic/BodyPointMapSvg';

export interface StoredMeta {
  source?: 'gemini_live' | 'grounded_fallback';
  model?: string;
  elapsed_ms?: number;
  generated_at?: string;
}

interface TotokProtocolViewerProps {
  stage1: (TotokStage1Output & { _meta?: StoredMeta }) | null;
  stage2: (TotokStage2Output & { quality_audit?: QualityAuditReport | null; _meta?: StoredMeta }) | null;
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

export default function TotokProtocolViewer({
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
}: TotokProtocolViewerProps) {
  const [subTab, setSubTab] = useState<'COCKPIT' | 'TREASURE_MAP' | 'WA'>('COCKPIT');
  const [copiedWa, setCopiedWa] = useState(false);
  const [showClinicalDetails, setShowClinicalDetails] = useState(false);

  // Automatically convert any older saved encounter records into plain Indonesian on display
  const rawTimelinePoints = (stage2?.practitioner_cockpit?.execution_timeline_0_60_min || []).flatMap(
    (p) => p.points_who_travell || []
  );
  const displayStage1 = stage1
    ? humanizeClinicalObject(stage1, { stripPointCodes: !showClinicalDetails })
    : null;
  const displayStage2 = stage2
    ? humanizeClinicalObject(stage2, { stripPointCodes: !showClinicalDetails })
    : null;

  const hasStage1 = Boolean(displayStage1 && displayStage1.primary_hypothesis);
  const hasStage2 = Boolean(displayStage2 && displayStage2.practitioner_cockpit && displayStage2.patient_treasure_map);

  const audit = displayStage2?.quality_audit || null;
  const meta = stage2?._meta || stage1?._meta || null;
  const sourceLabel =
    meta?.source === 'gemini_live'
      ? `Gemini Live (${meta.model || 'Flash'})`
      : meta?.source === 'grounded_fallback'
      ? 'Mesin Lokal Terkalibrasi'
      : null;

  const isRedFlag = displayStage1?.safety_verdict === 'RUJUK_MEDIS';
  const verdictLabelId =
    displayStage1?.safety_verdict === 'RUJUK_MEDIS'
      ? 'TUNDA TERAPI FISIK & RUJUK KE RS / PUSKESMAS'
      : displayStage1?.safety_verdict === 'HATI_HATI'
      ? 'PERLU HATI-HATI (TEKANAN RINGAN)'
      : 'AMAN DIKERJAKAN';
  const allTimelinePoints = rawTimelinePoints;
  const waText = displayStage2?.patient_treasure_map?.wa_summary_text || '';
  const cleanWaDigits = (patientWa || '').replace(/\D/g, '');
  const waUrl = cleanWaDigits
    ? `https://wa.me/${cleanWaDigits}?text=${encodeURIComponent(waText)}`
    : '#';
  const printPatientUrl =
    patientId && encounterId
      ? `/admin/clinic/totok_saraf/patients/${encodeURIComponent(patientId)}/print?encounterId=${encodeURIComponent(encounterId)}&mode=patient`
      : null;

  const handleCopyWa = () => {
    if (!waText) return;
    navigator.clipboard.writeText(waText);
    setCopiedWa(true);
    setTimeout(() => setCopiedWa(false), 2000);
  };

  if (!hasStage1 && !hasStage2 && runningStage === 0 && !errorState) {
    return (
      <div className="rounded-2xl border border-dashed border-emerald-300 bg-emerald-50/40 p-6 text-center space-y-3">
        <div className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-700 text-white shadow-xs">
          <Sparkles className="h-5 w-5 text-amber-300" />
        </div>
        <div className="space-y-1">
          <h3 className="text-sm font-extrabold text-emerald-950">
            Staged AI Pipeline Totok Saraf (2 Tahap)
          </h3>
          <p className="text-xs text-emerald-800 max-w-lg mx-auto">
            Tahap 1 menganalisa rantai kausal biomekanika & matriks keamanan obat. Tahap 2 menyusun
            Kokpit Praktisi menit 0–60, Tes Pembuktian menit ke-55, dan Peta Harta Karun 21 Hari.
          </p>
        </div>
        {!isLocked && (
          <button
            type="button"
            onClick={onRunFullPipeline}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-5 py-2.5 text-xs font-extrabold text-white shadow-xs hover:bg-emerald-800 transition"
          >
            <Sparkles className="h-4 w-4 text-amber-300" />
            <span>Jalankan Analisa AI 2-Tahap Sekarang</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-emerald-200 bg-white shadow-xs overflow-hidden">
      {/* Header & Quality Badge */}
      <div className="border-b border-emerald-100 bg-emerald-50/70 px-5 py-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white shadow-xs">
              <Sparkles className="h-4 w-4 text-amber-300" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-extrabold text-emerald-950">
                  Hasil Staged AI — Klinik Totok Saraf & Metabolik
                </h3>
                {audit && (
                  <span className="rounded-full bg-emerald-700 px-2.5 py-0.5 text-[10px] font-extrabold text-white">
                    Skor Personalisasi {audit.score_0_to_100}/100
                  </span>
                )}
                {sourceLabel && (
                  <span className="rounded-full border border-emerald-200 bg-white px-2.5 py-0.5 text-[10px] font-bold text-emerald-900">
                    Sumber: {sourceLabel}
                  </span>
                )}
              </div>
              {audit && audit.anchors_matched.length > 0 && (
                <p className="text-[10px] text-emerald-800 mt-0.5">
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
                  className="inline-flex items-center gap-1 rounded-xl bg-emerald-800 px-3 py-1.5 text-[11px] font-extrabold text-white shadow-2xs hover:bg-emerald-900 transition"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Cetak / Simpan PDF Peta Pasien (A4)</span>
                </a>
              )}
              {!isLocked && hasStage1 && (
                <button
                  type="button"
                  onClick={onRegenerateStage2}
                  className="inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-white px-3 py-1.5 text-[11px] font-extrabold text-emerald-900 hover:bg-emerald-50 transition"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Regenerasi Tahap 2</span>
                </button>
              )}
              {!isLocked && (
                <button
                  type="button"
                  onClick={onRunFullPipeline}
                  className="inline-flex items-center gap-1 rounded-xl bg-emerald-700 px-3 py-1.5 text-[11px] font-extrabold text-white hover:bg-emerald-800 transition"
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
          <div className="rounded-xl border border-emerald-300 bg-white p-3.5 flex items-center gap-3 text-xs text-emerald-950">
            <Loader2 className="h-4 w-4 animate-spin text-emerald-700 shrink-0" />
            <div className="space-y-0.5">
              <div className="font-extrabold">
                {runningStage === 1
                  ? 'Tahap 1/2: Penalaran Kausal & Audit Keamanan Obat...'
                  : 'Tahap 2/2: Menyusun Kokpit Praktisi & Peta Harta Karun 21 Hari...'}
              </div>
              <p className="text-[11px] text-emerald-700">
                {runningStage === 1
                  ? 'Memetakan hipotesis primer-sekunder, rantai sebab-akibat, dan batas tekanan aman.'
                  : 'Tahap 1 selesai — ringkasan hipotesis & peta kausal sudah tampil di bawah sambil Tahap 2 berjalan.'}
              </p>
            </div>
          </div>
        )}

        {/* Inline Error with Stage-Specific Retry (zero window.alert) */}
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
              { key: 'COCKPIT', label: '1. Kokpit Praktisi', icon: Stethoscope },
              { key: 'TREASURE_MAP', label: '2. Peta Harta Karun (21 Hari)', icon: Map },
              { key: 'WA', label: '3. Ringkasan WA Pasien', icon: MessageSquare },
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
                    ? 'bg-emerald-700 text-white shadow-2xs'
                    : 'bg-white text-emerald-900 border border-emerald-200 hover:bg-emerald-100/60'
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
        {/* TAB 1: KOKPIT PRAKTISI (2-LAYER PLAIN-LANGUAGE FIRST) */}
        {subTab === 'COCKPIT' && (
          <div className="space-y-5">
            {hasStage1 && displayStage1 && (
              <>
                {/* Layer 1: Safety Verdict Banner in Plain Indonesian */}
                <div
                  className={`rounded-xl border-2 p-4 flex items-start gap-3 text-xs ${
                    isRedFlag
                      ? 'border-red-500 bg-red-50 text-red-950'
                      : displayStage1.safety_verdict === 'HATI_HATI'
                      ? 'border-amber-400 bg-amber-50 text-amber-950'
                      : 'border-emerald-300 bg-emerald-50 text-emerald-950'
                  }`}
                >
                  {isRedFlag ? (
                    <ShieldAlert className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
                  ) : (
                    <ShieldCheck className="h-5 w-5 text-emerald-700 shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 font-black">
                      <span>Status Sesi: {verdictLabelId}</span>
                      <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-bold border border-current/20">
                        {displayStage1.complexity_tier === 'KRONIS_KOMPLEKS'
                          ? 'Keluhan Menahun / Butuh Bertahap'
                          : 'Keluhan Ringan–Sedang'}
                      </span>
                    </div>
                    <p className="leading-relaxed">{displayStage1.intervention_strategy}</p>
                  </div>
                </div>

                {/* Delta Progress Analysis (Visit >= 2) */}
                {displayStage1.delta_progress_analysis && (
                  <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3.5 text-xs text-teal-950">
                    <div className="font-extrabold mb-1">Perbandingan Kemajuan Dari Sesi Lalu</div>
                    <p className="leading-relaxed">{displayStage1.delta_progress_analysis}</p>
                  </div>
                )}

                {/* Layer 1 Summary: Apa Masalah Utamanya + Alur Sebab Akibat */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-gray-200 bg-gray-50/60 p-4 space-y-2.5 text-xs">
                    <div className="font-extrabold text-emerald-950">
                      Ringkasan Mudah: Akar Masalah Utama
                    </div>
                    <div className="rounded-lg bg-white border border-emerald-100 p-3">
                      <p className="text-gray-800 leading-relaxed">
                        {displayStage1.primary_hypothesis}
                      </p>
                    </div>

                    {/* Layer 2 Accordion Toggle for Technical/Clinical Terms */}
                    <button
                      type="button"
                      onClick={() => setShowClinicalDetails((prev) => !prev)}
                      className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-800 hover:underline pt-1"
                    >
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform ${
                          showClinicalDetails ? 'rotate-180' : ''
                        }`}
                      />
                      <span>
                        {showClinicalDetails
                          ? 'Sembunyikan Kode Titik & Detail Teknis'
                          : 'Lihat Kode Titik (WHO) & Faktor Penyerta'}
                      </span>
                    </button>

                    {showClinicalDetails && (
                      <div className="rounded-lg bg-white border border-gray-200 p-3 space-y-1.5 text-[11px] text-gray-700">
                        <div className="font-extrabold text-gray-900">Faktor Penyerta / Sekunder:</div>
                        <p className="leading-relaxed">{displayStage1.secondary_hypothesis}</p>
                        {audit && (
                          <p className="text-[10px] text-emerald-800 pt-1 border-t border-gray-100">
                            Audit Personalisasi AI: <strong>{audit.score_0_to_100}/100</strong> •{' '}
                            {audit.anchors_matched.join(', ') || '-'}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Causal Chain Arrows in Plain Language */}
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/30 p-4 space-y-2 text-xs">
                    <div className="font-extrabold text-emerald-950">
                      Alur Terjadinya Keluhan (Langkah demi Langkah)
                    </div>
                    <div className="space-y-1.5">
                      {displayStage1.causal_chain.map((link, idx) => (
                        <div key={idx} className="space-y-1">
                          <div className="flex items-start gap-2 rounded-lg bg-white border border-emerald-100 px-3 py-2">
                            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-[10px] font-black text-white">
                              {idx + 1}
                            </span>
                            <span className="text-gray-800 leading-snug">{link}</span>
                          </div>
                          {idx < displayStage1.causal_chain.length - 1 && (
                            <div className="flex justify-center">
                              <ArrowDown className="h-3.5 w-3.5 text-emerald-500" />
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Drug Safety Limits */}
                <div className="space-y-2">
                  <h4 className="text-xs font-extrabold text-gray-800">
                    Batas Aman Tekanan Tangan & Obat Rutin Pasien
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {displayStage1.drug_safety_matrix.map((row, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl border border-amber-200 bg-amber-50/40 p-3.5 text-xs space-y-1"
                      >
                        <div className="font-extrabold text-amber-950">{row.medication}</div>
                        <div className="text-[11px] font-bold text-emerald-900">
                          Batas Tekanan: {row.max_pressure}
                        </div>
                        <p className="text-[11px] text-gray-700">{row.clinical_precaution}</p>
                        <p className="text-[11px] text-amber-900 italic">{row.herbal_spacing}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}

            {/* Stage 2 Cockpit: Interactive Body Point Map + Timeline 0-60 min & Retest Min 55 */}
            {hasStage2 && displayStage2 && (
              <>
                <BodyPointMapSvg
                  activePointStrings={allTimelinePoints}
                  showCodes={showClinicalDetails}
                />

                <div className="space-y-2.5">
                  <h4 className="text-xs font-extrabold text-emerald-950 flex items-center gap-1.5">
                    <Clock className="h-4 w-4 text-emerald-700" />
                    <span>Langkah Praktis Terapi di Meja (Menit 0–60)</span>
                  </h4>
                  <div className="space-y-2.5">
                    {displayStage2.practitioner_cockpit.execution_timeline_0_60_min.map((phase, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl border border-emerald-200 bg-white p-4 space-y-2 text-xs shadow-2xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="rounded-lg bg-emerald-700 px-2.5 py-0.5 font-mono text-[11px] font-black text-white">
                              {phase.minute_range}
                            </span>
                            <span className="font-extrabold text-gray-900">
                              {phase.phase_title}
                            </span>
                          </div>
                          <span className="rounded-full bg-teal-50 border border-teal-200 px-2.5 py-0.5 text-[10px] font-bold text-teal-900">
                            Tekanan: {phase.safe_pressure_scale}
                          </span>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {phase.points_who_travell.map((pt, pIdx) => (
                            <span
                              key={pIdx}
                              className="rounded-md bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[10.5px] font-bold text-emerald-900"
                            >
                              {pt}
                            </span>
                          ))}
                        </div>

                        <p className="text-gray-700 leading-relaxed">{phase.technique}</p>

                        <div className="rounded-lg bg-red-50/70 border border-red-100 px-2.5 py-1.5 text-[11px] text-red-900">
                          <strong>Zona Terlarang:</strong> {phase.forbidden_zones}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Instant Proof Retest Min 55 */}
                <div className="rounded-xl border-2 border-emerald-500 bg-emerald-50 p-4 space-y-1.5 text-xs">
                  <div className="flex items-center gap-1.5 font-black text-emerald-950">
                    <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                    <span>Tes Pembuktian Instan — Menit ke-55</span>
                  </div>
                  <p className="text-emerald-900 leading-relaxed">
                    {displayStage2.practitioner_cockpit.instant_proof_retest_min_55}
                  </p>
                </div>

                {/* Clinical Red Lines */}
                <div className="rounded-xl border border-red-200 bg-red-50/50 p-4 space-y-1.5 text-xs">
                  <div className="font-extrabold text-red-900">Hal yang Dilarang Ditekan / Dilakukan</div>
                  <ul className="list-disc pl-4 space-y-1 text-red-900">
                    {displayStage2.practitioner_cockpit.clinical_red_lines.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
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
                {/* Surat Cermin Aha! Moment */}
                {printPatientUrl && (
                  <div className="flex justify-end">
                    <a
                      href={printPatientUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-extrabold text-white shadow-xs hover:bg-emerald-800 transition"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      <span>Cetak / Simpan PDF Peta Pasien (A4)</span>
                    </a>
                  </div>
                )}
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-5 space-y-2 text-xs">
                  <div className="font-black text-emerald-950 text-sm">
                    Surat Cermin Aha! Moment — Ahmad Jawahir Zain, CHt
                  </div>
                  <p className="text-gray-800 leading-relaxed whitespace-pre-line">
                    {displayStage2.patient_treasure_map.aha_mirror_letter}
                  </p>
                </div>

                {/* 3 Pos Pemulihan 21 Hari */}
                <div className="space-y-2.5">
                  <h4 className="text-xs font-extrabold text-gray-800">
                    Peta 3 Pos Pemulihan 21 Hari
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {displayStage2.patient_treasure_map.recovery_phases_21_days.map((pos, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl border border-emerald-200 bg-white p-4 space-y-2 text-xs shadow-2xs"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-black text-emerald-900">{pos.phase_label}</span>
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-900">
                            {pos.days_range}
                          </span>
                        </div>
                        <p className="text-gray-800 font-semibold">{pos.objective}</p>
                        <p className="text-[11px] text-gray-600 leading-relaxed">
                          <strong>Reaksi Wajar:</strong> {pos.expected_body_response}
                        </p>
                        <div className="rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[11px] text-emerald-900">
                          <strong>Pos Cek:</strong> {pos.milestone_check}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 3 Gerakan Korektif + Herbal Nusantara + Menu Makassar */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-gray-200 bg-white p-4 space-y-3 text-xs">
                    <div className="font-extrabold text-emerald-950">
                      3 Gerakan Korektif Presisi Harian
                    </div>
                    <div className="space-y-2">
                      {displayStage2.patient_treasure_map.daily_precision_rituals.corrective_movements.map(
                        (mv, i) => (
                          <div
                            key={i}
                            className="rounded-lg border border-emerald-100 bg-emerald-50/40 p-3 space-y-0.5"
                          >
                            <div className="font-extrabold text-emerald-950">
                              {i + 1}. {mv.name}
                            </div>
                            <div className="text-[11px] font-bold text-teal-800">{mv.dosage}</div>
                            <p className="text-[11px] text-gray-600">{mv.purpose}</p>
                          </div>
                        )
                      )}
                    </div>
                  </div>

                  <div className="space-y-4">
                    {/* Herbal Nusantara */}
                    <div className="rounded-xl border border-teal-200 bg-teal-50/40 p-4 space-y-1.5 text-xs">
                      <div className="flex items-center gap-1.5 font-extrabold text-teal-950">
                        <Leaf className="h-4 w-4 text-teal-700" />
                        <span>
                          Herbal Nusantara:{' '}
                          {displayStage2.patient_treasure_map.daily_precision_rituals.herbal_nusantara.name}
                        </span>
                      </div>
                      <p className="text-gray-800">
                        <strong>Takaran:</strong>{' '}
                        {displayStage2.patient_treasure_map.daily_precision_rituals.herbal_nusantara.exact_recipe}
                      </p>
                      <p className="text-[11px] text-teal-900">
                        <strong>Waktu & Jeda Obat:</strong>{' '}
                        {displayStage2.patient_treasure_map.daily_precision_rituals.herbal_nusantara.timing_and_drug_gap}
                      </p>
                      <p className="text-[11px] text-gray-600 italic">
                        {displayStage2.patient_treasure_map.daily_precision_rituals.herbal_nusantara.safety_note}
                      </p>
                    </div>

                    {/* Menu Makassar Realistis */}
                    <div className="rounded-xl border border-gray-200 bg-white p-4 space-y-1.5 text-xs">
                      <div className="flex items-center gap-1.5 font-extrabold text-gray-900">
                        <Utensils className="h-4 w-4 text-emerald-700" />
                        <span>Pola Makan Harian Realistis Makassar</span>
                      </div>
                      <p className="text-[11px] text-gray-700">
                        <strong>Pagi:</strong>{' '}
                        {displayStage2.patient_treasure_map.daily_precision_rituals.makassar_meal_plan.pagi}
                      </p>
                      <p className="text-[11px] text-gray-700">
                        <strong>Siang:</strong>{' '}
                        {displayStage2.patient_treasure_map.daily_precision_rituals.makassar_meal_plan.siang}
                      </p>
                      <p className="text-[11px] text-gray-700">
                        <strong>Malam:</strong>{' '}
                        {displayStage2.patient_treasure_map.daily_precision_rituals.makassar_meal_plan.malam}
                      </p>
                      <p className="text-[11px] text-teal-900">
                        <strong>Hidrasi:</strong>{' '}
                        {displayStage2.patient_treasure_map.daily_precision_rituals.makassar_meal_plan.hidrasi}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Kompas Darurat */}
                <div className="space-y-2">
                  <h4 className="text-xs font-extrabold text-gray-800 flex items-center gap-1.5">
                    <Compass className="h-4 w-4 text-amber-600" />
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

        {/* TAB 3: RINGKASAN WA PASIEN */}
        {subTab === 'WA' && (
          <div className="space-y-4">
            {!waText ? (
              <div className="py-8 text-center text-xs text-gray-400">
                Ringkasan WhatsApp siap kirim akan tampil setelah Tahap 2 selesai disusun.
              </div>
            ) : (
              <>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-emerald-950">
                      Pratinjau Pesan WA Pasien (Bebas Tautan https:// — Aman Fonnte Free)
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCopyWa}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-bold text-emerald-900 hover:bg-emerald-50"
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
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                        >
                          <span>Buka WhatsApp Pasien</span>
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                  </div>
                  <pre className="whitespace-pre-wrap font-sans text-xs text-gray-800 leading-relaxed rounded-lg bg-white border border-emerald-100 p-3.5">
                    {waText}
                  </pre>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
