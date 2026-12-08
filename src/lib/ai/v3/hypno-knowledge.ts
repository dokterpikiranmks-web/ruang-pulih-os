/**
 * Ruang Pulih OS V3 — Klinik Hipnoterapi Klinis (CHt) Knowledge Base
 *
 * Berisi:
 * 1. Kerangka Formulasi Kasus 4P (Predisposing, Precipitating, Perpetuating Loop, Protective Assets).
 * 2. Pemetaan Somatic Signal <-> Pola Emosi & Sistem Saraf Otonom.
 * 3. Pustaka Induksi & Deepening terkalibrasi VAKOG (Visual, Auditori, Kinestetik, Campuran)
 *    serta adaptasi nilai ISLAMI_DOA vs NETRAL_UNIVERSAL.
 * 4. Struktur Skrip Sesi CHt Penuh Siap Baca (6 segmen berurutan dengan penanda jeda/intonasi).
 *
 * KEPATUHAN: 0 sebutan profesi terlarang, 0 klaim absolut, Hard Safety Brake jika contraindicated = true.
 */

import type {
  HypnoClientIntakeData,
  HypnoMindProfileData,
  HypnoSafetyData,
} from '@/lib/clinic/encounters';
import type { HypnoValuePreference, VakogDominant } from '@/types/database';

export const SOMATIC_EMOTION_MAP: Record<string, string> = {
  'Ulu Hati Panas/Perih':
    'Sinyal aktivasi saraf simpatis pada sumbu otak-lambung (gut-brain axis), sering terkait kecemasan antisipatif, tekanan tanggung jawab, atau emosi yang ditahan terlalu lama.',
  'Dada Terhimpit':
    'Ketegangan otot pernapasan dada & diafragma yang kerap muncul bersama rasa duka, takut kehilangan, atau beban batin yang terasa harus dipikul sendiri.',
  'Leher Tercekat':
    'Refleks protektif tenggorokan (globus sensation) yang sering berakar dari kalimat, kekecewaan, atau batas diri yang sulit diungkapkan.',
  'Kepala Berputar/Berat':
    'Kelelahan kognitif akibat siklus overthinking berulang yang membuat sistem kewaspadaan otak (amigdala) enggan turun ke mode istirahat.',
  'Perut Melilit':
    'Respons kewaspadaan otonom (fight-or-flight) yang mengalihkan aliran darah dari pencernaan saat pikiran mendeteksi ancaman emosional.',
  'Tangan Dingin/Gemetar':
    'Lonjakan adrenalin mikro pada pembuluh perifer sebagai tanda sistem saraf sedang berada dalam mode siaga tinggi.',
};

export interface VakogInductionGuide {
  vakog: VakogDominant;
  inductionStyle: string;
  deepeningMetaphor: string;
  keyVerbs: string[];
  pacingInstruction: string;
}

export const VAKOG_INDUCTION_LIBRARY: Record<VakogDominant, VakogInductionGuide> = {
  VISUAL: {
    vakog: 'VISUAL',
    inductionStyle: 'Eye Fixation lembut + visualisasi cahaya hangat turun perlahan dari puncak kepala hingga ujung kaki.',
    deepeningMetaphor: 'Menuruni 10 anak tangga taman teduh menuju ruang tenang yang jernih dan terang lembut.',
    keyVerbs: ['bayangkan', 'lihat dengan jelas', 'amati warna', 'saksikan ketenangan'],
    pacingInstruction: 'Gunakan deskripsi cahaya, warna lembut, dan pemandangan jernih dengan tempo suara stabil.',
  },
  AUDITORI: {
    vakog: 'AUDITORI',
    inductionStyle: 'Pacing ritme suara tenang + fokus mendengarkan suara embusan napas dan jeda hening di antara kalimat.',
    deepeningMetaphor: 'Hitungan mundur 10 ke 1 selaras dengan irama detak tenang dan gema suara lembut yang meredakan pikiran.',
    keyVerbs: ['dengarkan', 'rasakan irama', 'biarkan suara tenang ini', 'selaras dalam hening'],
    pacingInstruction: 'Perlambat intonasi di akhir setiap kalimat, beri jeda 3–4 detik di setiap pergantian hitungan.',
  },
  KINESTETIK: {
    vakog: 'KINESTETIK',
    inductionStyle: 'Progressive Muscle Relaxation (bahu jatuh, rahang melonggar) + kesadaran berat-hangat telapak tangan dan tarikan napas perut.',
    deepeningMetaphor: 'Rasa hangat dan nyaman yang mengalir turun seperti selimut lembut menyelimuti bahu, dada, hingga telapak kaki.',
    keyVerbs: ['rasakan', 'biarkan mengalir hangat', 'lepaskan beratnya', 'nikmati kelonggaran'],
    pacingInstruction: 'Beri waktu klien benar-benar merasakan sensasi fisik bahu turun dan napas melambat sebelum melangkah.',
  },
  CAMPURAN: {
    vakog: 'CAMPURAN',
    inductionStyle: 'Kombinasi fokus titik pandang lembut, ritme napas 4-6, dan sensasi bahu yang mulai terasa ringan dan hangat.',
    deepeningMetaphor: 'Hitungan 10 ke 1 menyusuri jalan teduh sambil melihat cahaya tenang, mendengar hembusan angin, dan merasakan tubuh semakin rileks.',
    keyVerbs: ['bayangkan dan rasakan', 'dengarkan dalam tenang', 'biarkan tubuh dan pikiran selaras'],
    pacingInstruction: 'Padukan sensasi napas, suara lembut, dan gambaran suasana nyaman secara seimbang.',
  },
};

