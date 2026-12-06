import type { ClinicalConsensusOutput, SafetyAuditItem } from './types';
import { runAgent0Gatekeeper, type PatientContext } from './agent0-gatekeeper';
import { runCouncilEngine } from '@/lib/ai/council-engine';

export interface OrchestratorOptions {
  confidence_score?: number;
  model_name?: string;
  max_loops?: number;
  total_budget_ms?: number;
}

/**
 * Master Clinical Orchestrator — Single-Pass Dewan Pakar AI V2
 * 1. Agent 0 (Gatekeeper): Deterministic <1ms Red-Flag check & ATM timeline.
 *    Short-circuits immediately on RUJUK_MEDIS (0 Gemini calls).
 * 2. Single-Pass Dewan Pakar AI V2 (`runCouncilEngine`):
 *    - Deterministic local matching of 4 clinical reference pillars + drug interaction matrix (<10ms).
 *    - Followed by ONLY 1 single Gemini Flash call within the caller's hard time budget.
 *    - Zero sequential legacy Agent 1-6 LLM calls.
 */
export async function runClinicalOrchestrator(
  ctx: PatientContext,
  options: OrchestratorOptions = {}
): Promise<ClinicalConsensusOutput> {
  const startedAt = Date.now();
  const initialConfidence = options.confidence_score || 88;

  // 1. AGENT 0: DETERMINISTIC GATEKEEPER & RED FLAG CHECK (<1ms)
  const gatekeeperResult = await runAgent0Gatekeeper(ctx);

  if (gatekeeperResult.red_flag) {
    // SHORT-CIRCUIT: 0 Gemini calls! Build grounded emergency V2 payload deterministically.
    const emergencyCouncil = await runCouncilEngine(
      { ...ctx, has_red_flag: true },
      { skipGemini: true }
    );
    emergencyCouncil.council_v2.practitioner_protocol.red_flag_alert = {
      has_red_flag: true,
      urgency_level: 'RUJUK_MEDIS',
      findings: Array.from(
        new Set([
          ...emergencyCouncil.council_v2.practitioner_protocol.red_flag_alert.findings,
          gatekeeperResult.emergency_action || 'Red Flag terdeteksi.',
        ])
      ),
      action:
        gatekeeperResult.emergency_action ||
        emergencyCouncil.council_v2.practitioner_protocol.red_flag_alert.action,
    };

    return {
      status: 'DRAFT_REVIEW',
      red_flag_detected: true,
      red_flag_action: gatekeeperResult.emergency_action,
      confidence_score: initialConfidence,
      domain_scores: {
        nervous_autonomic: 20,
        metabolic_gut: 20,
        recovery_sleep: 20,
        emotional_stress: 20,
      },
      root_cause_matrix: gatekeeperResult.atm_timeline,
      safety_audit: [
        {
          item: 'Pemeriksaan Kegawatdaruratan',
          traffic_light: 'RED',
          reason: gatekeeperResult.emergency_action || 'Red Flag terdeteksi.',
        },
      ],
      protocol_phases: [],
      practitioner_summary: `PERINGATAN: Red Flag terdeteksi. ${gatekeeperResult.emergency_action}`,
      patient_friendly_summary:
        'Mohon perhatian: Berdasarkan data gejala Anda, ada indikasi kondisi yang memerlukan pemeriksaan medis darurat terlebih dahulu sebelum menjalani terapi totok saraf. Harap segera periksakan diri ke IGD terdekat.',
      council_v2: emergencyCouncil.council_v2,
      meta: {
        loops_executed: 0,
        model_used: 'agent0-gatekeeper-emergency',
        total_cost_idr: 0,
        generation_source: 'LOCAL_FALLBACK',
        source: 'grounded_fallback',
        fallback_reason: 'Emergency Red-Flag Short-Circuit',
        elapsed_ms: Date.now() - startedAt,
      },
    };
  }

  // 2. SINGLE-PASS DEWAN PAKAR AI V2 (Deterministic 4-Pillar Match + 1 Single Gemini Call)
  const synthesis = await runCouncilEngine(ctx, {
    totalBudgetMs: options.total_budget_ms,
  });

  // Derive deterministic traffic-light safety_audit directly from Council V2 drug interaction matrix
  const safetyAudits: SafetyAuditItem[] =
    synthesis.council_v2.practitioner_protocol.drug_interaction_check.alerts.map((alert) => ({
      item: alert.medication || 'Audit Keamanan Terapi',
      traffic_light:
        alert.risk_level === 'KONTRAINDIKASI'
          ? 'RED'
          : alert.risk_level === 'PERHATIAN'
          ? 'YELLOW'
          : 'GREEN',
      reason: `${alert.herbal_guidance} ${alert.therapy_precaution}`.trim(),
    }));

  return {
    status: 'DRAFT_REVIEW',
    red_flag_detected: synthesis.council_v2.practitioner_protocol.red_flag_alert.has_red_flag,
    red_flag_action: synthesis.council_v2.practitioner_protocol.red_flag_alert.has_red_flag
      ? synthesis.council_v2.practitioner_protocol.red_flag_alert.action
      : null,
    confidence_score: initialConfidence,
    domain_scores: synthesis.domain_scores,
    root_cause_matrix: gatekeeperResult.atm_timeline,
    safety_audit: safetyAudits,
    protocol_phases: synthesis.protocol_phases,
    practitioner_summary: synthesis.practitioner_summary,
    patient_friendly_summary: synthesis.patient_friendly_summary,
    patient_guide: synthesis.patient_guide,
    council_v2: synthesis.council_v2,
    meta: {
      loops_executed: 1,
      model_used: synthesis.model_used,
      total_cost_idr: 0,
      generation_source: synthesis.generation_source,
      source: synthesis.source,
      fallback_reason: synthesis.fallback_reason || null,
      elapsed_ms: Date.now() - startedAt,
    },
  };
}
