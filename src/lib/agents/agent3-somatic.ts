import type { AgentProposal } from './types';
import type { PatientContext } from './agent0-gatekeeper';

/**
 * Agent 3: Somatic & Totok Saraf Strategist
 * Maps nerve compression pathways and clinical acupressure points specific to patient complaint.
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
      : 'Ketegangan otot difus dengan keterbatasan lingkup gerak sendi fungsional',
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

  return {
    agent_id: 'agent3-somatic',
    domain: 'Somatik & Totok Saraf',
    findings,
    recommendations,
  };
}
