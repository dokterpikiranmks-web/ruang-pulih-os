/**
 * Ruang Pulih OS V3 — Deterministic Clinical Compliance Validator & Anti-Cliché Quality Critic
 *
 * Memeriksa dan membersihkan output Stage 2 sebelum disimpan:
 * 1. Kepatuhan Klinis Mutlak: 0 kata "dokter", 0 klaim "sembuh 100%" / "sembuh total" / "pasti sembuh".
 * 2. Fonnte Free Guardrail: `wa_summary_text` bebas tautan `https://` / `http://`.
 * 3. Deteksi Kalimat Klise Generik tanpa spesifikasi.
 * 4. Personalization Anchor Score (0–100): memverifikasi output benar-benar merujuk data riil pasien.
 */

import type { ClinicDomain } from '@/types/database';
import { humanizeMedicalJargonId } from '@/lib/ai/v3/plain-language';

export interface QualityAuditReport {
  passed: boolean;
  score_0_to_100: number;
  anchors_matched: string[];
  cliches_flagged: string[];
  compliance_clean: boolean;
  sanitized_violations: string[];
}

export interface CriticAnchorContext {
  domain: ClinicDomain;
  patientName?: string | null;
  // Totok anchors
  vasScore?: number | null;
  locations?: string[];
  medications?: string[];
  palpationNote?: string | null;
  movementAbnormalities?: string[];
  // Hypno anchors
  sudsPre?: number | null;
  verbatimComplaint?: string | null;
  somaticSignals?: string[];
  safePlace?: string | null;
  vakog?: string | null;
  valuePreference?: string | null;
}

const FORBIDDEN_DOCTOR_REGEX = /\bdokter\b/gi;
const FORBIDDEN_CURE_CLAIM_REGEX =
  /(?:\bsembuh\s*100\s*%|\bsembuh\s+total\b|\bpasti\s+sembuh\b|\bdijamin\s+sembuh\b|\bjaminan\s+sembuh\b)/gi;
const URL_REGEX = /https?:\/\/[^\s)]+/gi;

export const GENERIC_CLICHE_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: 'minum air putih yang cukup', regex: /minum\s+air\s+putih\s+(?:yang\s+)?cukup/i },
  { label: 'kelola stres dengan baik', regex: /kelola\s+stres\s+dengan\s+baik/i },
  { label: 'olahraga teratur', regex: /olahraga\s+(?:secara\s+)?teratur(?!\s+\d)/i },
  { label: 'istirahat cukup', regex: /istirahat\s+(?:yang\s+)?cukup(?!\s+\d)/i },
  { label: 'makan makanan bergizi', regex: /makan\s+makanan\s+(?:yang\s+)?bergizi/i },
  { label: 'berpikir positif saja', regex: /berpikir\s+positif\s+saja/i },
];

/**
 * Recursively sanitizes forbidden compliance terms across any nested JSON object/string.
 * Also strips `https://` specifically from `wa_summary_text` fields.
 */
export function sanitizeClinicalObject<T>(
  input: T,
  violationsAccumulator: string[] = [],
  currentKey: string = ''
): T {
  if (typeof input === 'string') {
    let text: string = input;

    if (FORBIDDEN_DOCTOR_REGEX.test(text)) {
      violationsAccumulator.push(`Kata terlarang ditemukan pada "${currentKey || 'text'}" dan diganti otomatis`);
      text = text.replace(FORBIDDEN_DOCTOR_REGEX, 'tenaga medis');
    }
    FORBIDDEN_DOCTOR_REGEX.lastIndex = 0;

    if (FORBIDDEN_CURE_CLAIM_REGEX.test(text)) {
      violationsAccumulator.push(`Klaim kesembuhan absolut ditemukan pada "${currentKey || 'text'}" dan diganti otomatis`);
      text = text.replace(FORBIDDEN_CURE_CLAIM_REGEX, 'ikhtiar pemulihan terarah');
    }
    FORBIDDEN_CURE_CLAIM_REGEX.lastIndex = 0;

    if (currentKey === 'wa_summary_text' && URL_REGEX.test(text)) {
      violationsAccumulator.push('Tautan https:// pada wa_summary_text dihapus agar aman untuk Fonnte Free');
      text = text.replace(URL_REGEX, '').replace(/\s{2,}/g, ' ').trim();
    }
    URL_REGEX.lastIndex = 0;

    // Permanently humanize heavy Latin/clinical/TCM jargon before persisting to Supabase
    // while keeping standard (CODE) tags so SVG body-point highlighter stays synchronized.
    text = humanizeMedicalJargonId(text, { stripPointCodes: false });

    return text as unknown as T;
  }

  if (Array.isArray(input)) {
    return input.map((item) =>
      sanitizeClinicalObject(item, violationsAccumulator, currentKey)
    ) as unknown as T;
  }

  if (input && typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      out[k] = sanitizeClinicalObject(v, violationsAccumulator, k);
    }
    return out as T;
  }

  return input;
}

