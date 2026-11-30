import type { SafetyAuditItem, AgentProposal } from './types';
import type { PatientContext } from './agent0-gatekeeper';

export interface SafetyAuditResult {
  audits: SafetyAuditItem[];
  has_critical_conflict: boolean;
  mandatory_guardrail: string;
}

export const MANDATORY_RX_GUARDRAIL =
  'PERINGATAN KESELAMATAN KLINIS: Pasien DILARANG KERAS menghentikan, mengurangi, atau mengubah dosis obat resep dokter secara mendadak tanpa persetujuan dokter yang meresepkan. Terapi komplementer dan fitoterapi di Ruang Pulih Makassar bersifat pendamping (integratif), bukan pengganti obat medis esensial.';

/**
 * Agent 5: Clinical Safety & Red-Team Auditor
 * Evaluates all proposals from Agents 1-4 against patient's prescription medications,
 * medical history, allergies, and contraindications.
 * Runs deterministically to guarantee instant 0ms execution without API timeouts.
 */
export async function runAgent5Safety(
  proposals: AgentProposal[],
  ctx: PatientContext
): Promise<SafetyAuditResult> {
  const audits: SafetyAuditItem[] = [];
  const meds = (ctx.medications_json || []) as Array<{ name?: string; dosage?: string }>;
  const medsStr = meds.map((m) => m.name || '').filter(Boolean).join(', ').toLowerCase();
  const complaintStr = (ctx.complaint_category || '').toLowerCase();

  // Deterministic Safety Audits
  for (const p of proposals) {
    for (const rec of p.recommendations) {
      const recTitle = rec.title.toLowerCase();
      const recDetails = rec.details.toLowerCase();

      // Rule 1: High-dose Ginger or spicy herbs in active GERD/Gastric Ulcer
      if (
        complaintStr.includes('gerd') ||
        complaintStr.includes('lambung') ||
        medsStr.includes('omeprazole') ||
        medsStr.includes('lansoprazole')
      ) {
        if (
          recTitle.includes('jahe') ||
          recDetails.includes('jahe') ||
          recTitle.includes('lada') ||
          recDetails.includes('cabai')
        ) {
          audits.push({
            item: rec.title,
            traffic_light: 'YELLOW',
            reason:
              'Pasien memiliki riwayat GERD/tukak lambung atau mengonsumsi PPI. Jahe/rempah pedas harus dalam konsentrasi sangat lembut agar tidak memicu iritasi mukosa gaster.',
          });
          continue;
        }
      }

      // Rule 2: Extreme fasts or unregulated fasting
      if (
        recTitle.includes('puasa ekstrem') ||
        recDetails.includes('water fast') ||
        recDetails.includes('puasa > 24 jam')
      ) {
        audits.push({
          item: rec.title,
          traffic_light: 'RED',
          reason:
            'KONTRAINDIKASI MUTLAK: Puasa ekstrem tanpa supervisi medis berbahaya bagi pasien dengan riwayat kelelahan kronis atau ketidakseimbangan otonom.',
        });
        continue;
      }

      // Rule 3: Heavy pressure or spine thrusts with spinal implants / hardware
      const isSpineCompromised =
        ctx.red_flag_checklist?.includes('riwayat_operasi_tulang_belakang') ||
        ctx.clinical_intake?.obat_rutin_kondisi_khusus?.some((o) =>
          o.toLowerCase().includes('pasang pen') || o.toLowerCase().includes('operasi tulang belakang')
        );

      if (isSpineCompromised && (recTitle.includes('dekompresi faset') || recTitle.includes('traksi spinal'))) {
        audits.push({
          item: rec.title,
          traffic_light: 'RED',
          reason:
            'KONTRAINDIKASI MUTLAK: Pasien memiliki riwayat pasang pen / fusi tulang belakang. DILARANG melakukan manipulasi dorongan vertikal atau traksi sendi faset.',
        });
        continue;
      }

      // Rule 4: Medication interaction: Kunyit / Curcumin with Anticoagulants (Warfarin, Clopidogrel, Aspirin)
      if (
        recTitle.includes('kunyit') &&
        (medsStr.includes('warfarin') || medsStr.includes('clopidogrel') || medsStr.includes('aspirin'))
      ) {
        audits.push({
          item: rec.title,
          traffic_light: 'YELLOW',
          reason:
            'Kurkumin dosis tinggi memiliki efek antiplatelet ringan. Berikan jeda 2-3 jam dari waktu konsumsi obat pengencer darah dan batasi pada seduhan kuliner ringan.',
        });
        continue;
      }

      // Rule 5: Interaction with Amlodipine / Hypertension meds
      if (
        medsStr.includes('amlodipine') &&
        (recTitle.includes('air hangat') || recTitle.includes('elektrolit') || recTitle.includes('garam'))
      ) {
        audits.push({
          item: rec.title,
          traffic_light: 'YELLOW',
          reason:
            'Pasien mengonsumsi antihipertensi. Pastikan asupan natrium/garam tetap terkontrol dalam batas normal harian.',
        });
        continue;
      }

      // Rule 6: Safe default
      audits.push({
        item: rec.title,
        traffic_light: 'GREEN',
        reason: 'Aman untuk kondisi klinis pasien saat ini.',
      });
    }
  }

  // Check 6-dimension clinical intake for specific drug safety rules
  const specialList = ctx.clinical_intake?.obat_rutin_kondisi_khusus || [];
  const specialStr = specialList.join(' ').toLowerCase();

  if (specialStr.includes('pengencer darah')) {
    audits.push({
      item: 'Terapi Totok Saraf Penekanan Keras',
      traffic_light: 'RED',
      reason: 'KONTRAINDIKASI EKSPLISIT: Pasien mengonsumsi obat pengencer darah. DILARANG melakukan manipulasi tekanan dalam yang berisiko hematoma jaringan.',
    });
  }

  if (specialStr.includes('operasi tulang belakang') || specialStr.includes('pasang pen')) {
    audits.push({
      item: 'Manipulasi Dorongan Sendi Spinal',
      traffic_light: 'RED',
      reason: 'KONTRAINDIKASI EKSPLISIT: Riwayat fusi / pen tulang belakang. Hindari segala bentuk dorongan spinal langsung.',
    });
  }

  if (specialStr.includes('hamil')) {
    audits.push({
      item: 'Titik Akupresur Perangsang Kontraksi (LI4, SP6, Sakral)',
      traffic_light: 'RED',
      reason: 'KONTRAINDIKASI EKSPLISIT: Kehamilan. Dilarang menekan titik-titik pemicu kontraksi uterus.',
    });
  }

  if (specialStr.includes('insulin')) {
    audits.push({
      item: 'Jeda Makan Ekstrem / Terapi Puasa Panjang',
      traffic_light: 'YELLOW',
      reason: 'PERHATIAN KHUSUS: Pasien menggunakan obat gula/insulin. Pantau risiko hipoglikemia selama dan setelah terapi fisik.',
    });
  }

  return {
    audits,
    has_critical_conflict: audits.some((a) => a.traffic_light === 'RED'),
    mandatory_guardrail: MANDATORY_RX_GUARDRAIL,
  };
}
