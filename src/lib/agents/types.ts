import { z } from 'zod';
import type { CouncilV2Payload } from '@/lib/ai/council-engine';

export type TrafficLight = 'GREEN' | 'YELLOW' | 'RED';
export type EvidenceTier = 'Tier A' | 'Tier B' | 'Tier C';

export const DomainScoresSchema = z.object({
  nervous_autonomic: z.number().min(0).max(100),
  metabolic_gut: z.number().min(0).max(100),
  recovery_sleep: z.number().min(0).max(100),
  emotional_stress: z.number().min(0).max(100),
});
export type DomainScores = z.infer<typeof DomainScoresSchema>;

export const RootCauseMatrixSchema = z.object({
  antecedents: z.array(z.string()),
  triggers: z.array(z.string()),
  mediators: z.array(z.string()),
});
export type RootCauseMatrix = z.infer<typeof RootCauseMatrixSchema>;

export const SafetyAuditItemSchema = z.object({
  item: z.string(),
  traffic_light: z.enum(['GREEN', 'YELLOW', 'RED']),
  reason: z.string(),
});
export type SafetyAuditItem = z.infer<typeof SafetyAuditItemSchema>;

export const ProtocolPhaseSchema = z.object({
  phase: z.number().int().positive(),
  title: z.string(),
  clinic_therapy: z.string(),
  home_care: z.array(z.string()),
  evidence_tier: z.enum(['Tier A', 'Tier B', 'Tier C']).optional().default('Tier A'),
});
export type ProtocolPhase = z.infer<typeof ProtocolPhaseSchema>;

// ============================================================================
// 6-PART SYSTEMATIC PATIENT GUIDE SCHEMA (Layman, Complaint-Specific, Practical)
// ============================================================================
export const RutinitasWaktuSchema = z.object({
  waktu: z.string(),
  aksi: z.array(z.string()),
});
export type RutinitasWaktu = z.infer<typeof RutinitasWaktuSchema>;

export const PanduanMakanMinumSchema = z.object({
  dianjurkan: z.array(z.string()),
  pantangan_sementara: z.array(z.string()),
});
export type PanduanMakanMinum = z.infer<typeof PanduanMakanMinumSchema>;

export const LangkahPraktisRumahSchema = z.object({
  nama_latihan: z.string(),
  tujuan_singkat: z.string(),
  frekuensi: z.string(),
  langkah_step_by_step: z.array(z.string()),
});
export type LangkahPraktisRumah = z.infer<typeof LangkahPraktisRumahSchema>;

export const Peta3TahapItemSchema = z.object({
  tahap: z.number().int().positive(),
  judul: z.string(),
  yang_dilakukan_di_klinik: z.string(),
  fokus_di_rumah: z.string(),
  tanda_kemajuan_yang_diharapkan: z.string(),
});
export type Peta3TahapItem = z.infer<typeof Peta3TahapItemSchema>;

export const PatientGuideSchema = z.object({
  apa_yang_terjadi: z.string(),
  rutinitas_harian: z.array(RutinitasWaktuSchema),
  panduan_makan_minum: PanduanMakanMinumSchema,
  langkah_praktis_rumah: z.array(LangkahPraktisRumahSchema),
  panduan_saat_kambuh: z.array(z.string()),
  peta_3_tahap: z.array(Peta3TahapItemSchema),
});
export type PatientGuide = z.infer<typeof PatientGuideSchema>;

// Full Consensus Output from Agent 6 & Orchestrator
export const ClinicalConsensusOutputSchema = z.object({
  status: z.enum(['DRAFT_REVIEW', 'PUBLISHED']).default('DRAFT_REVIEW'),
  red_flag_detected: z.boolean(),
  red_flag_action: z.string().nullable(),
  confidence_score: z.number().min(0).max(100),
  domain_scores: DomainScoresSchema,
  root_cause_matrix: RootCauseMatrixSchema,
  safety_audit: z.array(SafetyAuditItemSchema),
  protocol_phases: z.array(ProtocolPhaseSchema),
  practitioner_summary: z.string(),
  patient_friendly_summary: z.string(),
  patient_guide: PatientGuideSchema.optional(),
  council_v2: z.custom<CouncilV2Payload>().optional(),
  meta: z.object({
    loops_executed: z.number().int().default(1),
    model_used: z.string(),
    total_cost_idr: z.number(),
    generation_source: z.enum(['GEMINI_LIVE', 'LOCAL_FALLBACK']).default('LOCAL_FALLBACK'),
    source: z.enum(['gemini_live', 'grounded_fallback']).optional(),
    fallback_reason: z.string().optional().nullable(),
    elapsed_ms: z.number().optional(),
  }),
});
export type ClinicalConsensusOutput = z.infer<typeof ClinicalConsensusOutputSchema>;

// Agent 0 Gatekeeper Types
export interface GatekeeperResult {
  red_flag: boolean;
  emergency_action: string | null;
  atm_timeline: RootCauseMatrix;
  functional_matrix: Record<string, unknown>;
}

// Inter-agent message structure
export interface AgentProposal {
  agent_id: string;
  domain: string;
  findings: string[];
  recommendations: Array<{
    title: string;
    details: string;
    evidence_tier: EvidenceTier;
  }>;
}
