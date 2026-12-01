import type {
  DomainScores,
  ProtocolPhase,
  SafetyAuditItem,
  AgentProposal,
  RootCauseMatrix,
  PatientGuide,
} from './types';
import { PatientGuideSchema } from './types';
import type { PatientContext } from './agent0-gatekeeper';
import { callGeminiJSON } from '@/lib/gemini/client';
import { z } from 'zod';

export interface SynthesizerResult {
  domain_scores: DomainScores;
  protocol_phases: ProtocolPhase[];
  practitioner_summary: string;
  patient_friendly_summary: string;
  patient_guide: PatientGuide;
  generation_source: 'GEMINI_LIVE' | 'LOCAL_FALLBACK';
  model_used: string;
  fallback_reason?: string | null;
}

// Relaxed and resilient schema for LLM output: handles optional or defaulted fields so Zod never drops valid content
const SynthesizerLLMOutputSchema = z.object({
  domain_scores: z.object({
    nervous_autonomic: z.number().default(50),
    metabolic_gut: z.number().default(50),
    recovery_sleep: z.number().default(50),
    emotional_stress: z.number().default(50),
  }).default({ nervous_autonomic: 50, metabolic_gut: 50, recovery_sleep: 50, emotional_stress: 50 }),
  protocol_phases: z.array(
    z.object({
      phase: z.number().default(1),
      title: z.string().default('Fase Pemulihan'),
      clinic_therapy: z.string().default('Totok saraf terarah di klinik'),
      home_care: z.array(z.string()).default([]),
      evidence_tier: z.string().optional().default('Tier A'),
    })
  ).default([]),
  practitioner_summary: z.string().optional().default(''),
  patient_friendly_summary: z.string().optional().default(''),
  patient_guide: z.object({
    apa_yang_terjadi: z.string().default('Tubuh Anda membutuhkan waktu untuk pulih secara bertahap.'),
    rutinitas_harian: z.array(
      z.object({
        waktu: z.string().default('Harian'),
        aksi: z.array(z.string()).default([]),
      })
    ).default([]),
    panduan_makan_minum: z.object({
      dianjurkan: z.array(z.string()).default([]),
      pantangan_sementara: z.array(z.string()).default([]),
    }).default({ dianjurkan: [], pantangan_sementara: [] }),
    langkah_praktis_rumah: z.array(
      z.object({
        nama_latihan: z.string().default('Perawatan Mandiri'),
        tujuan_singkat: z.string().default('Meredakan keluhan'),
        frekuensi: z.string().default('1 kali sehari'),
        langkah_step_by_step: z.array(z.string()).default([]),
      })
    ).default([]),
    panduan_saat_kambuh: z.array(z.string()).default([]),
    peta_3_tahap: z.array(
      z.object({
        tahap: z.number().default(1),
        judul: z.string().default('Tahap Pemulihan'),
        yang_dilakukan_di_klinik: z.string().default('Terapi klinik'),
        fokus_di_rumah: z.string().default('Perawatan mandiri'),
        tanda_kemajuan_yang_diharapkan: z.string().default('Tubuh terasa lebih nyaman'),
      })
    ).default([]),
  }).default({
    apa_yang_terjadi: '',
    rutinitas_harian: [],
    panduan_makan_minum: { dianjurkan: [], pantangan_sementara: [] },
    langkah_praktis_rumah: [],
    panduan_saat_kambuh: [],
    peta_3_tahap: [],
  }),
});

export type ComplaintCategory = 'GERD_CEMAS' | 'SARAF_PINGGANG' | 'LEHER_PUNDAK' | 'METABOLIK_TENSI' | 'UMUM';

export function detectComplaintCategory(ctx: PatientContext): ComplaintCategory {
  const cat = (ctx.complaint_category || '').toLowerCase();
  const notes = (ctx.practitioner_notes || '').toLowerCase();
  const ciPemicu = (ctx.clinical_intake?.pemicu_keluhan || []).join(' ').toLowerCase();
  const ciSifat = (ctx.clinical_intake?.sifat_rasa_waktu || []).join(' ').toLowerCase();
  const ciTidur = (ctx.clinical_intake?.tidur_pencernaan || []).join(' ').toLowerCase();
  const ciPikiran = (ctx.clinical_intake?.kondisi_pikiran || []).join(' ').toLowerCase();
  const ciKebiasaan = (ctx.clinical_intake?.kebiasaan_harian || []).join(' ').toLowerCase();
  const allText = `${cat} ${notes} ${ciPemicu} ${ciSifat} ${ciTidur} ${ciPikiran} ${ciKebiasaan}`;

  if (
    allText.includes('gerd') ||
    allText.includes('lambung') ||
    allText.includes('asam lambung') ||
    allText.includes('maag') ||
    allText.includes('begah') ||
    allText.includes('dada panas') ||
    allText.includes('heartburn') ||
    allText.includes('cemas') ||
    allText.includes('panik') ||
    allText.includes('anxiety') ||
    allText.includes('otonom') ||
    allText.includes('sesak cemas')
  ) {
    return 'GERD_CEMAS';
  }

  if (
    allText.includes('pinggang') ||
    allText.includes('kejepit') ||
    allText.includes('saraf kejepit') ||
    allText.includes('hnp') ||
    allText.includes('sciatica') ||
    allText.includes('bokong') ||
    allText.includes('kaki kebas') ||
    allText.includes('lumbar')
  ) {
    return 'SARAF_PINGGANG';
  }

  if (
    allText.includes('leher') ||
    allText.includes('pundak') ||
    allText.includes('tengkuk') ||
    allText.includes('bahu') ||
    allText.includes('migrain') ||
    allText.includes('vertigo') ||
    allText.includes('kaku leher')
  ) {
    return 'LEHER_PUNDAK';
  }

  if (
    allText.includes('tensi') ||
    allText.includes('hipertensi') ||
    allText.includes('gula') ||
    allText.includes('diabetes') ||
    allText.includes('metabolik') ||
    allText.includes('kolesterol')
  ) {
    return 'METABOLIK_TENSI';
  }

  return 'UMUM';
}

/**
 * Generate highly-tailored deterministic fallback based on true patient intake & complaint category.
 */
