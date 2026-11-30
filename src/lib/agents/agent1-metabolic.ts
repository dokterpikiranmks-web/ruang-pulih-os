import type { AgentProposal } from './types';
import type { PatientContext } from './agent0-gatekeeper';

/**
 * Agent 1: Functional & Metabolic Analyst
 * Deterministic expert proposals specific to complaint category.
 * Bypasses redundant LLM latency so Master Agent 6 can synthesize full context in seconds.
 */
export async function runAgent1Metabolic(ctx: PatientContext): Promise<AgentProposal> {
  const cat = (ctx.complaint_category || '').toLowerCase();
  const notes = (ctx.practitioner_notes || '').toLowerCase();
  const ciPemicu = (ctx.clinical_intake?.pemicu_keluhan || []).join(' ').toLowerCase();
  const allText = `${cat} ${notes} ${ciPemicu}`;

  const isDigestiveIssue =
    allText.includes('gerd') ||
    allText.includes('lambung') ||
    allText.includes('begah') ||
    allText.includes('asam lambung') ||
    allText.includes('cemas') ||
    allText.includes('maag');

  const findings: string[] = [
    isDigestiveIssue
      ? 'Indikasi gangguan motilitas lambung akibat disregulasi sumbu usus-otak (gut-brain axis) dan ketegangan otonom'
      : 'Potensi penumpukan metabolit inflamasi lokal akibat penurunan mikrosirkulasi di area keluhan',
    'Penurunan kualitas tidur dan ritme makan mempengaruhi proses pemulihan seluler dan modulasi hormon melatonin-kortisol',
  ];

  const recommendations: AgentProposal['recommendations'] = [
    {
      title: 'Regulasi Ritme Sirkadian Jam Makan',
      details: isDigestiveIssue
        ? 'Hentikan asupan makanan berat minimal 3 jam sebelum tidur malam untuk meringankan beban kerja motilitas lambung dan mencegah asam naik.'
        : 'Hentikan asupan makanan berat minimal 3 jam sebelum tidur malam untuk mendukung regenerasi seluler.',
      evidence_tier: 'Tier A',
    },
    {
      title: 'Hidrasi Elektrolit Hangat Pagi Hari',
      details: isDigestiveIssue
        ? 'Konsumsi 1 gelas air putih hangat secara perlahan saat bangun tidur untuk menetralkan cairan lambung dan membangunkan peristaltik usus.'
        : 'Konsumsi air hangat dengan sedikit garam mineral alami di pagi hari untuk mendukung fungsi membran seluler dan hidrasi bantalan sendi.',
      evidence_tier: 'Tier B',
    },
  ];

  return {
    agent_id: 'agent1-metabolic',
    domain: 'Metabolik & Usus',
    findings,
    recommendations,
  };
}
