import type { AgentProposal } from './types';
import type { PatientContext } from './agent0-gatekeeper';

/**
 * Agent 2: Mind-Body & Psychoneuroimmunology (PNI) Specialist
 * Deterministic expert proposals specific to patient stress & complaints.
 */
export async function runAgent2MindBody(ctx: PatientContext): Promise<AgentProposal> {
  const autonomic = (ctx.autonomic_mindbody_json || {}) as Record<string, unknown>;
  const stress = typeof autonomic.stress_level === 'number' ? autonomic.stress_level : 6;
  const cat = (ctx.complaint_category || '').toLowerCase();
  const isGerdOrAnxiety = cat.includes('gerd') || cat.includes('cemas') || cat.includes('lambung');

  const findings: string[] = [
    `Dominasi saraf simpatis (fight-or-flight) terdeteksi pada skala stres ${stress}/10, memicu vasokonstriksi pembuluh darah dan ketegangan diafragma`,
    isGerdOrAnxiety
      ? 'Penurunan stimulasi saraf vagus melemahkan kemampuan alami sfingter esofagus bawah untuk menutup sempurna'
      : 'Penurunan stimulasi saraf vagus melemahkan kemampuan alami tubuh untuk relaksasi dan regenerasi jaringan saraf',
  ];

  const recommendations: AgentProposal['recommendations'] = [
    {
      title: 'Latihan Pernapasan Diafragma 4-7-8',
      details: 'Tarik napas melalui hidung 4 detik, tahan 7 detik, hembuskan perlahan melalui bibir 8 detik. Lakukan 4 siklus sebelum tidur untuk merangsang tonus saraf penenang.',
      evidence_tier: 'Tier A',
    },
    {
      title: 'Protokol De-eskalasi Ketegangan Somatik',
      details: 'Teknik grounding dan relaksasi otot progresif saat merasakan dada sesak atau pikiran was-was untuk memutus umpan balik nyeri-stres.',
      evidence_tier: 'Tier B',
    },
  ];

  return {
    agent_id: 'agent2-mindbody',
    domain: 'Mind-Body & Saraf Otonom',
    findings,
    recommendations,
  };
}