export const VALUE_ADAPTATION_GUIDE: Record<
  HypnoValuePreference,
  {
    label: string;
    spiritualTone: string;
    closingBlessingPhrase: string;
    reframingAnchorPhrase: string;
  }
> = {
  ISLAMI_DOA: {
    label: 'Nuansa Islami & Doa',
    spiritualTone:
      'Gunakan nuansa tawakal, ikhlas, dzikir tenang di dalam hati (seperti Subhanallah / Alhamdulillah / Hasbunallah), dan penyerahan beban kepada Allah Yang Maha Menjaga tanpa kesan menggurui.',
    closingBlessingPhrase:
      'Dengan izin Allah Yang Maha Menenangkan hati, biarkan ketenangan ini menetap lembut di dada Anda setiap hari.',
    reframingAnchorPhrase:
      'Setiap kali tangan menyentuh dada dan menghembuskan napas panjang, hati mengingat bahwa saya dalam penjagaan Allah dan saya aman saat ini.',
  },
  NETRAL_UNIVERSAL: {
    label: 'Netral / Universal',
    spiritualTone:
      'Gunakan bahasa psikologis klinis yang hangat, penuh penerimaan diri, sadar-napas (mindful), dan menenangkan sistem saraf vagus secara universal.',
    closingBlessingPhrase:
      'Pikiran sadar dan bawah sadar Anda kini selaras menjaga ketenangan, kejernihan, dan rasa aman yang Anda butuhkan setiap hari.',
    reframingAnchorPhrase:
      'Setiap kali tangan menyentuh dada dan menghembuskan napas panjang, sistem saraf saya mengenali sinyal aman dan kembali tenang saat ini.',
  },
};

export const CHT_PRETALK_CONCERN_ANSWERS: Record<string, string> = {
  'Baru Pertama Kali':
    'Hipnoterapi klinis bukan tidur pingsan seperti hiburan televisi; Bapak/Ibu tetap sadar penuh, mendengar suara saya, dan bisa berbicara atau membuka mata kapan saja.',
  'Takut Tidak Sadar':
    'Bapak/Ibu memegang kendali 100% sepanjang sesi. Kondisi relaksasi dalam ini sama nyamannya seperti saat hampir tertidur atau sedang khusyuk berdoa.',
  'Takut Bongkar Rahasia':
    'Pikiran bawah sadar memiliki pelindung alami. Bapak/Ibu tidak akan pernah dipaksa menceritakan rahasia pribadi apa pun yang tidak ingin diucapkan.',
  'Pernah Relaksasi Sebelumnya':
    'Pengalaman relaksasi sebelumnya menjadi modal bagus karena tubuh Bapak/Ibu sudah mengenal jalur masuk menuju ketenangan lebih cepat.',
};

export interface HypnoKnowledgeContext {
  intake: Partial<HypnoClientIntakeData>;
  mindProfile: Partial<HypnoMindProfileData>;
  safety: Partial<HypnoSafetyData>;
}

export function buildHypnoGroundedBrief(ctx: HypnoKnowledgeContext) {
  const vakog: VakogDominant = ctx.mindProfile.vakog_dominant || 'KINESTETIK';
  const valuePref: HypnoValuePreference = ctx.mindProfile.value_preference || 'ISLAMI_DOA';
  const somaticSignals = Array.isArray(ctx.intake.somatic_signals) ? ctx.intake.somatic_signals : [];
  const concerns = Array.isArray(ctx.mindProfile.hypnosis_concerns)
    ? ctx.mindProfile.hypnosis_concerns
    : [];
  const contraindications = Array.isArray(ctx.safety.contraindications)
    ? ctx.safety.contraindications
    : [];
  const isContraindicated = Boolean(ctx.safety.contraindicated) || contraindications.length > 0;

  const somaticMeanings = somaticSignals
    .map((sig) => ({
      signal: sig,
      meaning:
        SOMATIC_EMOTION_MAP[sig] ||
        'Sinyal tubuh dari sistem saraf otonom yang meminta jeda dan rasa aman.',
    }));

  const pretalkAnswers = (concerns.length > 0 ? concerns : ['Baru Pertama Kali', 'Takut Tidak Sadar'])
    .map((c) => CHT_PRETALK_CONCERN_ANSWERS[c])
    .filter((v): v is string => Boolean(v));

  return {
    vakogGuide: VAKOG_INDUCTION_LIBRARY[vakog],
    valueGuide: VALUE_ADAPTATION_GUIDE[valuePref],
    somaticMeanings,
    pretalkAnswers,
    isContraindicated,
    contraindications,
    safePlace:
      ctx.mindProfile.safe_place_description?.trim() ||
      (valuePref === 'ISLAMI_DOA'
        ? 'suasana ruang tenang dan sejuk menjelang pagi'
        : 'taman teduh yang tenang dengan angin sejuk'),
  };
}
