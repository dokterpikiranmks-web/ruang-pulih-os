import type { AgentProposal } from './types';
import type { PatientContext } from './agent0-gatekeeper';

/**
 * Agent 4: Nutrition & Indonesian Phytotherapy Architect
 * Formulates evidence-based anti-inflammatory nutrition utilizing local Indonesian functional foods.
 */
export async function runAgent4Nutrition(ctx: PatientContext): Promise<AgentProposal> {
  const cat = (ctx.complaint_category || '').toLowerCase();
  const isDigestive = cat.includes('gerd') || cat.includes('lambung') || cat.includes('maag') || cat.includes('begah');

  const findings: string[] = [
    isDigestive
      ? 'Pola konsumsi makanan pedas, berlemak minyak jelantah, kopi, atau makan terburu-buru mengikis lapisan mukosa lambung dan memicu asam lambung naik'
      : 'Pola konsumsi makanan tinggi gluten rafinasi, minyak gorengan berulang, atau gula pasir memicu kaskade sitokin pro-inflamasi yang memperlambat resolusi nyeri saraf',
    'Dukungan fitonutrien lokal diperlukan untuk menstabilkan membran sel dan menurunkan stres oksidatif saluran cerna/saraf',
  ];

  const recommendations: AgentProposal['recommendations'] = [
    {
      title: 'Dukungan Rimpang Kunyit & Asam Jawa Lembut',
      details: isDigestive
        ? 'Seduhan rimpang kunyit parut hangat (kurkuminoid) tanpa cabai/lada hitam berlebih untuk melapisi mukosa lambung dan meredakan peradangan sistemik.'
        : 'Rebusan rimpang kunyit dan temulawak hangat 1 gelas sehari sebagai modulator inflamasi alami.',
      evidence_tier: 'Tier A',
    },
    {
      title: 'Pola Pangan Anti-Inflamasi Lokal Nusantara',
      details: isDigestive
        ? 'Perbanyak asupan sayur bening daun kelor hangat, labu siam rebus, tempe kukus, dan ikan kuah bening segar khas Makassar (seperti cakalang/bolu).'
        : 'Perbanyak asupan sayur bening daun kelor (moringa), tempe kukus/rebus, dan ikan kembung/tongkol segar kaya asam lemak omega-3 alami Indonesia.',
      evidence_tier: 'Tier B',
    },
  ];

  return {
    agent_id: 'agent4-nutrition',
    domain: 'Nutrisi & Fitoterapi',
    findings,
    recommendations,
  };
}