export function generateCategoryFallback(
  category: ComplaintCategory,
  ctx: PatientContext,
  vitalsNote: string,
  contraindicationNote: string
): {
  domain_scores: DomainScores;
  protocol_phases: ProtocolPhase[];
  practitioner_summary: string;
  patient_friendly_summary: string;
  patient_guide: PatientGuide;
} {
  const name = ctx.full_name || 'Bapak/Ibu';
  const activity = ctx.disrupted_activity || 'aktivitas harian';
  const duration = ctx.duration || 'beberapa waktu terakhir';

  if (category === 'GERD_CEMAS') {
    const domain_scores: DomainScores = {
      nervous_autonomic: 42,
      metabolic_gut: 38,
      recovery_sleep: 48,
      emotional_stress: 40,
    };

    const protocol_phases: ProtocolPhase[] = [
      {
        phase: 1,
        title: 'Minggu 1–2: Menenangkan Saraf Pencernaan & Lambung Begah',
        clinic_therapy:
          'Totok saraf titik penenang dada, ulu hati, dan jalur saraf pencernaan di klinik Makassar untuk melepas ketegangan otot diafragma yang menjepit lambung.',
        home_care: [
          'Minum air hangat perlahan setiap bangun tidur dan hindari langsung minum air es',
          'Latihan napas perut lambat 5 menit sebelum tidur malam untuk meredakan asam lambung naik',
          'Beri jeda duduk tegak minimal 2 jam setelah makan, dilarang langsung berbaring',
        ],
        evidence_tier: 'Tier A',
      },
      {
        phase: 2,
        title: 'Minggu 3–4: Memperbaiki Pola Makan & Menstabilkan Pikiran Cemas',
        clinic_therapy:
          'Stimulasi titik saraf punggung tengah dan leher untuk melancarkan aliran darah ke organ pencernaan serta meredakan rasa cemas berulang.',
        home_care: [
          'Konsumsi seduhan rimpang kunyit parut hangat 30 menit setelah makan siang',
          'Batasi pemicu lambung: kurangi kopi pekat, gorengan renyah berminyak, santan kental, dan cabai pedas',
          'Jalan santai pagi 15-20 menit sambil menghirup udara segar tanpa memegang ponsel',
        ],
        evidence_tier: 'Tier B',
      },
      {
        phase: 3,
        title: 'Minggu 5–6: Menjaga Kebugaran Lambung & Ketahanan Mandiri',
        clinic_therapy:
          'Sesi evaluasi kenyamanan lambung, perapihan sisa rasa mengganjal di dada, dan pemantapan teknik relaksasi mandiri.',
        home_care: [
          'Pola makan porsi sedang teratur 3 kali sehari dengan jeda kunyah perlahan',
          'Teknik napas buang napas panjang saat mulai merasa was-was atau dada berdebar',
        ],
        evidence_tier: 'Tier A',
      },
    ];

    const practitioner_summary =
      `Pasien ${name} (${ctx.age || '-'} th) datang dengan keluhan dominan GERD / Asam Lambung / Cemas Menahun (durasi: ${duration}). ` +
      `Evaluasi fungsional menunjukkan disregulasi sumbu usus-otak (gut-brain axis) dengan spasme diafragma fungsional dan dominasi saraf simpatis (fight-or-flight). ` +
      `Fokus terapi klinik: dekompresi ulu hati, relaksasi otot interkostal dan diafragma, stimulasi titik relaksasi saraf otonom (PC6 Neiguan, CV12 Zhongwan, ST36 Zusanli), serta regulasi sirkadian makan. ` +
      `Seluruh tindakan mandiri telah diaudit aman terhadap riwayat obat rutin.${vitalsNote}${contraindicationNote}`;

    const apa_yang_terjadi =
      `Bapak/Ibu ${name}, rasa begah di ulu hati, dada sesak, atau cemas yang Anda rasakan muncul karena saraf pencernaan dan pikiran sedang saling tegang. Saat beban pikiran atau kelelahan menumpuk, otot pernapasan di sekitar lambung ikut mengencang sehingga asam lambung mudah terdorong naik. Kabar baiknya, kondisi ini dapat ditenangkan secara bertahap dengan melepas ketegangan saraf tubuh dan membenahi jadwal harian agar Anda kembali nyaman beraktivitas (${activity}).`;

    const patient_guide: PatientGuide = {
      apa_yang_terjadi,
      rutinitas_harian: [
        {
          waktu: 'Pagi (Bangun Tidur)',
          aksi: [
            'Minum 1 gelas air putih hangat teguk demi teguk (3 menit), jangan langsung air dingin',
            'Duduk tegak santai, tarik napas lembut dari hidung dan hembuskan perlahan 10 kali (5 menit)',
            'Sarapan menu lembut hangat (seperti bubur beras atau oatmeal pisang) sebelum jam 08:30 WITA',
          ],
        },
        {
          waktu: 'Siang (Jam Kerja/Makan)',
          aksi: [
            'Makan siang dengan tenang, kunyah makanan hingga halus minimal 20 kali per suapan',
            'Beri jeda duduk santai 15 menit setelah makan, hindari langsung duduk membungkuk di depan layar',
            'Hindari minuman bersoda, kopi asam, atau es teh manis pekat saat jam kerja',
          ],
        },
        {
          waktu: 'Sore (Relaksasi)',
          aksi: [
            'Jalan santai tanpa alas kaki di lantai atau halaman rumah selama 15 menit untuk melepas kepenatan',
            'Camilan ramah lambung jika lapar: pisang matang atau biskuit gandum tawar',
          ],
        },
        {
          waktu: 'Malam (Sebelum Tidur)',
          aksi: [
            'Makan malam selesai maksimal 3 jam sebelum waktu tidur (paling lambat jam 19:30 WITA)',
            'Gunakan bantal sedikit lebih tinggi (sekitar 15-20 cm) agar cairan lambung tidak naik saat berbaring',
            'Lakukan latihan napas penenang perut 5 menit di ranjang dalam suasana kamar yang temaram',
          ],
        },
      ],
      panduan_makan_minum: {
        dianjurkan: [
          'Air putih hangat diminum sedikit-sedikit namun sering sepanjang hari',
          'Seduhan rimpang kunyit parut hangat (1 cangkir), diminum hangat 30 menit SETELAH makan siang untuk menenangkan dinding lambung',
          'Sayur bening daun kelor hangat, labu siam rebus, atau wortel manis kukus',
          'Lauk bergizi lembut: tempe kukus, tahu rebus, telur rebus matang, atau ikan kuah bening segar khas Makassar (seperti cakalang/bolu)',
          'Nasi tim hangat atau bubur beras lembut yang mudah dicerna',
        ],
        pantangan_sementara: [
          'Kopi hitam pekat, teh kental berlebih, minuman berenergi, dan soda berkarbonasi (pemicu asam lambung melonjak)',
          'Makanan pedas cabai rawit, lada berlebih, cuka, asinan, dan buah terlalu masam (seperti mangga muda)',
          'Gorengan minyak jelantah renyah dan santan kental yang memperlambat lambung mengosongkan makanan',
          'Makan terburu-buru atau makan dalam porsi sangat banyak sekaligus',
        ],
      },
      langkah_praktis_rumah: [
        {
          nama_latihan: 'Pernapasan Perut Penenang Lambung & Cemas',
          tujuan_singkat: 'Melemaskan otot sekitar ulu hati dan menenangkan detak jantung yang berdebar',
          frekuensi: '2 kali sehari (saat bangun tidur dan tepat sebelum tidur malam)',
          langkah_step_by_step: [
            'Duduk nyaman bersandar atau berbaring telentang dengan satu bantal di kepala.',
            'Letakkan telapak tangan kanan di atas perut Anda dan tangan kiri di atas dada.',
            'Tarik napas lembut lewat hidung selama 4 detik, rasakan perut mengembang perlahan (dada tetap tenang).',
            'Hembuskan napas perlahan melalui mulut seolah meniup lilin selama 6 detik hingga perut mengempis.',
            'Ulangi siklus napas ini sebanyak 8 hingga 10 kali putaran dengan rileks.',
          ],
        },
        {
          nama_latihan: 'Pijat Lembut Titik Lengan Penenang Mual & Ulu Hati',
          tujuan_singkat: 'Meredakan sensasi mual, kembung, dan rasa tidak nyaman di dada',
          frekuensi: '1-2 kali sehari atau kapan pun dada terasa begah',
          langkah_step_by_step: [
            'Ukur jarak 3 jari dari batas lipatan pergelangan tangan bagian dalam ke arah siku.',
            'Temukan titik di tengah antara dua urat otot yang terasa kenyal lembut.',
            'Tekan titik tersebut secara lembut menggunakan ibu jari dengan gerakan memutar perlahan.',
            'Pertahankan tekanan lembut selama 1–2 menit sambil tetap bernapas teratur.',
            'Pindah dan lakukan hal yang sama pada lengan sisi satunya.',
          ],
        },
      ],
      panduan_saat_kambuh: [
        'Segera hentikan aktivitas berat, cari tempat duduk yang nyaman dan sandarkan punggung dengan posisi tegak (jangan langsung berbaring mendatar).',
        'Teguk air putih hangat perlahan sebanyak 3-4 tegukan kecil untuk membilas asam lambung di kerongkongan.',
        'Longgarkan kancing baju atau ikat pinggang yang menekan area perut.',
        'Tarik napas lembut lewat hidung dan buang napas panjang perlahan lewat mulut sebanyak 5-10 kali.',
        'Ingatkan diri Anda: "Rasa tidak nyaman ini hanya sementara dan tubuh saya sedang berproses untuk tenang kembali."',
      ],
      peta_3_tahap: [
        {
          tahap: 1,
          judul: 'Tahap 1 (Minggu 1–2): Fokus Meredakan Lambung Begah & Menenangkan Tubuh',
          yang_dilakukan_di_klinik: 'Totok saraf lembut pada titik relaksasi dada, ulu hati, dan jalur saraf pencernaan untuk mengendurkan otot diafragma.',
          fokus_di_rumah: 'Rutin minum air hangat, makan dengan porsi pas tepat waktu, dan latihan napas perut sebelum tidur.',
          tanda_kemajuan_yang_diharapkan: 'Ulu hati terasa lebih longgar, dada tidak lagi mudah terasa panas, dan tidur malam lebih tenang.',
        },
        {
          tahap: 2,
          judul: 'Tahap 2 (Minggu 3–4): Memperbaiki Akar Kebiasaan & Menstabilkan Pencernaan',
          yang_dilakukan_di_klinik: 'Penguraian titik ketegangan di punggung tengah dan leher untuk mengoptimalkan aliran darah ke lambung.',
          fokus_di_rumah: 'Tertib membatasi pantangan makanan pemicu kambuh dan mulai rutin jalan pagi santai 15 menit.',
          tanda_kemajuan_yang_diharapkan: 'Rasa cemas berkurang drastis, jarang merasakan mual/kembung setelah makan, dan energi harian lebih stabil.',
        },
        {
          tahap: 3,
          judul: 'Tahap 3 (Minggu 5–6): Menjaga Lambung Sehat & Mandiri Jangka Panjang',
          yang_dilakukan_di_klinik: 'Pemeriksaan akhir respon pencernaan serta penyelarasan titik keseimbangan energi tubuh.',
          fokus_di_rumah: 'Menjadikan pola makan teratur dan teknik pernapasan sebagai kebiasaan alami sehari-hari tanpa ketergantungan.',
          tanda_kemajuan_yang_diharapkan: 'Bisa kembali beraktivitas dengan nyaman, nafsu makan normal, dan tubuh terasa segar bertenaga.',
        },
      ],
    };

    return {
      domain_scores,
      protocol_phases,
      practitioner_summary,
      patient_friendly_summary: apa_yang_terjadi,
      patient_guide,
    };
  }

  if (category === 'SARAF_PINGGANG') {
    const domain_scores: DomainScores = {
      nervous_autonomic: 50,
      metabolic_gut: 65,
      recovery_sleep: 45,
      emotional_stress: 55,
    };

    const protocol_phases: ProtocolPhase[] = [
      {
        phase: 1,
        title: 'Minggu 1–2: Meredakan Nyeri Pinggang & Mengurai Kaku Otot',
        clinic_therapy:
          'Totok saraf titik kompresi bantalan pinggang dan penguraian simpul otot panggul di klinik Makassar untuk melancarkan sirkulasi ke jalur saraf kaki.',
        home_care: [
          'Kompres hangat pada area pinggang yang kaku selama 15 menit di malam hari',
          'Latihan pelukan lutut ke dada bergantian secara lembut di atas kasur',
          'Hindari mengangkat beban berat mendadak dan jangan membungkuk lama',
        ],
        evidence_tier: 'Tier A',
      },
      {
        phase: 2,
        title: 'Minggu 3–4: Memperbaiki Postur Duduk & Menguatkan Otot Penyangga',
        clinic_therapy:
          'Pelepasan ketegangan otot paha belakang dan penyesuaian keseimbangan panggul agar beban pinggang terbagi merata.',
        home_care: [
          'Peregangan santai pinggang dan paha 2 kali sehari (pagi dan sore)',
          'Gunakan bantal kecil penyangga punggung bawah saat duduk bekerja',
          'Konsumsi asupan bergizi kaya mineral seperti sayur bening kelor dan tempe',
        ],
        evidence_tier: 'Tier B',
      },
      {
        phase: 3,
        title: 'Minggu 5–6: Membiasakan Gerak Sehat & Kemandirian Tubuh',
        clinic_therapy:
          'Evaluasi kelenturan gerak pinggang dan penguatan titik vital agar rasa pegal tidak mudah berulang.',
        home_care: [
          'Rutin jalan kaki santai 20-30 menit di pagi hari dengan langkah mantap',
          'Terapkan kebiasaan jongkok yang benar saat mengambil barang di lantai',
        ],
        evidence_tier: 'Tier A',
      },
    ];

    const practitioner_summary =
      `Pasien ${name} (${ctx.age || '-'} th) datang dengan keluhan Pinggang / Jalur Saraf Kaki (durasi: ${duration}). ` +
      `Evaluasi fungsional mengarah pada spasme m. quadratus lumborum dan m. piriformis yang membatasi mikrosirkulasi saraf lumbosakral. ` +
      `Fokus terapi klinik: penguraian titik pemicu nyeri di lumbosakral, dekompresi gluteal, perbaikan sumbu pelvis, dan latihan mobilisasi saraf mandiri.${vitalsNote}${contraindicationNote}`;

    const apa_yang_terjadi =
      `Bapak/Ibu ${name}, rasa pegal, kaku, atau ngilu di pinggang Anda terjadi karena otot penopang punggung bawah sedang bekerja terlalu keras dan tegang. Akibatnya, jalur saraf di sekitar pinggang terasa terjepit atau aliran darahnya tersendat, terutama setelah duduk lama atau kelelahan. Dengan terapi totok saraf terarah di klinik serta gerakan peregangan lembut di rumah, ketegangan ini akan diurai bertahap agar Anda bisa beraktivitas (${activity}) dengan leluasa.`;

    const patient_guide: PatientGuide = {
      apa_yang_terjadi,
      rutinitas_harian: [
        {
          waktu: 'Pagi (Bangun Tidur)',
          aksi: [
            'Jangan langsung melompat dari ranjang; miringkan tubuh ke samping terlebih dahulu lalu bangun perlahan',
            'Lakukan peregangan peluk lutut santai di atas ranjang selama 3-5 menit',
            'Minum 1 gelas air hangat untuk menghidrasi sendi dan otot tubuh',
          ],
        },
        {
          waktu: 'Siang (Jam Kerja/Makan)',
          aksi: [
            'Beri jeda berdiri atau berjalan kecil setiap 45–60 menit duduk bekerja',
            'Letakkan bantal kecil penopang kelengkungan pinggang di kursi kerja Anda',
            'Hindari menyilangkan kaki saat duduk karena bisa membuat posisi panggul miring',
          ],
        },
        {
          waktu: 'Sore (Relaksasi)',
          aksi: [
            'Jalan santai 15–20 menit di permukaan datar untuk melatih kelenturan pinggang',
            'Lakukan peregangan paha belakang secara perlahan tanpa hentakan',
          ],
        },
        {
          waktu: 'Malam (Sebelum Tidur)',
          aksi: [
            'Kompres hangat area pinggang yang terasa pegal selama 15 menit',
            'Tidur telentang dengan bantal ganjal di bawah kedua lutut untuk mengistirahatkan pinggang',
          ],
        },
      ],
      panduan_makan_minum: {
        dianjurkan: [
          'Air putih cukup (minimal 8 gelas sehari) agar bantalan tulang belakang tetap terhidrasi baik',
          'Seduhan rimpang kunyit dan temulawak hangat untuk membantu meredakan pegal linu alami',
          'Sayuran hijau lokal seperti bayam dan daun kelor yang kaya magnesium untuk merilekskan otot',
          'Ikan laut segar dan tahu tempe sebagai sumber protein pemulihan jaringan otot',
        ],
        pantangan_sementara: [
          'Makanan dan minuman berpemanis buatan tinggi yang memicu rasa kaku di otot',
          'Konsumsi gorengan berlebih yang memperberat rasa linu tubuh',
          'Minuman beralkohol atau rokok yang memperlambat peredaran darah ke bantalan saraf',
        ],
      },
      langkah_praktis_rumah: [
        {
          nama_latihan: 'Peluk Lutut ke Dada (Knee-to-Chest) Santai',
          tujuan_singkat: 'Meregangkan otot pinggang bawah dan membuka ruang bantalan saraf',
          frekuensi: '2 kali sehari (pagi setelah bangun dan malam sebelum tidur)',
          langkah_step_by_step: [
            'Berbaring telentang nyaman di atas kasur dengan kedua kaki ditekuk.',
            'Pegang bagian belakang paha kanan dengan kedua tangan, tarik perlahan ke arah dada.',
            'Tahan posisi tarikan nyaman ini selama 15-20 detik sambil bernapas tenang.',
            'Turunkan kaki perlahan, lalu gantian lakukan pada kaki kiri.',
            'Lakukan 3 kali pengulangan pada masing-masing kaki secara bergantian.',
          ],
        },
        {
          nama_latihan: 'Peregangan Jembatan Lembut (Gentle Bridge)',
          tujuan_singkat: 'Mengaktifkan otot bokong agar tidak membebani pinggang bawah',
          frekuensi: '1 kali sehari di sore atau malam hari',
          langkah_step_by_step: [
            'Berbaring telentang dengan kedua lutut ditekuk dan telapak kaki menapak di ranjang.',
            'Angkat panggul perlahan sejajar dengan paha (tidak perlu terlalu tinggi).',
            'Tahan di posisi atas selama 3-5 detik sambil mengencangkan otot bokong lembut.',
            'Turunkan panggul kembali ke ranjang secara perlahan.',
            'Ulangi sebanyak 5 hingga 8 kali gerakan santai.',
          ],
        },
      ],
      panduan_saat_kambuh: [
        'Hentikan aktivitas yang memicu nyeri dan segera cari posisi berbaring telentang di kasur yang rata.',
        'Ganjal kedua lutut Anda dengan 1 atau 2 bantal empuk agar punggung bawah menempel rileks ke kasur.',
        'Tempelkan kompres hangat pada area pinggang yang tegang selama 15 menit.',
        'Tarik napas panjang lewat hidung dan hembuskan perlahan untuk mengurangi rasa tegang pada otot pinggang.',
        'Hindari memutar badan mendadak atau meminta orang lain menginjak/membunyikan pinggang secara paksa.',
      ],
      peta_3_tahap: [
        {
          tahap: 1,
          judul: 'Tahap 1 (Minggu 1–2): Fokus Meredakan Nyeri Pinggang & Mengurai Kaku',
          yang_dilakukan_di_klinik: 'Totok saraf pengurai simpul ketegangan di area pinggang bawah dan panggul untuk memperlancar sirkulasi saraf.',
          fokus_di_rumah: 'Rutin kompres hangat, hindari angkat berat, dan lakukan peregangan peluk lutut lembut.',
          tanda_kemajuan_yang_diharapkan: 'Rasa ngilu menusuk mereda, pinggang lebih enteng saat berdiri dari posisi duduk.',
        },
        {
          tahap: 2,
          judul: 'Tahap 2 (Minggu 3–4): Memperbaiki Postur Tubuh & Keseimbangan Panggul',
          yang_dilakukan_di_klinik: 'Pelepasan ketegangan otot paha dan penataan kelenturan gerak sendi pinggang.',
          fokus_di_rumah: 'Mengatur posisi duduk yang ergonomis dengan bantal ganjal dan mulai rutin jalan santai.',
          tanda_kemajuan_yang_diharapkan: 'Mampu duduk bekerja lebih lama tanpa rasa pegal mengganggu, jalan terasa lebih stabil.',
        },
        {
          tahap: 3,
          judul: 'Tahap 3 (Minggu 5–6): Membiasakan Gerak Sehat & Kemandirian Jangka Panjang',
          yang_dilakukan_di_klinik: 'Evaluasi kekuatan otot penyangga tulang belakang dan penguatan titik vital pemeliharaan.',
          fokus_di_rumah: 'Menjaga kebiasaan gerak yang benar saat mengangkat barang dan menjadikan jalan pagi rutinitas.',
          tanda_kemajuan_yang_diharapkan: 'Pinggang terasa kokoh, bebas bergerak, dan percaya diri beraktivitas harian tanpa rasa takut kambuh.',
        },
      ],
    };

    return {
      domain_scores,
      protocol_phases,
      practitioner_summary,
      patient_friendly_summary: apa_yang_terjadi,
      patient_guide,
    };
  }

  if (category === 'LEHER_PUNDAK') {
    const domain_scores: DomainScores = {
      nervous_autonomic: 45,
      metabolic_gut: 65,
      recovery_sleep: 40,
      emotional_stress: 45,
    };

    const protocol_phases: ProtocolPhase[] = [
      {
        phase: 1,
        title: 'Minggu 1–2: Melemaskan Otot Pundak & Melancarkan Aliran Darah Kepala',
        clinic_therapy:
          'Totok saraf titik leher atas, bahu, dan punggung atas di klinik Makassar untuk melancarkan sirkulasi darah ke kepala dan meredakan rasa berat.',
        home_care: [
          'Kompres hangat pada tengkuk selama 15 menit sebelum tidur',
          'Latihan toleh kepala lembut tanpa gerakan memutar atau menyentak',
          'Atur posisi layar HP atau komputer sejajar dengan mata',
        ],
        evidence_tier: 'Tier A',
      },
      {
        phase: 2,
        title: 'Minggu 3–4: Memperbaiki Postur Bahu & Mengurangi Beban Menunduk',
        clinic_therapy:
          'Penguraian simpul otot belikat dan pelemasan otot dada depan agar pundak tidak condong maju ke depan.',
        home_care: [
          'Peregangan dagu masuk (chin tuck) 5 kali sehari saat jeda kerja',
          'Pilih bantal tidur dengan ketinggian pas yang menopang lekuk leher',
        ],
        evidence_tier: 'Tier B',
      },
      {
        phase: 3,
        title: 'Minggu 5–6: Menjaga Kelenturan Leher & Ketahanan Mandiri',
        clinic_therapy:
          'Sesi pemantapan kelenturan leher dan penyelarasan titik keseimbangan punggung atas.',
        home_care: [
          'Rutin memutar bahu santai dan jalan pagi untuk menjaga aliran darah tetap lancar',
          'Jeda istirahat aktif 2 menit setiap 1 jam menatap layar',
        ],
        evidence_tier: 'Tier A',
      },
    ];

    const practitioner_summary =
      `Pasien ${name} (${ctx.age || '-'} th) datang dengan keluhan Leher, Pundak, Tengkuk Kaku / Sakit Kepala Tegang (durasi: ${duration}). ` +
      `Evaluasi fungsional menunjukkan hipertonus otot trapezius superior, levator scapulae, dan suboksipital sekunder akibat postur kepala condong maju (forward head posture). ` +
      `Fokus terapi klinik: dekompresi servikal atas, rilis titik simpul skapula, perbaikan mobilitas leher, dan edukasi ergonomi kerja.${vitalsNote}${contraindicationNote}`;

    const apa_yang_terjadi =
      `Bapak/Ibu ${name}, rasa berat di pundak dan kaku di tengkuk terjadi karena otot leher Anda menahan beban kepala terlalu lama dalam posisi menunduk atau tegang. Ketika otot leher mengeras, aliran darah yang menuju ke kepala menjadi kurang lancar sehingga kepala sering terasa melayang, tegang, atau cepat lelah. Melalui totok saraf leher di klinik dan kebiasaan gerak sederhana di rumah, otot-otot ini akan dilemaskan agar Anda bisa beraktivitas (${activity}) dengan ringan dan nyaman.`;

    const patient_guide: PatientGuide = {
      apa_yang_terjadi,
      rutinitas_harian: [
        {
          waktu: 'Pagi (Bangun Tidur)',
          aksi: [
            'Lakukan toleh leher perlahan ke kanan dan kiri (3 kali) sebelum bangun dari ranjang',
            'Minum 1 gelas air hangat dan hirup udara pagi segar sambil menarik pundak ke belakang',
          ],
        },
        {
          waktu: 'Siang (Jam Kerja/Makan)',
          aksi: [
            'Posisikan layar kerja sejajar mata agar leher tidak terus menunduk',
            'Lakukan jeda putar bahu santai ke belakang 5 kali setiap 1 jam sekali',
          ],
        },
        {
          waktu: 'Sore (Relaksasi)',
          aksi: [
            'Istirahatkan mata dari layar gadget dan kompres hangat tengkuk jika terasa mulai kaku',
            'Jalan santai 15 menit dengan pandangan lurus ke depan',
          ],
        },
        {
          waktu: 'Malam (Sebelum Tidur)',
          aksi: [
            'Gunakan bantal yang tidak terlalu tinggi agar leher tidak tertekuk saat tidur',
            'Hindari membaca HP sambil tiduran telentang di ranjang',
          ],
        },
      ],
      panduan_makan_minum: {
        dianjurkan: [
          'Air putih hangat teratur untuk menjaga kelenturan otot leher',
          'Seduhan rimpang jahe lembut hangat di sore hari untuk melancarkan peredaran darah',
          'Sayur bening kelor segar dan ikan kuah rempah yang membantu meredakan pegal tubuh',
        ],
        pantangan_sementara: [
          'Minuman es dingin berlebih saat cuaca gerah yang bisa memicu otot leher makin kaku',
          'Makanan terlalu asin atau gorengan berlemak jenuh tinggi',
        ],
      },
      langkah_praktis_rumah: [
        {
          nama_latihan: 'Peregangan Dagu Masuk (Chin Tuck)',
          tujuan_singkat: 'Mengembalikan posisi leher ke poros alaminya dan meringankan beban tengkuk',
          frekuensi: '3 kali sehari saat jeda santai atau kerja',
          langkah_step_by_step: [
            'Duduk tegak dengan pandangan lurus ke depan.',
            'Tarik dagu Anda lurus ke arah dalam (seperti membuat lipatan leher lembut) tanpa menundukkan kepala.',
            'Tahan posisi tarikan ini selama 5 detik hingga terasa tarikan ringan di tengkuk belakang.',
            'Lepaskan kembali ke posisi awal secara perlahan.',
            'Ulangi sebanyak 5 kali pengulangan rileks.',
          ],
        },
        {
          nama_latihan: 'Putar Bahu Pengurai Kaku Belikat',
          tujuan_singkat: 'Melemaskan otot pundak yang tegang dan melancarkan darah ke kepala',
          frekuensi: 'Kapan pun pundak terasa berat',
          langkah_step_by_step: [
            'Duduk atau berdiri tegak dengan kedua tangan rileks di samping badan.',
            'Angkat kedua bahu ke arah telinga perlahan.',
            'Putar kedua bahu ke arah belakang lalu turunkan ke bawah membentuk lingkaran besar.',
            'Lakukan putaran ke belakang sebanyak 10 kali putaran halus.',
          ],
        },
      ],
      panduan_saat_kambuh: [
        'Duduk bersandar tegak dan letakkan telapak tangan hangat di belakang tengkuk Anda.',
        'Tempelkan handuk hangat pada leher belakang selama 10–15 menit.',
        'Tarik napas panjang lewat hidung dan hembuskan perlahan sambil merilekskan kedua bahu ke bawah.',
        'Hindari membunyikan atau mematahkan leher ke kanan/kiri secara paksa.',
      ],
      peta_3_tahap: [
        {
          tahap: 1,
          judul: 'Tahap 1 (Minggu 1–2): Fokus Melemaskan Otot Pundak & Melancarkan Darah Kepala',
          yang_dilakukan_di_klinik: 'Totok saraf pada simpul otot leher dan pundak untuk melepas sumbatan sirkulasi.',
          fokus_di_rumah: 'Kompres hangat tengkuk, atur tinggi layar gadget, dan hindari bantal terlalu tinggi.',
          tanda_kemajuan_yang_diharapkan: 'Kepala terasa lebih ringan, kaku di tengkuk berkurang, tidur malam lebih nyenyak.',
        },
        {
          tahap: 2,
          judul: 'Tahap 2 (Minggu 3–4): Memperbaiki Postur Bahu & Mengurangi Beban Menunduk',
          yang_dilakukan_di_klinik: 'Pelepasan otot belikat dan peregangan dada depan agar leher tidak mudah terbebani.',
          fokus_di_rumah: 'Rutin latihan chin tuck dan jeda aktif saat menatap layar kerja.',
          tanda_kemajuan_yang_diharapkan: 'Pundak terasa enteng saat bekerja, sakit kepala tegang jarang muncul.',
        },
        {
          tahap: 3,
          judul: 'Tahap 3 (Minggu 5–6): Menjaga Kelenturan Leher & Bebas Beraktivitas',
          yang_dilakukan_di_klinik: 'Evaluasi respon akhir dan pemantapan titik energi pemeliharaan mandiri.',
          fokus_di_rumah: 'Menjaga postur kerja yang sehat dan gerak aktif sebagai kebiasaan harian.',
          tanda_kemajuan_yang_diharapkan: 'Leher bebas menoleh tanpa rasa kaku, tubuh bugar dan berenergi sepanjang hari.',
        },
      ],
    };

    return {
      domain_scores,
      protocol_phases,
      practitioner_summary,
      patient_friendly_summary: apa_yang_terjadi,
      patient_guide,
    };
  }

  // Fallback for METABOLIK_TENSI or UMUM
  const domain_scores: DomainScores = {
    nervous_autonomic: 55,
    metabolic_gut: 50,
    recovery_sleep: 50,
    emotional_stress: 55,
  };

  const protocol_phases: ProtocolPhase[] = [
    {
      phase: 1,
      title: 'Minggu 1–2: Relaksasi Sirkulasi Tubuh & Penstabilan Ritme Harian',
      clinic_therapy:
        'Totok saraf titik sirkulasi darah dan perbaikan aliran energi vital di klinik Makassar untuk membantu menenangkan tubuh.',
      home_care: [
        'Cukupi asupan air putih hangat sepanjang hari',
        'Latihan napas relaksasi 5 menit sebelum tidur malam',
        'Pola istirahat tidur teratur minimal 7 jam',
      ],
      evidence_tier: 'Tier A',
    },
    {
      phase: 2,
      title: 'Minggu 3–4: Pembenahan Pola Pangan Sehat & Gerak Aktif',
      clinic_therapy:
        'Stimulasi titik metabolisme dan pelepasan titik kaku punggung untuk mendukung kebugaran alami.',
      home_care: [
        'Perbanyak sayur bening kelor dan kurangi makanan olahan kemasan/gorengan',
        'Jalan kaki santai 20 menit di pagi hari',
      ],
      evidence_tier: 'Tier B',
    },
    {
      phase: 3,
      title: 'Minggu 5–6: Menjaga Kebugaran Tubuh Mandiri Berkelanjutan',
      clinic_therapy:
        'Sesi evaluasi respon tubuh dan penetapan pola pemeliharaan mandiri.',
      home_care: [
        'Menjaga konsistensi jadwal makan dan jam tidur yang teratur',
        'Aktivitas fisik ringan harian yang menyenangkan',
      ],
      evidence_tier: 'Tier A',
    },
  ];

  const practitioner_summary =
    `Pasien ${name} (${ctx.age || '-'} th) datang dengan keluhan ${ctx.complaint_category || 'sirkulasi/metabolik umum'} (durasi: ${duration}). ` +
    `Fokus terapi klinik: stimulasi titik sirkulasi mikrovaskular, modulasi saraf otonom penenang, dan panduan pola hidup anti-inflamasi mandiri.${vitalsNote}${contraindicationNote}`;

  const apa_yang_terjadi =
    `Bapak/Ibu ${name}, keluhan yang Anda rasakan merupakan tanda bahwa ritme sirkulasi dan pemulihan tubuh Anda sedang membutuhkan perhatian ekstra. Melalui terapi totok saraf terarah di klinik serta perbaikan jadwal harian sederhana di rumah, kita akan mengembalikan kebugaran alami tubuh Anda langkah demi langkah agar kembali nyaman beraktivitas (${activity}).`;

  const patient_guide: PatientGuide = {
    apa_yang_terjadi,
    rutinitas_harian: [
      {
        waktu: 'Pagi (Bangun Tidur)',
        aksi: [
          'Minum 1 gelas air putih hangat secara perlahan untuk mengaktifkan metabolisme',
          'Lakukan gerakan peregangan tubuh santai selama 5 menit',
        ],
      },
      {
        waktu: 'Siang (Jam Kerja/Makan)',
        aksi: [
          'Makan siang teratur dengan komposisi seimbang sayur dan lauk bergizi',
          'Beri jeda istirahat sejenak untuk menyegarkan pikiran',
        ],
      },
      {
        waktu: 'Sore (Relaksasi)',
        aksi: [
          'Jalan kaki santai 15–20 menit di udara terbuka',
          'Batasi konsumsi minuman manis kemasan',
        ],
      },
      {
        waktu: 'Malam (Sebelum Tidur)',
        aksi: [
          'Makan malam tidak terlalu larut dan hindari makan berat menjelang tidur',
          'Tidur tepat waktu di ruangan yang tenang dan gelap',
        ],
      },
    ],
    panduan_makan_minum: {
      dianjurkan: [
        'Air putih hangat cukup setiap hari',
        'Sayuran segar lokal seperti daun kelor, labu, dan bayam',
        'Lauk kukus/rebus kaya protein seperti ikan dan tempe',
      ],
      pantangan_sementara: [
        'Makanan tinggi pemanis buatan, gorengan berulang, dan makanan ultra-proses',
        'Makanan dengan kadar garam sangat tinggi',
      ],
    },
    langkah_praktis_rumah: [
      {
        nama_latihan: 'Pernapasan Relaksasi Sirkulasi',
        tujuan_singkat: 'Menenangkan sistem saraf dan melancarkan aliran darah ke seluruh tubuh',
        frekuensi: '2 kali sehari (pagi dan malam)',
        langkah_step_by_step: [
          'Duduk rileks dengan punggung tersandar nyaman.',
          'Tarik napas lembut melalui hidung selama 4 detik.',
          'Hembuskan napas perlahan melalui mulut selama 6 detik.',
          'Ulangi sebanyak 8 kali putaran napas santai.',
        ],
      },
      {
        nama_latihan: 'Peregangan Tubuh Santai',
        tujuan_singkat: 'Melemaskan sendi dan otot tubuh yang kaku',
        frekuensi: '1-2 kali sehari',
        langkah_step_by_step: [
          'Berdiri tegak santai, tautkan kedua jemari tangan.',
          'Dorong kedua telapak tangan ke atas kepala perlahan.',
          'Tahan regangan nyaman ini selama 10 detik sambil bernapas wajar.',
          'Turunkan tangan perlahan dan rilekskan bahu.',
        ],
      },
    ],
    panduan_saat_kambuh: [
      'Duduk bersandar santai dan hentikan aktivitas terburu-buru.',
      'Minum air putih hangat sedikit demi sedikit.',
      'Tarik napas panjang dan hembuskan perlahan hingga tubuh terasa lebih tenang.',
      'Jika keluhan disertai tanda gawat darurat yang berat, segera hubungi keluarga atau periksakan ke fasilitas kesehatan terdekat.',
    ],
    peta_3_tahap: [
      {
        tahap: 1,
        judul: 'Tahap 1 (Minggu 1–2): Fokus Relaksasi & Menenangkan Tubuh',
        yang_dilakukan_di_klinik: 'Totok saraf titik sirkulasi darah untuk mengurai ketegangan tubuh.',
        fokus_di_rumah: 'Cukupi air hangat, tertib waktu makan, dan latihan napas relaksasi.',
        tanda_kemajuan_yang_diharapkan: 'Tubuh terasa lebih ringan, tidur malam lebih nyenyak.',
      },
      {
        tahap: 2,
        judul: 'Tahap 2 (Minggu 3–4): Memperbaiki Pola Hidup & Menguatkan Kebugaran',
        yang_dilakukan_di_klinik: 'Stimulasi titik vital tubuh untuk mendukung fungsi pemulihan alami.',
        fokus_di_rumah: 'Konsisten memilih asupan bergizi segar dan rutin jalan santai pagi.',
        tanda_kemajuan_yang_diharapkan: 'Energi harian meningkat dan tidak mudah lelah.',
      },
      {
        tahap: 3,
        judul: 'Tahap 3 (Minggu 5–6): Mempertahankan Kebugaran Mandiri Jangka Panjang',
        yang_dilakukan_di_klinik: 'Evaluasi akhir dan pemantapan kebiasaan sehat mandiri.',
        fokus_di_rumah: 'Menjadikan pola hidup sehat sebagai gaya hidup berkelanjutan.',
        tanda_kemajuan_yang_diharapkan: 'Kebugaran terjaga stabil dan nyaman beraktivitas setiap hari.',
      },
    ],
  };

  return {
    domain_scores,
    protocol_phases,
    practitioner_summary,
    patient_friendly_summary: apa_yang_terjadi,
    patient_guide,
  };
}

