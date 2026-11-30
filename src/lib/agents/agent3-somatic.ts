import type { AgentProposal } from './types';
import type { PatientContext } from './agent0-gatekeeper';
import { callGeminiJSON } from '@/lib/gemini/client';
import { z } from 'zod';

const SomaticAgentOutputSchema = z.object({
  findings: z.array(z.string()),
  recommendations: z.array(
    z.object({
      title: z.string(),
      details: z.string(),
      evidence_tier: z.enum(['Tier A', 'Tier B', 'Tier C']),
    })
  ),
});

/**
 * Agent 3: Somatic & Totok Saraf Strategist
 * Maps nerve compression pathways, myofascial trigger points, clinical acupressure points, and home stretches.
 * Ensures complaint-specific recommendations (GERD/anxiety gets diaphragm & vagus decompression; lumbar gets lumbosacral decompression).
 */
export async function runAgent3Somatic(ctx: PatientContext): Promise<AgentProposal> {
  const cat = (ctx.complaint_category || '').toLowerCase();
  const notes = (ctx.practitioner_notes || '').toLowerCase();
  const isGerdOrAnxiety =
    cat.includes('gerd') ||
    cat.includes('lambung') ||
    cat.includes('cemas') ||
    cat.includes('anxiety') ||
    cat.includes('maag') ||
    notes.includes('gerd') ||
    notes.includes('lambung');
  const isLumbar =
    cat.includes('pinggang') ||
    cat.includes('saraf kejepit') ||
    cat.includes('kaki') ||
    cat.includes('bokong');
  const isCervical =
    cat.includes('leher') ||
    cat.includes('migrain') ||
    cat.includes('pundak') ||
    cat.includes('tengkuk');

  const findings: string[] = [
    isGerdOrAnxiety
      ? 'Ketegangan otot pernapasan diafragma dan pleksus seliakus yang menghambat motilitas wajar lambung'
      : isLumbar
      ? 'Indikasi kompresi mikrosirkulasi di bantalan faset lumbar L4-L5-S1 dan spasme kompensasi m. piriformis'
      : isCervical
      ? 'Indikasi penarikan fasia servikal C5-C7 dan hipertrofi otot trapezius atas yang memicu hambatan aliran darah kranial'
      : 'Ketegangan myofasial difus dengan keterbatasan lingkup gerak sendi fungsional',
    isGerdOrAnxiety
      ? 'Spasme interkostal di sekitar sangkar dada yang memicu sensasi dada begah atau sesak saat stres'
      : 'Terbentuknya titik picu nyeri (trigger point) yang memancarkan sensasi ngilu/kebas ke area ekstremitas',
  ];

  const recommendations: AgentProposal['recommendations'] = [
    {
      title: isGerdOrAnxiety
        ? 'Totok Saraf Titik Diafragma & Saraf Otonom Dada'
        : isLumbar
        ? 'Totok Saraf Titik Lumbo-Sakral & Dekompresi Gluteal'
        : 'Totok Saraf Titik Suboksipital & Rilis Skapula',
      details: isGerdOrAnxiety
        ? 'Penguraian titik ketegangan di ulu hati, tulang dada tengah, dan jalur saraf pencernaan di klinik.'
        : isLumbar
        ? 'Penguraian simpul saraf di area paravertebral L4-L5, foramen sakralis, dan titik jalur saraf ischiadicus di klinik.'
        : 'Pelepasan kompresi faset servikal atas dan stimulasi titik pembuluh leher lateral di klinik.',
      evidence_tier: 'Tier B',
    },
    {
      title: isGerdOrAnxiety
        ? 'Relaksasi Napas Perut Mandiri'
        : 'Peregangan Aman di Rumah (Nerve Flossing)',
      details: isGerdOrAnxiety
        ? 'Latihan napas perut santai 5-10 menit di ranjang sebelum tidur untuk melemaskan diafragma lambung.'
        : 'Latihan dekompresi mandiri tanpa gerakan sentakan: lutut ke dada bergantian (knee-to-chest) 3 x 20 detik saat bangun tidur.',
      evidence_tier: 'Tier A',
    },
  ];

  if (process.env.GEMINI_API_KEY) {
    try {
      const res = await callGeminiJSON({
        prompt: `Analisa Somatik & Totok Saraf:
Keluhan: ${ctx.complaint_category || '-'} (${ctx.duration || '-'})
Peta Nyeri: ${JSON.stringify(ctx.somatic_pain_map || {})}
Palpasi/Vitals Praktisi: ${JSON.stringify(ctx.practitioner_vitals_json || {})}
Data Intake 6-Dimensi: ${JSON.stringify(ctx.clinical_intake || {})}
PERINGATAN: Rekomendasi HARUS spesifik terhadap keluhan pasien. Jika keluhan pasien berkaitan dengan lambung/GERD/cemas, fokuskan pada relaksasi diafragma, ulu hati, dada, dan saraf otonom (BUKAN dekompresi pinggang/faset).
Keluarkan JSON: { findings: string[], recommendations: [{ title, details, evidence_tier: "Tier A"|"Tier B"|"Tier C" }] }`,
        systemInstruction: 'Anda adalah Agen 3 Spesialis Biomekanik & Strategi Totok Saraf di Ruang Pulih Makassar.',
        tier: 'flash',
        schema: SomaticAgentOutputSchema,
        endpoint: 'agent3-somatic',
        agentName: 'Agent-3-Somatic',
      });
      return {
        agent_id: 'agent3-somatic',
        domain: 'Somatik & Totok Saraf',
        findings: res.data.findings.length > 0 ? res.data.findings : findings,
        recommendations:
          res.data.recommendations.length > 0
            ? res.data.recommendations.map((r) => ({
                title: r.title,
                details: r.details,
                evidence_tier: (r.evidence_tier as 'Tier A' | 'Tier B' | 'Tier C') || 'Tier B',
              }))
            : recommendations,
      };
    } catch {
      // Fallback to deterministic recommendations
    }
  }

  return {
    agent_id: 'agent3-somatic',
    domain: 'Somatik & Totok Saraf',
    findings,
    recommendations,
  };
}
