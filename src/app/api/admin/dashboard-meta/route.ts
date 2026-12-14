import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/**
 * Aggregates V3 encounter & AI completion status mapped back to legacy `patient_id`
 * so `/admin` badges ("Asesmen & AI Lengkap") accurately reflect V3 Dual-Clinic EMR progress.
 */
export async function GET() {
  try {
    const admin = createAdminClient();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const [tsPatientsRes, hpPatientsRes, tsEncRes, hpEncRes] = await Promise.all([
      (admin as any).from('ts_patients').select('id, legacy_patient_id'),
      (admin as any).from('hp_patients').select('id, legacy_patient_id'),
      (admin as any)
        .from('ts_encounters')
        .select('ts_patient_id, status, ai_protocol_json, ai_reasoning_json')
        .limit(500),
      (admin as any)
        .from('hp_encounters')
        .select('hp_patient_id, status, ai_script_protocol_json, ai_formulation_json')
        .limit(500),
    ]);

    const tsLegacyMap = new Map<string, string>();
    for (const p of tsPatientsRes?.data || []) {
      if (p.id && p.legacy_patient_id) tsLegacyMap.set(p.id, p.legacy_patient_id);
    }

    const hpLegacyMap = new Map<string, string>();
    for (const p of hpPatientsRes?.data || []) {
      if (p.id && p.legacy_patient_id) hpLegacyMap.set(p.id, p.legacy_patient_id);
    }

    const completedV3LegacyPatientIds = new Set<string>();
    const v3ProtocolDoneLegacyIds = new Set<string>();

    for (const enc of tsEncRes?.data || []) {
      const legacyId = tsLegacyMap.get(enc.ts_patient_id);
      if (!legacyId) continue;
      if (enc.ai_protocol_json?.practitioner_cockpit || enc.status === 'SIGNED_LOCKED') {
        v3ProtocolDoneLegacyIds.add(legacyId);
        completedV3LegacyPatientIds.add(legacyId);
      } else if (enc.ai_reasoning_json?.primary_hypothesis) {
        completedV3LegacyPatientIds.add(legacyId);
      }
    }

    for (const enc of hpEncRes?.data || []) {
      const legacyId = hpLegacyMap.get(enc.hp_patient_id);
      if (!legacyId) continue;
      if (enc.ai_script_protocol_json?.practitioner_cockpit || enc.status === 'SIGNED_LOCKED') {
        v3ProtocolDoneLegacyIds.add(legacyId);
        completedV3LegacyPatientIds.add(legacyId);
      } else if (enc.ai_formulation_json?.formulation_4p) {
        completedV3LegacyPatientIds.add(legacyId);
      }
    }

    return NextResponse.json({
      success: true,
      assessed_legacy_patient_ids: Array.from(completedV3LegacyPatientIds),
      protocol_done_legacy_patient_ids: Array.from(v3ProtocolDoneLegacyIds),
    });
  } catch (err) {
    console.warn('[Admin Dashboard Meta API] Non-fatal warning:', err);
    return NextResponse.json({
      success: true,
      assessed_legacy_patient_ids: [],
      protocol_done_legacy_patient_ids: [],
    });
  }
}
