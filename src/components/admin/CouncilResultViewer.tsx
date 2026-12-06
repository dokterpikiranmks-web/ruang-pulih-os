'use client';

import { useState, useEffect } from 'react';
import {
  Sparkles,
  ShieldAlert,
  ShieldCheck,
  AlertTriangle,
  AlertCircle,
  Stethoscope,
  FileText,
  Printer,
  Copy,
  Check,
  Send,
  MessageSquare,
  Clock,
  Pill,
  Heart,
  Brain,
  Activity,
  CheckCircle2,
  Loader2,
  Bot,
  Calendar,
  RefreshCw,
} from 'lucide-react';
import type { ClinicalConsensusOutput } from '@/lib/agents/types';
import { PRACTITIONER_OFFICIAL_IDENTITY, PRACTITIONER_SHORT_NAME } from '@/lib/ai/clinical-knowledge';
import { normalizeFonnteTarget } from '@/lib/wa/fonnte';

export interface CouncilResultViewerProps {
  patient: {
    id: string;
    full_name: string;
    age?: number | null;
    whatsapp?: string | null;
  };
  protocolOutput: ClinicalConsensusOutput;
  protocolStatus: string;
  editablePractitionerSummary: string;
  setEditablePractitionerSummary: (val: string) => void;
  editablePatientSummary: string;
  setEditablePatientSummary: (val: string) => void;
  isSynthesizing: boolean;
  isPublishing: boolean;
  publishSuccessNotice: string | null;
  onRegenerate: () => void;
  onPublish: () => void;
}