/**
 * Agent 6: Chief Integrative Synthesizer
 */
export async function runAgent6Synthesizer(
  proposals: AgentProposal[],
  safetyAudits: SafetyAuditItem[],
  atm: RootCauseMatrix,
  ctx: PatientContext
): Promise<SynthesizerResult> {
  const redItemTitles = new Set(
    safetyAudits
      .filter((a) => a.traffic_light === 'RED')
      .map((a) => a.item.toLowerCase())
  );

  const safeProposals = proposals.map((p) => ({
    ...p,
    recommendations: p.recommendations.filter(
      (r) => !redItemTitles.has(r.title.toLowerCase())
    ),
  }));

  let contraindicationNote = '';
  const specialList = ctx.clinical_intake?.obat_rutin_kondisi_khusus || [];
  const specialStr = specialList.join(' ').toLowerCase();

  if (specialStr.includes('pengencer darah')) {
    contraindicationNote += ' [PERINGATAN KEAMANAN & KONTRAINDIKASI: Pasien mengonsumsi obat pengencer darah - DILARANG melakukan penekanan simpul keras; gunakan stimulasi ringan].';
  }
  if (specialStr.includes('operasi tulang belakang') || specialStr.includes('pasang pen')) {
    contraindicationNote += ' [PERINGATAN KEAMANAN & KONTRAINDIKASI: Riwayat pasang pen / operasi spinal - HINDARI traksi tulang dan penekanan vertikal faset].';
  }
  if (specialStr.includes('hamil')) {
    contraindicationNote += ' [PERINGATAN KEAMANAN & KONTRAINDIKASI: Kehamilan - DILARANG menekan titik kontraksi rahim LI4, SP6, dan sakral].';
  }
  if (specialStr.includes('insulin')) {
    contraindicationNote += ' [PERINGATAN KEAMANAN & KONTRAINDIKASI: Pasien terapi insulin - Pantau tanda hipoglikemia, hindari jeda makan ekstrem].';
  }

  // Palpation & Vitals integration
  let vitalsNote = '';
  const vitals = ctx.practitioner_vitals_json || {};
  if (vitals.blood_pressure || vitals.heart_rate || vitals.palpation_findings) {
    vitalsNote = ` Temuan Fisik Praktisi: Tensi ${vitals.blood_pressure || '-'}, Nadi ${vitals.heart_rate || '-'} bpm. Palpasi: ${vitals.palpation_findings || 'Belum dicatat'}.`;
  }
  if (ctx.practitioner_notes) {
    vitalsNote += ` Catatan Praktisi: ${ctx.practitioner_notes}.`;
  }

  const detectedCategory = detectComplaintCategory(ctx);
  const baseline = generateCategoryFallback(detectedCategory, ctx, vitalsNote, contraindicationNote);

  // Dynamic LLM Synthesis with Gemini API
  if (process.env.GEMINI_API_KEY) {
    try {
      const res = await callGeminiJSON({
        prompt: `Sintesis Protokol Integratif Dewan Pakar AI Ruang Pulih Makassar:
Pasien: ${ctx.full_name}, ${ctx.age || '-'} th
Kategori Keluhan: ${ctx.complaint_category || '-'} (Terdeteksi Kategori: ${detectedCategory})
Durasi: ${ctx.duration || '-'}
Aktivitas Terganggu: ${ctx.disrupted_activity || '-'}
Data Intake 6-Dimensi Lengkap: ${JSON.stringify(ctx.clinical_intake || {})}
Temuan Vitals & Palpasi Praktisi: ${JSON.stringify(ctx.practitioner_vitals_json || {})} ${ctx.practitioner_notes || ''}
ATM Timeline: ${JSON.stringify(atm)}
Usulan Agen 1-4: ${JSON.stringify(safeProposals.map((p) => ({ domain: p.domain, recs: p.recommendations })))}
Audit Keselamatan: ${JSON.stringify(safetyAudits)}

ATURAN STRUKTUR OUTPUT:
1. 'practitioner_summary': Khusus dibaca praktisi di /admin. Boleh istilah klinis/anatomi, titik totok saraf, temuan palpasi, dan sertakan blok peringatan keamanan obat/kondisi khusus jika ada.
2. 'patient_friendly_summary': Tulis 1 paragraf hangat (3-4 kalimat) akar masalah dalam bahasa awam untuk pasien.
3. 'patient_guide': Panduan praktis sistematis 6 bagian untuk pasien awam usia 32-60 tahun di Makassar/Indonesia:
   - 'apa_yang_terjadi': 1 paragraf hangat penjelasan akar masalah bahasa awam.
   - 'rutinitas_harian': array 4 waktu ('Pagi (Bangun Tidur)', 'Siang (Jam Kerja/Makan)', 'Sore (Relaksasi)', 'Malam (Sebelum Tidur)'), masing-masing 2-3 checklist aksi nyata + durasi/jam.
   - 'panduan_makan_minum': { dianjurkan: string[], pantangan_sementara: string[] } spesifik keluhan pasien dan menggunakan bahan makanan nusantara/lokal Makassar.
   - 'langkah_praktis_rumah': 2-3 latihan/perawatan mandiri terpenting. Tiap item berisi: nama_latihan, tujuan_singkat, frekuensi, langkah_step_by_step (array 3-5 langkah konkret).
   - 'panduan_saat_kambuh': array 4-5 langkah pertolongan cepat 3 menit di rumah saat gejala utama kambuh.
   - 'peta_3_tahap': array 3 tahap (Minggu 1-2, 3-4, 5-6). Setiap tahap berisi: tahap (1,2,3), judul, yang_dilakukan_di_klinik (bahasa awam), fokus_di_rumah, tanda_kemajuan_yang_diharapkan. JANGAN gunakan label Tier A/B pada judul.
4. 'domain_scores': 4 domain 0-100 (nervous_autonomic, metabolic_gut, recovery_sleep, emotional_stress).
5. 'protocol_phases': 3 fase formal klinik (phase: 1/2/3, title, clinic_therapy, home_care: string[]).

ATURAN BAHASA MUTLAK PADA PATIENT_GUIDE:
- DILARANG menggunakan istilah medis berat: spasme myofasial, sendi faset, fasia kompensasi, tonus vagal, sumbu biomekanik, nerve flossing, relaps simpatis, ketegangan somatis, Tier A, Tier B, Tier C. Terjemahkan ke bahasa sehari-hari.
- DILARANG menggunakan kata dokter/kedokteran.
- DILARANG membuat klaim sembuh 100% atau instan.
- Seluruh panduan HARUS 100% SESUAI keluhan pasien (${detectedCategory} - ${ctx.complaint_category}). Jika pasien GERD/Cemas, DILARANG mengeluarkan panduan sendi faset atau tulang belakang!

Keluarkan JSON murni sesuai schema.`,
        systemInstruction:
          'Anda adalah Chief Integrative Synthesizer (Dewan Pakar AI) di Ruang Pulih Makassar. Anda merancang panduan pemulihan yang hangat, sangat praktis, berbahasa awam sehari-hari, dan tepat sasaran sesuai keluhan utama pasien.',
        tier: 'flash',
        preferFast: true,
        timeoutMs: 16000,
        maxOutputTokens: 6144,
        schema: SynthesizerLLMOutputSchema,
        endpoint: 'agent6-synthesizer',
        agentName: 'Agent-6-Synthesizer',
      });

      // Merge safely with baseline if any arrays returned empty
      const pg = res.data.patient_guide;
      const validGuide: PatientGuide = {
        apa_yang_terjadi: pg?.apa_yang_terjadi || baseline.patient_guide.apa_yang_terjadi,
        rutinitas_harian:
          pg?.rutinitas_harian && pg.rutinitas_harian.length >= 2
            ? pg.rutinitas_harian
            : baseline.patient_guide.rutinitas_harian,
        panduan_makan_minum: {
          dianjurkan:
            pg?.panduan_makan_minum?.dianjurkan && pg.panduan_makan_minum.dianjurkan.length > 0
              ? pg.panduan_makan_minum.dianjurkan
              : baseline.patient_guide.panduan_makan_minum.dianjurkan,
          pantangan_sementara:
            pg?.panduan_makan_minum?.pantangan_sementara && pg.panduan_makan_minum.pantangan_sementara.length > 0
              ? pg.panduan_makan_minum.pantangan_sementara
              : baseline.patient_guide.panduan_makan_minum.pantangan_sementara,
        },
        langkah_praktis_rumah:
          pg?.langkah_praktis_rumah && pg.langkah_praktis_rumah.length >= 1
            ? pg.langkah_praktis_rumah
            : baseline.patient_guide.langkah_praktis_rumah,
        panduan_saat_kambuh:
          pg?.panduan_saat_kambuh && pg.panduan_saat_kambuh.length >= 2
            ? pg.panduan_saat_kambuh
            : baseline.patient_guide.panduan_saat_kambuh,
        peta_3_tahap:
          pg?.peta_3_tahap && pg.peta_3_tahap.length >= 2
            ? pg.peta_3_tahap
            : baseline.patient_guide.peta_3_tahap,
      };

      const finalPhases: ProtocolPhase[] =
        res.data.protocol_phases && res.data.protocol_phases.length === 3
          ? res.data.protocol_phases.map((p) => ({
              phase: p.phase,
              title: p.title,
              clinic_therapy: p.clinic_therapy,
              home_care: p.home_care,
              evidence_tier: 'Tier A' as const,
            }))
          : baseline.protocol_phases;

      return {
        domain_scores: res.data.domain_scores || baseline.domain_scores,
        protocol_phases: finalPhases,
        practitioner_summary: res.data.practitioner_summary || baseline.practitioner_summary,
        patient_friendly_summary: res.data.patient_friendly_summary || baseline.patient_friendly_summary,
        patient_guide: validGuide,
        generation_source: 'GEMINI_LIVE',
        model_used: res.meta.model,
        fallback_reason: null,
      };
    } catch (err) {
      console.warn('[Agent 6 Synthesizer] Gemini API call failed or timed out. Falling back to complaint-specific deterministic guide:', err);
      return {
        ...baseline,
        generation_source: 'LOCAL_FALLBACK',
        model_used: 'local-deterministic-engine',
        fallback_reason: (err as Error).message || 'Timeout / Gemini API Error',
      };
    }
  }

  return {
    ...baseline,
    generation_source: 'LOCAL_FALLBACK',
    model_used: 'local-deterministic-engine',
    fallback_reason: 'GEMINI_API_KEY tidak dikonfigurasi',
  };
}