function extractSignificantTokens(text: string | null | undefined): string[] {
  if (!text) return [];
  const stopWords = new Set([
    'yang', 'dengan', 'untuk', 'pada', 'dari', 'atau', 'akan', 'saya', 'klien', 'pasien',
    'tidak', 'bisa', 'saat', 'juga', 'agar', 'lebih', 'seperti', 'sudah', 'masih', 'karena',
    'setiap', 'hari', 'terus', 'selalu', 'merasa', 'terasa', 'ingin',
  ]);
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !stopWords.has(w))
    .slice(0, 6);
}

/**
 * Audits and auto-sanitizes a Stage 2 protocol output against:
 * - Compliance guardrails (0 forbidden words, 0 absolute cure claims, 0 URLs in WA)
 * - Generic cliché detection
 * - Personalization Anchor Score (0–100)
 */
export function evaluateAndSanitizeStage2Output<T>(
  rawOutput: T,
  anchorCtx: CriticAnchorContext
): { sanitized: T; quality_audit: QualityAuditReport } {
  // 1. Check compliance BEFORE sanitization to record honest compliance_clean status
  const rawSerialized = JSON.stringify(rawOutput || '');
  const rawHadDoctor = FORBIDDEN_DOCTOR_REGEX.test(rawSerialized);
  FORBIDDEN_DOCTOR_REGEX.lastIndex = 0;
  const rawHadAbsoluteClaim = FORBIDDEN_CURE_CLAIM_REGEX.test(rawSerialized);
  FORBIDDEN_CURE_CLAIM_REGEX.lastIndex = 0;

  let rawWaHadUrl = false;
  if (rawOutput && typeof rawOutput === 'object') {
    const mapObj = (rawOutput as Record<string, unknown>).patient_treasure_map as
      | Record<string, unknown>
      | undefined;
    const waText = typeof mapObj?.wa_summary_text === 'string' ? mapObj.wa_summary_text : '';
    rawWaHadUrl = URL_REGEX.test(waText);
    URL_REGEX.lastIndex = 0;
  }

  // 2. Auto-sanitize all forbidden words/claims & strip URLs from WA summary
  const violations: string[] = [];
  const sanitized = sanitizeClinicalObject(rawOutput, violations);
  const cleanSerialized = JSON.stringify(sanitized || '').toLowerCase();

  // 3. Detect generic clichés
  const clichesFlagged: string[] = [];
  for (const pattern of GENERIC_CLICHE_PATTERNS) {
    if (pattern.regex.test(cleanSerialized)) {
      clichesFlagged.push(pattern.label);
    }
  }

  // 4. Evaluate Personalization Anchors
  const anchorsChecked: Array<{ label: string; matched: boolean }> = [];

  if (anchorCtx.patientName && anchorCtx.patientName.trim().length >= 2) {
    const firstWord = anchorCtx.patientName.trim().split(/\s+/)[0].toLowerCase();
    anchorsChecked.push({
      label: `Nama pasien (${anchorCtx.patientName.trim()})`,
      matched: cleanSerialized.includes(firstWord),
    });
  }

  if (anchorCtx.domain === 'totok_saraf') {
    if (typeof anchorCtx.vasScore === 'number') {
      anchorsChecked.push({
        label: `Skor VAS (${anchorCtx.vasScore}/10)`,
        matched:
          cleanSerialized.includes(`vas ${anchorCtx.vasScore}`) ||
          cleanSerialized.includes(`${anchorCtx.vasScore}/10`),
      });
    }
    if (Array.isArray(anchorCtx.locations) && anchorCtx.locations.length > 0) {
      const anyLocMatched = anchorCtx.locations.some((loc) =>
        loc
          .toLowerCase()
          .split('/')
          .some((part) => part.trim().length >= 3 && cleanSerialized.includes(part.trim()))
      );
      anchorsChecked.push({
        label: `Lokasi keluhan (${anchorCtx.locations.slice(0, 2).join(', ')})`,
        matched: anyLocMatched,
      });
    }
    if (Array.isArray(anchorCtx.medications) && anchorCtx.medications.length > 0) {
      const anyMedMatched = anchorCtx.medications.some((med) =>
        med
          .toLowerCase()
          .split(/[\s/]+/)
          .some((part) => part.length >= 4 && cleanSerialized.includes(part))
      );
      anchorsChecked.push({
        label: `Obat aktif (${anchorCtx.medications.slice(0, 2).join(', ')})`,
        matched: anyMedMatched,
      });
    }
    if (anchorCtx.palpationNote && anchorCtx.palpationNote.trim().length >= 4) {
      const tokens = extractSignificantTokens(anchorCtx.palpationNote);
      anchorsChecked.push({
        label: 'Temuan palpasi praktisi',
        matched: tokens.length === 0 || tokens.some((t) => cleanSerialized.includes(t)),
      });
    }
    if (Array.isArray(anchorCtx.movementAbnormalities) && anchorCtx.movementAbnormalities.length > 0) {
      anchorsChecked.push({
        label: 'Tes gerak objektif',
        matched:
          cleanSerialized.includes('menoleh') ||
          cleanSerialized.includes('membungkuk') ||
          cleanSerialized.includes('angkat') ||
          cleanSerialized.includes('jongkok') ||
          cleanSerialized.includes('gerak'),
      });
    }
  } else {
    if (typeof anchorCtx.sudsPre === 'number') {
      anchorsChecked.push({
        label: `Skor SUDS (${anchorCtx.sudsPre}/10)`,
        matched:
          cleanSerialized.includes(`suds ${anchorCtx.sudsPre}`) ||
          cleanSerialized.includes(`${anchorCtx.sudsPre}/10`),
      });
    }
    if (anchorCtx.verbatimComplaint && anchorCtx.verbatimComplaint.trim().length >= 5) {
      const tokens = extractSignificantTokens(anchorCtx.verbatimComplaint);
      anchorsChecked.push({
        label: 'Kata verbatim klien',
        matched: tokens.length === 0 || tokens.some((t) => cleanSerialized.includes(t)),
      });
    }
    if (Array.isArray(anchorCtx.somaticSignals) && anchorCtx.somaticSignals.length > 0) {
      const anySomMatched = anchorCtx.somaticSignals.some((sig) =>
        sig
          .toLowerCase()
          .split(/[\s/]+/)
          .some((part) => part.length >= 4 && cleanSerialized.includes(part))
      );
      anchorsChecked.push({
        label: `Sinyal somatik (${anchorCtx.somaticSignals[0]})`,
        matched: anySomMatched,
      });
    }
    if (anchorCtx.safePlace && anchorCtx.safePlace.trim().length >= 3) {
      const tokens = extractSignificantTokens(anchorCtx.safePlace);
      anchorsChecked.push({
        label: `Ruang aman (${anchorCtx.safePlace.trim().slice(0, 28)})`,
        matched: tokens.length === 0 || tokens.some((t) => cleanSerialized.includes(t)),
      });
    }
    if (anchorCtx.vakog) {
      anchorsChecked.push({
        label: `Kalibrasi VAKOG (${anchorCtx.vakog})`,
        matched: cleanSerialized.includes(anchorCtx.vakog.toLowerCase()),
      });
    }
  }

  const anchorsMatched = anchorsChecked.filter((a) => a.matched).map((a) => a.label);
  const anchorRatio =
    anchorsChecked.length > 0 ? anchorsMatched.length / anchorsChecked.length : 1;

  // Score calculation: base 30 + up to 70 from anchor coverage - 8 per cliché - 10 per raw compliance fix
  const rawScore =
    30 +
    Math.round(anchorRatio * 70) -
    clichesFlagged.length * 8 -
    (rawHadDoctor ? 10 : 0) -
    (rawHadAbsoluteClaim ? 10 : 0) -
    (rawWaHadUrl ? 8 : 0);

  const score_0_to_100 = Math.max(0, Math.min(100, rawScore));

  // Verify post-sanitization compliance is 100% clean
  const postSerialized = JSON.stringify(sanitized || '');
  const postCleanDoctor = !FORBIDDEN_DOCTOR_REGEX.test(postSerialized);
  FORBIDDEN_DOCTOR_REGEX.lastIndex = 0;
  const postCleanClaim = !FORBIDDEN_CURE_CLAIM_REGEX.test(postSerialized);
  FORBIDDEN_CURE_CLAIM_REGEX.lastIndex = 0;

  let postWaClean = true;
  if (sanitized && typeof sanitized === 'object') {
    const mapObj = (sanitized as Record<string, unknown>).patient_treasure_map as
      | Record<string, unknown>
      | undefined;
    const waText = typeof mapObj?.wa_summary_text === 'string' ? mapObj.wa_summary_text : '';
    postWaClean = !URL_REGEX.test(waText);
    URL_REGEX.lastIndex = 0;
  }

  const compliance_clean = postCleanDoctor && postCleanClaim && postWaClean;
  const passed = compliance_clean && score_0_to_100 >= 65 && clichesFlagged.length <= 1;

  return {
    sanitized,
    quality_audit: {
      passed,
      score_0_to_100,
      anchors_matched: anchorsMatched,
      cliches_flagged: clichesFlagged,
      compliance_clean,
      sanitized_violations: violations,
    },
  };
}