export default function CouncilResultViewer({
  patient,
  protocolOutput,
  protocolStatus,
  editablePractitionerSummary,
  setEditablePractitionerSummary,
  editablePatientSummary,
  setEditablePatientSummary,
  isSynthesizing,
  isPublishing,
  publishSuccessNotice,
  onRegenerate,
  onPublish,
}: CouncilResultViewerProps) {
  const [activeTab, setActiveTab] = useState<'PRACTITIONER' | 'PATIENT_GUIDE'>('PRACTITIONER');
  const [copiedGuide, setCopiedGuide] = useState(false);
  const [copiedWa, setCopiedWa] = useState(false);
  const [waDraft, setWaDraft] = useState('');
  const [isSendingBotWa, setIsSendingBotWa] = useState(false);
  const [botWaNotice, setBotWaNotice] = useState<{ ok: boolean; msg: string } | null>(null);

  const v2 = protocolOutput.council_v2;
  const pp = v2?.practitioner_protocol;
  const pg = v2?.patient_recovery_guide;

  useEffect(() => {
    if (pg?.wa_summary_text) {
      setWaDraft(pg.wa_summary_text);
    } else if (protocolOutput.patient_friendly_summary) {
      setWaDraft(
        `Halo Bapak/Ibu ${patient.full_name}, berikut ringkasan pendampingan dari ${PRACTITIONER_OFFICIAL_IDENTITY}:\n\n${protocolOutput.patient_friendly_summary}`.replace(
          /https?:\/\/\S+/gi,
          ''
        )
      );
    }
  }, [pg?.wa_summary_text, protocolOutput.patient_friendly_summary, patient.full_name]);

  // Determine Red Flag banner state (works for both V2 and legacy records)
  const urgencyLevel =
    pp?.red_flag_alert?.urgency_level ||
    (protocolOutput.red_flag_detected ? 'RUJUK_MEDIS' : 'AMAN');
  const redFlagFindings =
    pp?.red_flag_alert?.findings && pp.red_flag_alert.findings.length > 0
      ? pp.red_flag_alert.findings
      : protocolOutput.red_flag_action
      ? [protocolOutput.red_flag_action]
      : ['Tidak ditemukan tanda bahaya (red flags) medis akut.'];
  const redFlagAction =
    pp?.red_flag_alert?.action ||
    protocolOutput.red_flag_action ||
    'Aman melanjutkan protokol terapi terukur Ruang Pulih Makassar.';

  // Build plain-text version of full Patient Recovery Guide for 1-click Copy
  const buildFullPatientGuideText = (): string => {
    if (!pg) return editablePatientSummary || '';
    return [
      `PETA PEMULIHAN PERSONAL — RUANG PULIH MAKASSAR`,
      `Praktisi: ${PRACTITIONER_OFFICIAL_IDENTITY}`,
      `Pasien: ${patient.full_name}${patient.age ? ` (${patient.age} Tahun)` : ''}`,
      `Tanggal: ${new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}`,
      `==================================================`,
      ``,
      `SURAT PENDAMPINGAN`,
      pg.personal_opening_letter,
      ``,
      `MENGAPA TUBUH ANDA MERASAKAN KELUHAN INI`,
      pg.why_your_body_feels_this_way,
      ``,
      `JADWAL 7 HARI DI RUMAH`,
      `• Pagi:\n  - ${pg.seven_day_home_protocol.pagi.join('\n  - ')}`,
      `• Siang:\n  - ${pg.seven_day_home_protocol.siang.join('\n  - ')}`,
      `• Sore & Malam:\n  - ${pg.seven_day_home_protocol.sore_malam.join('\n  - ')}`,
      ``,
      `RESEP HERBAL & NUTRISI LOKAL MAKASSAR`,
      `Judul: ${pg.herbal_and_nutrition_recipe.recipe_title}`,
      `Takaran:\n  - ${pg.herbal_and_nutrition_recipe.ingredients_with_dosage.join('\n  - ')}`,
      `Cara Olah & Jam Minum: ${pg.herbal_and_nutrition_recipe.preparation_and_timing}`,
      `Durasi: ${pg.herbal_and_nutrition_recipe.duration_days}`,
      `Catatan Obat Medis: ${pg.herbal_and_nutrition_recipe.medication_spacing_note}`,
      `Adaptasi Menu Makassar:\n  - ${pg.herbal_and_nutrition_recipe.makassar_meal_tips.join('\n  - ')}`,
      ``,
      `LATIHAN MIND-BODY & KALIMAT PENGUATAN MALAM (CHt)`,
      `Teknik: ${pg.mind_body_practice.technique_name} (${pg.mind_body_practice.duration_and_timing})`,
      `Langkah:\n  ${pg.mind_body_practice.step_by_step.map((s, i) => `${i + 1}. ${s}`).join('\n  ')}`,
      `Kalimat Penguatan Sebelum Tidur:\n  - "${pg.mind_body_practice.personal_cht_affirmations.join('"\n  - "')}"`,
      ``,
      `REAKSI ADAPTASI WAJAR 24–48 JAM`,
      `  - ${pg.post_therapy_expectations.normal_24_48h_reactions.join('\n  - ')}`,
      ``,
      `KAPAN WAJIB SEGERA CHAT WA KLINIK`,
      `  - ${pg.post_therapy_expectations.when_to_chat_clinic_immediately.join('\n  - ')}`,
    ].join('\n');
  };

  const handleCopyFullGuide = () => {
    navigator.clipboard.writeText(buildFullPatientGuideText());
    setCopiedGuide(true);
    setTimeout(() => setCopiedGuide(false), 2500);
  };

  const handleCopyWaText = () => {
    navigator.clipboard.writeText(waDraft.replace(/https?:\/\/\S+/gi, '').trim());
    setCopiedWa(true);
    setTimeout(() => setCopiedWa(false), 2500);
  };

  const handlePrintPdf = () => {
    setActiveTab('PATIENT_GUIDE');
    setTimeout(() => {
      window.print();
    }, 120);
  };

  const safeWaText = waDraft.replace(/https?:\/\/\S+/gi, '').trim();
  const normalizedPhone = normalizeFonnteTarget(patient.whatsapp || '');
  const manualWaUrl = normalizedPhone
    ? `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(safeWaText)}`
    : '';

  const handleSendViaFonnte = async () => {
    if (!normalizedPhone || !safeWaText) return;
    setIsSendingBotWa(true);
    setBotWaNotice(null);
    try {
      const res = await fetch('/api/admin/protocols/send-wa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          whatsapp: normalizedPhone,
          message: safeWaText,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setBotWaNotice({
          ok: true,
          msg: 'Ringkasan Peta Pemulihan berhasil dikirim langsung via Bot WA Fonnte!',
        });
      } else {
        setBotWaNotice({
          ok: false,
          msg: `Bot Fonnte belum mengirim (${data.error || 'cek koneksi perangkat'}). Gunakan tombol 1-klik "Kirim via WA Manual" di samping.`,
        });
      }
    } catch (err) {
      setBotWaNotice({ ok: false, msg: (err as Error).message });
    } finally {
      setIsSendingBotWa(false);
    }
  };

  return (
    <div className="rounded-2xl border-2 border-klinik-gold/40 bg-white p-5 md:p-6 shadow-md space-y-5">
      {/* Header Bar (Hidden on Print) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-gray-100 pb-4 gap-3 no-print">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-extrabold text-klinik-gold uppercase tracking-wider">
              Hasil Dewan Pakar AI Berbasis Referensi Klinis (V2)
            </span>
            {protocolOutput.meta?.generation_source === 'GEMINI_LIVE' &&
            protocolOutput.meta?.source !== 'grounded_fallback' ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                <Sparkles className="w-3 h-3 text-emerald-600" />
                <span>Gemini Live ({protocolOutput.meta.model_used})</span>
              </span>
            ) : (
              <div className="inline-flex flex-wrap items-center gap-1.5">
                <span
                  className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-300 px-2.5 py-0.5 text-[10px] font-bold text-amber-900"
                  title={protocolOutput.meta?.fallback_reason || 'Sintesis lokal terarah 4 pilar klinis'}
                >
                  <AlertCircle className="w-3 h-3 text-amber-600 shrink-0" />
                  <span>Disusun via Mesin Klinis Lokal — Klik Regenerasi untuk Pengayaan Gemini</span>
                </span>
                <button
                  type="button"
                  disabled={isSynthesizing}
                  onClick={onRegenerate}
                  className="inline-flex items-center gap-1 rounded-full bg-klinik-primary px-2.5 py-0.5 text-[10px] font-extrabold text-white shadow-2xs hover:bg-klinik-primaryLight transition disabled:opacity-50"
                >
                  {isSynthesizing ? (
                    <Loader2 className="w-3 h-3 animate-spin text-klinik-gold" />
                  ) : (
                    <RefreshCw className="w-3 h-3 text-klinik-gold" />
                  )}
                  <span>Perkaya dengan Gemini</span>
                </button>
              </div>
            )}
          </div>
          <h2 className="text-lg font-black text-klinik-primary mt-0.5">
            Protokol Praktisi & Peta Pemulihan Personal
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`rounded-full px-3 py-1 text-xs font-bold ${
              protocolStatus === 'PUBLISHED'
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-amber-100 text-amber-800'
            }`}
          >
            Status: {protocolStatus}
          </span>
        </div>
      </div>

      {/* AUTOMATIC RED FLAG BANNER */}
      <div
        className={`rounded-xl border-2 p-4 text-xs space-y-1.5 no-print ${
          urgencyLevel === 'RUJUK_MEDIS'
            ? 'border-red-500 bg-red-50 text-red-950'
            : urgencyLevel === 'PERHATIAN'
            ? 'border-amber-400 bg-amber-50 text-amber-950'
            : 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
        }`}
      >
        <div className="flex items-center gap-2 font-black text-xs uppercase tracking-wide">
          {urgencyLevel === 'RUJUK_MEDIS' ? (
            <>
              <ShieldAlert className="h-5 w-5 text-red-600 shrink-0" />
              <span className="text-red-800">PERINGATAN RED FLAG MEDIS — RUJUK MEDIS / IGD SEGERA</span>
            </>
          ) : urgencyLevel === 'PERHATIAN' ? (
            <>
              <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0" />
              <span className="text-amber-900">STATUS PERHATIAN — TERAPI DENGAN MODIFIKASI KEAMANAN</span>
            </>
          ) : (
            <>
              <ShieldCheck className="h-5 w-5 text-emerald-600 shrink-0" />
              <span className="text-emerald-900">SKRINING RED FLAG AMAN — LAYAK TERAPI TERUKUR</span>
            </>
          )}
        </div>
        <ul className="list-disc pl-5 space-y-0.5 font-medium">
          {redFlagFindings.map((f, i) => (
            <li key={i}>{f}</li>
          ))}
        </ul>
        <p className="font-bold pt-1">{redFlagAction}</p>
      </div>

      {/* Legacy protocol upgrade banner if record has no council_v2 */}
      {!v2 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-2.5 no-print">
          <div className="text-xs text-amber-950">
            <strong>Rekam protokol ini masih memakai format versi lama.</strong> Klik tombol di bawah untuk
            menghasilkan <strong>Protokol Praktisi V2 + Peta Pemulihan Pasien Siap Cetak & WA</strong> berbasis
            4 pilar referensi klinis.
          </div>
          <button
            type="button"
            disabled={isSynthesizing}
            onClick={onRegenerate}
            className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
          >
            {isSynthesizing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            <span>Perbarui ke Format Dewan Pakar AI V2</span>
          </button>
        </div>
      )}

      {/* 2 CLEAN TABS HEADER */}
      <div className="flex border-b border-gray-200 no-print">
        <button
          type="button"
          onClick={() => setActiveTab('PRACTITIONER')}
          className={`flex-1 py-3 px-4 text-xs sm:text-sm font-extrabold text-center border-b-2 transition flex items-center justify-center gap-2 ${
            activeTab === 'PRACTITIONER'
              ? 'border-klinik-primary text-klinik-primary bg-klinik-primary/5'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <Stethoscope className="w-4 h-4" />
          <span>Tab 1: Protokol Praktisi (Internal)</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('PATIENT_GUIDE')}
          className={`flex-1 py-3 px-4 text-xs sm:text-sm font-extrabold text-center border-b-2 transition flex items-center justify-center gap-2 ${
            activeTab === 'PATIENT_GUIDE'
              ? 'border-emerald-700 text-emerald-800 bg-emerald-50/60'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <FileText className="w-4 h-4 text-emerald-600" />
          <span>Tab 2: Peta Pemulihan Pasien (Cetak & WA)</span>
        </button>
      </div>

      {/* ================================================================= */}
      {/* TAB 1: PROTOKOL PRAKTISI (INTERNAL)                               */}
      {/* ================================================================= */}
      {activeTab === 'PRACTITIONER' && (
        <div className="space-y-6 no-print">
          {/* 4 Domain Scores */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl border border-gray-100 bg-gray-50 p-3 text-center">
              <Brain className="h-4 w-4 text-blue-600 mx-auto mb-1" />
              <span className="text-[10px] font-bold text-gray-500 block">Saraf Otonom</span>
              <div className="text-lg font-black text-klinik-primary">
                {protocolOutput.domain_scores?.nervous_autonomic || 0}
              </div>
            </div>
            <div className="rounded-xl border border-gray-100 bg-gray-50 p-3 text-center">
              <Activity className="h-4 w-4 text-emerald-600 mx-auto mb-1" />
              <span className="text-[10px] font-bold text-gray-500 block">Metabolik & Usus</span>
              <div className="text-lg font-black text-klinik-primary">
                {protocolOutput.domain_scores?.metabolic_gut || 0}
              </div>
            </div>
            <div className="rounded-xl border border-gray-100 bg-gray-50 p-3 text-center">
              <Heart className="h-4 w-4 text-purple-600 mx-auto mb-1" />
              <span className="text-[10px] font-bold text-gray-500 block">Pemulihan Tidur</span>
              <div className="text-lg font-black text-klinik-primary">
                {protocolOutput.domain_scores?.recovery_sleep || 0}
              </div>
            </div>
            <div className="rounded-xl border border-gray-100 bg-gray-50 p-3 text-center">
              <AlertCircle className="h-4 w-4 text-amber-600 mx-auto mb-1" />
              <span className="text-[10px] font-bold text-gray-500 block">Ketahanan Stres</span>
              <div className="text-lg font-black text-klinik-primary">
                {protocolOutput.domain_scores?.emotional_stress || 0}
              </div>
            </div>
          </div>

          {pp ? (
            <>
              {/* 1. Analisa Akar Masalah 3 Dimensi */}
              <div className="space-y-3">
                <h3 className="text-xs font-extrabold text-klinik-primary uppercase tracking-wider">
                  1. Sintesis Akar Masalah 3 Dimensi
                </h3>
                <div className="rounded-xl border border-klinik-primary/20 bg-klinik-primary/5 p-3.5 text-xs text-klinik-text leading-relaxed font-medium">
                  <strong className="text-klinik-primary block mb-1">Kesimpulan Terpadu:</strong>
                  {pp.root_cause_synthesis.integrated_summary}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5 text-xs space-y-1">
                    <span className="font-extrabold text-emerald-900 block">
                      🦴 Biomekanika & Saraf
                    </span>
                    <p className="text-gray-700 leading-relaxed">
                      {pp.root_cause_synthesis.biomechanical_nerve}
                    </p>
                  </div>
                  <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3.5 text-xs space-y-1">
                    <span className="font-extrabold text-amber-900 block">
                      🩸 Metabolik & Fungsional
                    </span>
                    <p className="text-gray-700 leading-relaxed">
                      {pp.root_cause_synthesis.metabolic_functional}
                    </p>
                  </div>
                  <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3.5 text-xs space-y-1">
                    <span className="font-extrabold text-indigo-900 block">
                      🧠 Otonom & Mind-Body
                    </span>
                    <p className="text-gray-700 leading-relaxed">
                      {pp.root_cause_synthesis.autonomic_mind_body}
                    </p>
                  </div>
                </div>
              </div>

              {/* 2. Urutan Eksekusi Terapi Hari Ini (Timeline / Tabel) */}
              <div className="space-y-3">
                <h3 className="text-xs font-extrabold text-klinik-primary uppercase tracking-wider flex items-center gap-1.5">
                  <Clock className="h-4 w-4 text-klinik-gold" />
                  2. Urutan Eksekusi Sesi Hari Ini (Titik WHO, Teknik & Durasi)
                </h3>
                <div className="space-y-2.5">
                  {pp.session_execution_plan.map((step, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-gray-200 bg-gray-50/60 p-4 text-xs space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-klinik-primary text-white font-black text-[11px]">
                            {step.step_order || idx + 1}
                          </span>
                          <span className="font-extrabold text-klinik-primary text-sm">
                            {step.phase}
                          </span>
                        </div>
                        <span className="rounded-full bg-klinik-gold/20 px-2.5 py-0.5 font-mono font-bold text-[11px] text-amber-950">
                          ⏱ {step.duration_minutes} menit
                        </span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
                        <div className="rounded-lg bg-white border border-gray-100 p-2.5">
                          <span className="text-[10px] font-bold uppercase text-gray-400 block">
                            Area Target & Titik Spesifik
                          </span>
                          <p className="font-semibold text-gray-800 mt-0.5">
                            {step.target_area_and_points}
                          </p>
                        </div>
                        <div className="rounded-lg bg-white border border-gray-100 p-2.5">
                          <span className="text-[10px] font-bold uppercase text-gray-400 block">
                            Teknik & Tekanan Terukur
                          </span>
                          <p className="text-gray-700 mt-0.5">{step.technique_and_pressure}</p>
                        </div>
                      </div>
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] pt-1">
                        <span className="text-emerald-900 font-medium">
                          <strong>Tujuan:</strong> {step.clinical_goal}
                        </span>
                        <span className="text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1 font-semibold">
                          ⚠ {step.precautions}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* 3. Kotak Peringatan Interaksi Obat & Keamanan */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-extrabold text-klinik-primary uppercase tracking-wider flex items-center gap-1.5">
                  <Pill className="h-4 w-4 text-amber-600" />
                  3. Audit Keamanan Obat Rutin, Herbal & Tekanan Terapi
                </h3>
                <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5 text-xs text-amber-950 font-medium">
                  {pp.drug_interaction_check.summary}
                </div>
                <div className="space-y-2">
                  {pp.drug_interaction_check.alerts.map((alert, idx) => (
                    <div
                      key={idx}
                      className={`rounded-xl border p-3.5 text-xs space-y-1.5 ${
                        alert.risk_level === 'KONTRAINDIKASI'
                          ? 'border-red-300 bg-red-50 text-red-950'
                          : alert.risk_level === 'PERHATIAN'
                          ? 'border-amber-300 bg-amber-50 text-amber-950'
                          : 'border-emerald-200 bg-emerald-50 text-emerald-950'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                            alert.risk_level === 'KONTRAINDIKASI'
                              ? 'bg-red-600 text-white'
                              : alert.risk_level === 'PERHATIAN'
                              ? 'bg-amber-600 text-white'
                              : 'bg-emerald-600 text-white'
                          }`}
                        >
                          {alert.risk_level}
                        </span>
                        <strong className="text-xs">{alert.medication}</strong>
                      </div>
                      <p>
                        <strong>Aturan Herbal:</strong> {alert.herbal_guidance}
                      </p>
                      <p>
                        <strong>Aturan Tekanan Terapi:</strong> {alert.therapy_precaution}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* 4. Roadmap 3 Sesi Terukur */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-extrabold text-klinik-primary uppercase tracking-wider flex items-center gap-1.5">
                  <Calendar className="h-4 w-4 text-klinik-gold" />
                  4. Roadmap Tindak Lanjut 3 Sesi & Indikator Keberhasilan
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {[
                    {
                      label: 'Sesi 1 (Hari Ini)',
                      data: pp.follow_up_roadmap.session_1_today,
                      badge: 'bg-klinik-primary text-white',
                    },
                    {
                      label: 'Sesi 2 (Hari ke-4 s/d ke-7)',
                      data: pp.follow_up_roadmap.session_2_day_4_to_7,
                      badge: 'bg-emerald-700 text-white',
                    },
                    {
                      label: 'Sesi 3 (Penguncian Pemulihan)',
                      data: pp.follow_up_roadmap.session_3_consolidation,
                      badge: 'bg-amber-700 text-white',
                    },
                  ].map((item, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-gray-200 bg-white p-3.5 text-xs space-y-2 shadow-2xs"
                    >
                      <span className={`inline-block rounded-lg px-2.5 py-0.5 text-[10px] font-extrabold ${item.badge}`}>
                        {item.label}
                      </span>
                      <p className="text-gray-800 leading-relaxed">
                        <strong>Fokus:</strong> {item.data.focus}
                      </p>
                      <div className="rounded-lg bg-emerald-50 border border-emerald-100 p-2 text-[11px] text-emerald-900 font-semibold">
                        🎯 <strong>Target Terukur:</strong> {item.data.target_metrics}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : (
            /* Legacy fallback display for older protocols */
            <div className="space-y-3">
              {protocolOutput.protocol_phases?.map((phase) => (
                <div key={phase.phase} className="rounded-xl border border-gray-200 bg-gray-50/70 p-4 text-xs space-y-1.5">
                  <div className="font-extrabold text-klinik-primary">{phase.title}</div>
                  <div><strong>Terapi Klinik:</strong> {phase.clinic_therapy}</div>
                </div>
              ))}
            </div>
          )}

          {/* Practitioner Summary Editable Box */}
          <div className="border-t border-gray-100 pt-4">
            <label className="text-xs font-bold text-klinik-primary block">
              Ringkasan Rekam Klinis Internal (Dapat Diedit Sebelum Terbit)
            </label>
            <textarea
              rows={4}
              value={editablePractitionerSummary}
              onChange={(e) => setEditablePractitionerSummary(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-klinik-border p-3 text-xs font-mono"
            />
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: PETA PEMULIHAN PASIEN (SIAP DIBERIKAN — CETAK & KIRIM WA)  */}
      {/* ================================================================= */}
      {activeTab === 'PATIENT_GUIDE' && (
        <div className="space-y-5">
          {/* 3 INSTANT ACTION BUTTONS (Hidden when printing) */}
          <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 no-print">
            <button
              type="button"
              onClick={handlePrintPdf}
              className="inline-flex items-center gap-1.5 rounded-xl bg-klinik-primary px-4 py-2.5 text-xs font-extrabold text-white shadow-xs hover:bg-klinik-primaryLight transition"
            >
              <Printer className="h-4 w-4 text-klinik-gold" />
              <span>Cetak / Simpan PDF</span>
            </button>

            <button
              type="button"
              onClick={handleCopyFullGuide}
              className="inline-flex items-center gap-1.5 rounded-xl border border-klinik-primary bg-white px-4 py-2.5 text-xs font-extrabold text-klinik-primary hover:bg-gray-50 transition"
            >
              {copiedGuide ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
              <span>{copiedGuide ? 'Teks Pendampingan Tersalin!' : 'Salin Teks Pendampingan'}</span>
            </button>

            {manualWaUrl && (
              <a
                href={manualWaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-xs hover:bg-emerald-700 transition"
              >
                <Send className="h-4 w-4" />
                <span>Kirim ke WA Pasien (1-Klik)</span>
              </a>
            )}

            {normalizedPhone && (
              <button
                type="button"
                disabled={isSendingBotWa}
                onClick={handleSendViaFonnte}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-600 bg-white px-3.5 py-2.5 text-xs font-bold text-emerald-800 hover:bg-emerald-50 transition disabled:opacity-50"
              >
                {isSendingBotWa ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Bot className="h-4 w-4 text-emerald-600" />
                )}
                <span>Kirim via Bot Fonnte</span>
              </button>
            )}
          </div>

          {botWaNotice && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold no-print ${
                botWaNotice.ok
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                  : 'border-amber-300 bg-amber-50 text-amber-900'
              }`}
            >
              {botWaNotice.msg}
            </div>
          )}

          {/* PRINTABLE PREMIUM CLINIC DOCUMENT */}
          <div
            id="printable-patient-guide"
            className="rounded-2xl border border-klinik-border bg-white p-6 md:p-8 space-y-6 shadow-xs"
          >
            {/* Clinic Letterhead */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b-2 border-klinik-primary pb-4">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-klinik-primary text-white font-serif text-lg font-black shrink-0">
                  RP
                </div>
                <div>
                  <div className="text-[10px] font-extrabold uppercase tracking-widest text-klinik-gold">
                    Peta Pemulihan Personal Pasien
                  </div>
                  <h3 className="text-lg font-black text-klinik-primary leading-tight">
                    Ruang Pulih Makassar
                  </h3>
                  <p className="text-[11px] font-semibold text-gray-600">
                    {PRACTITIONER_OFFICIAL_IDENTITY}
                  </p>
                  <p className="text-[10px] text-gray-500">
                    Jl. Batua Raya 10B No. 9, Makassar • Layanan Pendampingan Integratif
                  </p>
                </div>
              </div>
              <div className="text-left sm:text-right text-xs text-gray-600 border-t sm:border-t-0 pt-2 sm:pt-0">
                <div className="font-extrabold text-klinik-primary text-sm">
                  {patient.full_name} {patient.age ? `(${patient.age} Th)` : ''}
                </div>
                <div className="text-[11px]">
                  Tanggal:{' '}
                  {new Date().toLocaleDateString('id-ID', {
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                  })}
                </div>
              </div>
            </div>

            {pg ? (
              <>
                {/* 1. Personal Opening Letter */}
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-1.5">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-emerald-900">
                    1. Catatan Personal dari {PRACTITIONER_SHORT_NAME}
                  </h4>
                  <p className="text-xs sm:text-[13px] text-gray-800 leading-relaxed whitespace-pre-line">
                    {pg.personal_opening_letter}
                  </p>
                </div>

                {/* 2. Why Your Body Feels This Way */}
                <div className="space-y-1.5">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-klinik-primary">
                    2. Mengapa Tubuh Anda Merasakan Keluhan Ini?
                  </h4>
                  <p className="text-xs sm:text-[13px] text-gray-700 leading-relaxed">
                    {pg.why_your_body_feels_this_way}
                  </p>
                </div>

                {/* 3. 7-Day Home Protocol (Pagi / Siang / Sore-Malam) */}
                <div className="space-y-2.5">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-klinik-primary">
                    3. Jadwal Konkret 7 Hari di Rumah
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {[
                      { title: '☀️ Pagi', items: pg.seven_day_home_protocol.pagi },
                      { title: '🌤️ Siang', items: pg.seven_day_home_protocol.siang },
                      { title: '🌙 Sore & Malam', items: pg.seven_day_home_protocol.sore_malam },
                    ].map((slot, sIdx) => (
                      <div
                        key={sIdx}
                        className="rounded-xl border border-gray-200 bg-gray-50/50 p-3.5 space-y-2"
                      >
                        <div className="font-extrabold text-xs text-klinik-primary border-b border-gray-200 pb-1.5">
                          {slot.title}
                        </div>
                        <ul className="space-y-1.5 text-xs text-gray-700 leading-relaxed">
                          {slot.items.map((item, i) => (
                            <li key={i} className="flex items-start gap-1.5">
                              <span className="text-emerald-600 font-bold shrink-0">✔</span>
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 4. Herbal & Makassar Nutrition Recipe */}
                <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-extrabold uppercase tracking-wider text-amber-950">
                      4. Pendamping Herbal Terukur & Pola Makan Lokal Makassar
                    </h4>
                    <span className="rounded-full bg-amber-200/70 px-2.5 py-0.5 text-[10px] font-bold text-amber-950">
                      Durasi: {pg.herbal_and_nutrition_recipe.duration_days}
                    </span>
                  </div>

                  <div className="text-xs font-extrabold text-klinik-primary">
                    🍵 {pg.herbal_and_nutrition_recipe.recipe_title}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    <div className="rounded-lg bg-white border border-amber-100 p-3 space-y-1">
                      <div className="font-bold text-gray-800">Takaran Bahan:</div>
                      <ul className="list-disc pl-4 space-y-1 text-gray-700">
                        {pg.herbal_and_nutrition_recipe.ingredients_with_dosage.map((ing, i) => (
                          <li key={i}>{ing}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="rounded-lg bg-white border border-amber-100 p-3 space-y-1.5">
                      <div className="font-bold text-gray-800">Cara Olah & Jam Minum:</div>
                      <p className="text-gray-700 leading-relaxed">
                        {pg.herbal_and_nutrition_recipe.preparation_and_timing}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-lg border border-red-200 bg-red-50/70 p-2.5 text-xs font-semibold text-red-950">
                    🛡️ <strong>Aturan Aman Obat Medis:</strong>{' '}
                    {pg.herbal_and_nutrition_recipe.medication_spacing_note}
                  </div>

                  <div className="space-y-1 text-xs">
                    <div className="font-bold text-emerald-900">
                      🐟 Adaptasi Menu Harian Realistis Makassar:
                    </div>
                    <ul className="list-disc pl-4 space-y-1 text-gray-700">
                      {pg.herbal_and_nutrition_recipe.makassar_meal_tips.map((tip, i) => (
                        <li key={i}>{tip}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                {/* 5. Mind-Body & CHt Personal Affirmations */}
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-extrabold uppercase tracking-wider text-indigo-950">
                      5. Latihan Napas Penenang Saraf & Penguatan Malam (CHt)
                    </h4>
                    <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[10px] font-bold text-indigo-900">
                      {pg.mind_body_practice.duration_and_timing}
                    </span>
                  </div>

                  <div className="text-xs font-extrabold text-indigo-900">
                    🌬️ {pg.mind_body_practice.technique_name}
                  </div>

                  <ol className="list-decimal pl-5 space-y-1 text-xs text-gray-800 leading-relaxed">
                    {pg.mind_body_practice.step_by_step.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ol>

                  <div className="rounded-xl border border-indigo-200 bg-white p-3.5 space-y-1.5">
                    <div className="text-[11px] font-extrabold text-indigo-900">
                      ✨ Kalimat Penguatan Personal Sebelum Tidur (Baca Perlahan 2–3x):
                    </div>
                    {pg.mind_body_practice.personal_cht_affirmations.map((aff, i) => (
                      <p key={i} className="text-xs italic text-gray-800 leading-relaxed">
                        “{aff}”
                      </p>
                    ))}
                  </div>
                </div>

                {/* 6. Post-Therapy Expectations (24-48h vs Chat Clinic) */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5 space-y-1.5">
                    <div className="font-extrabold text-emerald-900">
                      ✅ Reaksi Adaptasi Wajar 24–48 Jam Pasca Terapi
                    </div>
                    <ul className="list-disc pl-4 space-y-1 text-gray-700">
                      {pg.post_therapy_expectations.normal_24_48h_reactions.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3.5 space-y-1.5">
                    <div className="font-extrabold text-rose-900">
                      📲 Kapan Wajib Segera Chat WA Klinik / Periksa Medis
                    </div>
                    <ul className="list-disc pl-4 space-y-1 text-rose-950">
                      {pg.post_therapy_expectations.when_to_chat_clinic_immediately.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </>
            ) : (
              /* Legacy fallback preview */
              <div className="space-y-3 text-xs text-gray-800">
                <textarea
                  rows={5}
                  value={editablePatientSummary}
                  onChange={(e) => setEditablePatientSummary(e.target.value)}
                  className="w-full rounded-xl border border-gray-200 p-3 text-xs"
                />
              </div>
            )}

            {/* Document Footer Signature */}
            <div className="border-t border-gray-200 pt-4 flex flex-col sm:flex-row sm:items-end justify-between gap-2 text-[11px] text-gray-500">
              <p className="max-w-md leading-relaxed">
                <strong>Catatan Keselamatan:</strong> Panduan Ruang Pulih Makassar bersifat pendampingan
                terapi komplementer & kebugaran fungsional. Tetap ikuti jadwal kontrol serta jangan menghentikan
                obat medis resep tanpa persetujuan dokter yang meresepkan.
              </p>
              <div className="text-left sm:text-right shrink-0">
                <div className="font-extrabold text-klinik-primary">{PRACTITIONER_SHORT_NAME}</div>
                <div className="text-[10px]">Ruang Pulih Makassar</div>
              </div>
            </div>
          </div>

          {/* WA SUMMARY QUICK EDITOR & SEND BOX (Hidden on print) */}
          <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-4 space-y-2.5 no-print">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-extrabold text-klinik-primary flex items-center gap-1.5">
                <MessageSquare className="h-4 w-4 text-emerald-600" />
                <span>Teks Ringkas Siap Kirim WhatsApp (Bebas Tautan • Aman Fonnte Free)</span>
              </label>
              <button
                type="button"
                onClick={handleCopyWaText}
                className="inline-flex items-center gap-1 rounded-lg border border-gray-300 bg-white px-2.5 py-1 text-[11px] font-bold text-gray-700 hover:bg-gray-100"
              >
                {copiedWa ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedWa ? 'Tersalin!' : 'Salin WA'}</span>
              </button>
            </div>
            <textarea
              rows={6}
              value={waDraft}
              onChange={(e) => setWaDraft(e.target.value)}
              className="w-full rounded-xl border border-gray-200 bg-white p-3 text-xs leading-relaxed focus:border-emerald-600 focus:outline-none"
            />
          </div>
        </div>
      )}

      {/* PUBLISH TO PATIENT PORTAL FOOTER (Hidden on Print) */}
      <div className="space-y-3 border-t border-gray-100 pt-4 no-print">
        {publishSuccessNotice && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800 font-semibold flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>{publishSuccessNotice}</span>
          </div>
        )}

        <button
          type="button"
          disabled={isPublishing}
          onClick={onPublish}
          className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-xs font-bold text-white shadow-md transition hover:bg-emerald-700 active:scale-[0.99] disabled:opacity-50"
        >
          {isPublishing ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <>
              <CheckCircle2 className="h-4 w-4" />
              <span>Setujui & Terbitkan ke Portal Pasien (PUBLISHED)</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
