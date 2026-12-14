import type { ClinicDomain } from '@/types/database';
import { formatWITADateTime } from '@/lib/utils/timezone';
import { humanizeMedicalJargonId } from '@/lib/ai/v3/plain-language';

function sanitizePatientFacingText(text: unknown): string {
  if (typeof text !== 'string') return '';
  return humanizeMedicalJargonId(text, { stripPointCodes: true })
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\b(dokter|kedokteran|diagnosa|mendiagnosa)\b/gi, (m) =>
      m.toLowerCase().startsWith('dok') ? 'praktisi' : 'pemetaan keluhan'
    )
    .replace(/\bsembuh\s+(100%|total|totalitas|permanen|instan|pasti)\b/gi, 'pemulihan bertahap')
    .replace(/\bpasti\s+sembuh\b/gi, 'membantu pemulihan')
    .replace(/\bdijamin\s+sembuh\b/gi, 'membantu pemulihan')
    .trim();
}

export interface PostSessionWaSummaryResult {
  message: string;
}

/**
 * Builds a plain-language, Fonnte-Free-safe (ZERO https:// URLs) post-session summary
 * sent via WhatsApp immediately after practitioner signs & closes an encounter in V3 EMR.
 */
export function buildPostSessionWaSummary(params: {
  domain: ClinicDomain;
  fullName: string;
  visitNumber: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  encounter: Record<string, any>;
}): PostSessionWaSummaryResult {
  const cleanName = (params.fullName || 'Bapak/Ibu').trim();
  const isHipno = params.domain === 'hipnoterapi';
  const enc = params.encounter || {};

  if (isHipno) {
    const treasure = enc.ai_script_protocol_json?.patient_treasure_map || null;
    const pre =
      typeof enc.client_intake_json?.suds_pre === 'number'
        ? enc.client_intake_json.suds_pre
        : null;
    const post = typeof enc.suds_post === 'number' ? enc.suds_post : null;
    const anchor = sanitizePatientFacingText(enc.anchor_cue_established || '');
    const customWaSummary = sanitizePatientFacingText(treasure?.wa_summary_text || '');

    const scoreLine =
      pre !== null && post !== null
        ? `\n*Evaluasi Ketegangan (SUDS):* ${pre}/10 turun menjadi ${post}/10`
        : post !== null
        ? `\n*Skala Ketegangan Pasca Sesi:* ${post}/10`
        : '';

    const anchorLine = anchor ? `\n*Kalimat Jangkar (Anchor):* "${anchor}"` : '';

    const selfHypno = sanitizePatientFacingText(treasure?.self_hypnosis_5_min_guide || '');
    const steps: string[] = [];
    if (Array.isArray(treasure?.emergency_90_sec_protocol)) {
      for (const s of treasure.emergency_90_sec_protocol.slice(0, 3)) {
        const clean = sanitizePatientFacingText(s);
        if (clean) steps.push(`- ${clean}`);
      }
    }

    const guidanceBlock =
      customWaSummary ||
      [
        selfHypno ? `*Latihan Mandiri 5 Menit/Hari:*\n${selfHypno}` : '',
        steps.length > 0 ? `*Jurus Tenang 90 Detik Saat Pikiran Penuh:*\n${steps.join('\n')}` : '',
      ]
        .filter(Boolean)
        .join('\n\n') ||
      `- Lakukan napas tenang 4 detik masuk, 6 detik keluar sebelum tidur.\n- Hindari kafein setelah sore hari dan beri jeda layar HP 30 menit sebelum istirahat.`;

    const raw = `Alhamdulillah, sesi *Konseling & Hipnoterapi Klinis* (Kunjungan ke-${params.visitNumber}) untuk Bapak/Ibu *${cleanName}* telah selesai dengan baik.${scoreLine}${anchorLine}

*Panduan Pemulihan Pikiran & Tubuh di Rumah:*
${guidanceBlock}

*Catatan Penting:*
Tetap lanjutkan obat atau arahan medis rutin Anda bila ada, tanpa menghentikan mendadak.

Jika ingin bertanya atau menjadwalkan sesi lanjutan, cukup balas pesan WhatsApp ini ya. Semoga hati semakin tenang dan tidur makin nyenyak!`;

    return { message: sanitizePatientFacingText(raw) };
  }

  // Totok Saraf
  const treasure = enc.ai_protocol_json?.patient_treasure_map || null;
  const pre =
    typeof enc.subjective_json?.vas_score === 'number' ? enc.subjective_json.vas_score : null;
  const post = typeof enc.post_session_vas === 'number' ? enc.post_session_vas : null;
  const customWaSummary = sanitizePatientFacingText(treasure?.wa_summary_text || '');

  const scoreLine =
    pre !== null && post !== null
      ? `\n*Evaluasi Nyeri (VAS):* ${pre}/10 membaik menjadi ${post}/10`
      : post !== null
      ? `\n*Skala Nyeri Pasca Sesi:* ${post}/10`
      : '';

  const movements: string[] = [];
  if (Array.isArray(treasure?.daily_precision_rituals?.corrective_movements)) {
    for (const mv of treasure.daily_precision_rituals.corrective_movements.slice(0, 2)) {
      const mName = sanitizePatientFacingText(mv?.name || '');
      const mDosage = sanitizePatientFacingText(mv?.dosage || '');
      if (mName) movements.push(`- ${mName}${mDosage ? ` (${mDosage})` : ''}`);
    }
  }
  const herbalName = sanitizePatientFacingText(
    treasure?.daily_precision_rituals?.herbal_nusantara?.name || ''
  );
  const herbalRecipe = sanitizePatientFacingText(
    treasure?.daily_precision_rituals?.herbal_nusantara?.exact_recipe || ''
  );
  const herbalGap = sanitizePatientFacingText(
    treasure?.daily_precision_rituals?.herbal_nusantara?.timing_and_drug_gap || ''
  );

  const builtSteps = [
    movements.length > 0 ? `*Gerakan Ringan di Rumah:*\n${movements.join('\n')}` : '',
    herbalName
      ? `*Seduhan Alami Pendamping:*\n${herbalName}${herbalRecipe ? ` — ${herbalRecipe}` : ''}${herbalGap ? ` (${herbalGap})` : ''}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const guidanceBlock =
    customWaSummary ||
    builtSteps ||
    `- Minum air putih hangat secukupnya dan istirahatkan area yang diterapi malam ini.\n- Bila terasa pegal ringan 1–2 hari pertama, itu respon adaptasi otot yang normal.`;

  const raw = `Alhamdulillah, sesi *Totok Saraf & Terapi Pemulihan* (Kunjungan ke-${params.visitNumber}) untuk Bapak/Ibu *${cleanName}* telah selesai.${scoreLine}

*Ringkasan Panduan Pemulihan di Rumah:*
${guidanceBlock}

*Catatan Penting:*
Terapi bersifat komplementer pendamping. Tetap konsumsi obat rutin sesuai anjuran tenaga medis yang meresepkan dan jangan dihentikan mendadak.

Jika ada keluhan tambahan atau ingin atur jadwal kontrol berikutnya, cukup balas pesan WhatsApp ini. Semoga tubuh semakin nyaman dan lekas pulih!`;

  return { message: sanitizePatientFacingText(raw) };
}

/**
 * Strictly maps a SIGNED_LOCKED V3 encounter into a patient-safe portal payload.
 * NEVER exposes practitioner_cockpit, full_cht_script, ai_reasoning_json, ai_formulation_json,
 * palpation_note, or psychiatric_meds_notes.
 */
export function mapV3EncounterToPortalData(params: {
  domain: ClinicDomain;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  encounter: Record<string, any>;
  firstBaselineScore?: number | null;
}) {
  const { domain, encounter, firstBaselineScore } = params;
  const isHipno = domain === 'hipnoterapi';
  const visitNumber = Number(encounter.visit_number || 1);
  const publishedAt =
    encounter.published_to_portal_at || encounter.signed_at || encounter.updated_at || encounter.encounter_date;

  if (isHipno) {
    const treasure = encounter.ai_script_protocol_json?.patient_treasure_map || null;
    const preScore =
      typeof encounter.client_intake_json?.suds_pre === 'number'
        ? encounter.client_intake_json.suds_pre
        : null;
    const postScore = typeof encounter.suds_post === 'number' ? encounter.suds_post : null;

    const phases = Array.isArray(treasure?.recovery_phases_21_days)
      ? treasure.recovery_phases_21_days.map(
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (p: any, idx: number) => ({
            phase: idx + 1,
            title: sanitizePatientFacingText(`${p.phase_label || `Tahap ${idx + 1}`} (${p.days_range || ''})`),
            clinic_therapy: sanitizePatientFacingText(p.objective || ''),
            home_care: [
              sanitizePatientFacingText(p.expected_inner_shift || ''),
              sanitizePatientFacingText(p.milestone_check || ''),
            ].filter(Boolean),
          })
        )
      : [];

    const dailyRoutines = [
      treasure?.self_hypnosis_5_min_guide
        ? {
            waktu: 'Latihan Tenang 5 Menit / Hari',
            aksi: [sanitizePatientFacingText(treasure.self_hypnosis_5_min_guide)],
          }
        : null,
      Array.isArray(treasure?.personal_affirmation_card) && treasure.personal_affirmation_card.length > 0
        ? {
            waktu: 'Kalimat Penguat Hati Harian',
            aksi: treasure.personal_affirmation_card.map(sanitizePatientFacingText).filter(Boolean),
          }
        : null,
    ].filter(Boolean);

    const steps90 = Array.isArray(treasure?.emergency_90_sec_protocol)
      ? treasure.emergency_90_sec_protocol.map(sanitizePatientFacingText).filter(Boolean)
      : [];

    const compassList = Array.isArray(treasure?.emergency_compass)
      ? treasure.emergency_compass.map(
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (c: any) =>
            `${sanitizePatientFacingText(c.trigger_if || 'Saat cemas muncul')}: ${sanitizePatientFacingText(c.action_do || '')}`
        )
      : [];

    const summaryText =
      sanitizePatientFacingText(treasure?.aha_mirror_letter || '') ||
      'Pikiran dan sistem saraf Anda sedang berlatih masuk ke pola tenang secara sadar dan nyaman.';

    return {
      status: 'PUBLISHED',
      source_version: 'V3',
      clinic_domain: 'hipnoterapi',
      visit_number: visitNumber,
      encounter_date_formatted: encounter.encounter_date
        ? formatWITADateTime(encounter.encounter_date)
        : null,
      anchor_cue: sanitizePatientFacingText(encounter.anchor_cue_established || '') || null,
      score_summary: {
        metric_label: 'Skor Ketegangan (SUDS)',
        first_baseline: firstBaselineScore ?? preScore,
        pre: preScore,
        post: postScore,
      },
      domain_scores: {
        nervous_autonomic: 70,
        metabolic_gut: 72,
        recovery_sleep: 68,
        emotional_stress: postScore !== null ? Math.max(20, 100 - postScore * 8) : 65,
      },
      protocol_phases: phases,
      patient_guide: {
        apa_yang_terjadi: summaryText,
        rutinitas_harian: dailyRoutines,
        panduan_makan_minum: {
          dianjurkan: [
            'Air mineral cukup sepanjang hari & makanan hangat bergizi seimbang.',
            'Teh chamomile atau air jahe hangat di sore hari (bila lambung nyaman).',
          ],
          pantangan_sementara: [
            'Kurangi kopi / kafein berlebih terutama di atas pukul 15.00 WITA.',
            'Hindari menatap layar ponsel atau berita yang memicu cemas menjelang tidur.',
          ],
        },
        langkah_praktis_rumah:
          steps90.length > 0
            ? [
                {
                  nama_latihan: 'Protokol Tenang 90 Detik Saat Pikiran Penuh',
                  tujuan_singkat: 'Menurunkan respons stres mendadak secara sadar penuh.',
                  frekuensi: 'Kapan pun dibutuhkan + pagi/malam',
                  langkah_step_by_step: steps90,
                },
              ]
            : [],
        panduan_saat_kambuh: compassList,
        peta_3_tahap: Array.isArray(treasure?.recovery_phases_21_days)
          ? treasure.recovery_phases_21_days.map(
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              (p: any, idx: number) => ({
                tahap: idx + 1,
                judul: sanitizePatientFacingText(`${p.phase_label || `Tahap ${idx + 1}`} (${p.days_range || ''})`),
                yang_dilakukan_di_klinik: sanitizePatientFacingText(p.objective || ''),
                fokus_di_rumah: sanitizePatientFacingText(p.expected_inner_shift || ''),
                tanda_kemajuan_yang_diharapkan: sanitizePatientFacingText(p.milestone_check || ''),
              })
            )
          : [],
      },
      safety_audit: [
        {
          item: 'Terapi Pendamping Sadar Penuh',
          traffic_light: 'GREEN',
          reason:
            'Latihan relaksasi mandiri aman dilakukan setiap hari dalam keadaan sadar penuh. Tetap lanjutkan obat atau konseling medis bila sedang berjalan.',
        },
      ],
      summary: summaryText,
      published_at: publishedAt,
    };
  }

  // Totok Saraf V3 mapping
  const treasure = encounter.ai_protocol_json?.patient_treasure_map || null;
  const preScore =
    typeof encounter.subjective_json?.vas_score === 'number'
      ? encounter.subjective_json.vas_score
      : null;
  const postScore =
    typeof encounter.post_session_vas === 'number' ? encounter.post_session_vas : null;

  const movements = Array.isArray(treasure?.daily_precision_rituals?.corrective_movements)
    ? treasure.daily_precision_rituals.corrective_movements
    : [];
  const herbal = treasure?.daily_precision_rituals?.herbal_nusantara || null;
  const meals = treasure?.daily_precision_rituals?.makassar_meal_plan || null;

  const routines = [];
  if (meals?.pagi) {
    routines.push({
      waktu: 'Pagi Hari',
      aksi: [sanitizePatientFacingText(meals.pagi), meals.hidrasi ? sanitizePatientFacingText(meals.hidrasi) : ''].filter(Boolean),
    });
  }
  if (meals?.siang) {
    routines.push({
      waktu: 'Siang Hari',
      aksi: [sanitizePatientFacingText(meals.siang)].filter(Boolean),
    });
  }
  if (meals?.malam) {
    routines.push({
      waktu: 'Sore & Malam Hari',
      aksi: [
        sanitizePatientFacingText(meals.malam),
        herbal?.name
          ? sanitizePatientFacingText(
              `Seduhan Pendamping (${herbal.name}): ${herbal.exact_recipe || ''} — ${herbal.timing_and_drug_gap || ''}`
            )
          : '',
      ].filter(Boolean),
    });
  }

  const phases = Array.isArray(treasure?.recovery_phases_21_days)
    ? treasure.recovery_phases_21_days.map(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (p: any, idx: number) => ({
          phase: idx + 1,
          title: sanitizePatientFacingText(`${p.phase_label || `Tahap ${idx + 1}`} (${p.days_range || ''})`),
          clinic_therapy: sanitizePatientFacingText(p.objective || ''),
          home_care: [
            sanitizePatientFacingText(p.expected_body_response || ''),
            sanitizePatientFacingText(p.milestone_check || ''),
          ].filter(Boolean),
        })
      )
    : [];

  const summaryText =
    sanitizePatientFacingText(treasure?.aha_mirror_letter || '') ||
    'Otot dan jalur saraf Anda sedang berproses melepaskan ketegangan secara bertahap agar gerak harian kembali nyaman.';

  return {
    status: 'PUBLISHED',
    source_version: 'V3',
    clinic_domain: 'totok_saraf',
    visit_number: visitNumber,
    encounter_date_formatted: encounter.encounter_date
      ? formatWITADateTime(encounter.encounter_date)
      : null,
    anchor_cue: null,
    score_summary: {
      metric_label: 'Skala Nyeri (VAS)',
      first_baseline: firstBaselineScore ?? preScore,
      pre: preScore,
      post: postScore,
    },
    domain_scores: {
      nervous_autonomic: postScore !== null ? Math.max(25, 100 - postScore * 8) : 65,
      metabolic_gut: 72,
      recovery_sleep: 70,
      emotional_stress: 72,
    },
    protocol_phases: phases,
    patient_guide: {
      apa_yang_terjadi: summaryText,
      rutinitas_harian: routines,
      panduan_makan_minum: {
        dianjurkan: [
          meals?.hidrasi ? sanitizePatientFacingText(meals.hidrasi) : 'Air mineral hangat bertahap sepanjang hari.',
          herbal?.name
            ? sanitizePatientFacingText(`${herbal.name}: ${herbal.exact_recipe || ''}`)
            : 'Sayur hijau bening dan sumber protein mudah cerna.',
        ].filter(Boolean),
        pantangan_sementara: [
          'Kurangi makanan gorengan berulang, santan kental berlebihan, serta minuman dingin/es manis saat keluhan masih sensitif.',
          'Hindari mengangkat beban berat mendadak atau membungkuk tanpa menekuk lutut.',
        ],
      },
      langkah_praktis_rumah: movements.map(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (m: any) => ({
          nama_latihan: sanitizePatientFacingText(m.name || 'Gerakan Korektif Ringan'),
          tujuan_singkat: sanitizePatientFacingText(m.purpose || 'Melonggarkan ketegangan otot'),
          frekuensi: sanitizePatientFacingText(m.dosage || '1–2 kali sehari perlahan'),
          langkah_step_by_step: [
            sanitizePatientFacingText(m.purpose || 'Lakukan secara perlahan sambil bernapas teratur.'),
            'Berhenti bila muncul nyeri tajam atau rasa berputar.',
          ],
        })
      ),
      panduan_saat_kambuh: Array.isArray(treasure?.emergency_compass)
        ? treasure.emergency_compass.map(
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (c: any) =>
              `${sanitizePatientFacingText(c.trigger_if || 'Saat nyeri muncul')}: ${sanitizePatientFacingText(c.action_do || '')}`
          )
        : [],
      peta_3_tahap: Array.isArray(treasure?.recovery_phases_21_days)
        ? treasure.recovery_phases_21_days.map(
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (p: any, idx: number) => ({
              tahap: idx + 1,
              judul: sanitizePatientFacingText(`${p.phase_label || `Tahap ${idx + 1}`} (${p.days_range || ''})`),
              yang_dilakukan_di_klinik: sanitizePatientFacingText(p.objective || ''),
              fokus_di_rumah: sanitizePatientFacingText(p.expected_body_response || ''),
              tanda_kemajuan_yang_diharapkan: sanitizePatientFacingText(p.milestone_check || ''),
            })
          )
        : [],
    },
    safety_audit: herbal?.safety_note
      ? [
          {
            item: 'Jeda Obat Resep & Keamanan Herbal',
            traffic_light: 'YELLOW',
            reason: sanitizePatientFacingText(herbal.safety_note),
          },
        ]
      : [],
    summary: summaryText,
    published_at: publishedAt,
  };
}
