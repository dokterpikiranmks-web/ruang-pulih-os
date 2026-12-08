/**
 * Ruang Pulih OS V3 — Klinik Totok Saraf & Metabolik Clinical Knowledge Graph
 *
 * Berisi:
 * 1. Peta kausal biomekanika & neuromuskular (lokasi + sifat rasa + tes gerak + palpasi -> titik WHO / Travell-Simons & teknik aman).
 * 2. Matriks interaksi obat aktif terhadap batas tekanan totok & keamanan herbal Nusantara (takaran gram/sdm/ml eksak).
 * 3. Panduan pola makan harian khas Makassar yang realistis dan mudah dijangkau.
 *
 * KEPATUHAN: 0 kata terlarang, 0 klaim absolut, gelar resmi: Ahmad Jawahir Zain, CHt.
 */

import type {
  TotokLifestyleData,
  TotokObjectiveData,
  TotokSafetyData,
  TotokSubjectiveData,
} from '@/lib/clinic/encounters';

export interface BiomechanicalRegionRule {
  region: string;
  primaryMechanism: string;
  secondaryMechanism: string;
  keyPoints: string[];
  safeTechniques: string[];
  forbiddenZones: string[];
  correctiveExercises: Array<{
    name: string;
    dosage: string;
    purpose: string;
  }>;
  retestMoveMin55: string;
}

export interface DrugSafetyRule {
  medicationClass: string;
  maxPressureScale10: string;
  touchAdjustment: string;
  herbalInteractionNote: string;
  spacingRule: string;
}

export const TOTOK_BIOMECHANICAL_MAP: Record<string, BiomechanicalRegionRule> = {
  'Leher/Bahu': {
    region: 'Leher/Bahu',
    primaryMechanism:
      'Hipertonus upper trapezius & levator scapulae akibat postur forward-head yang menekan jalur saraf servikal C5–C7.',
    secondaryMechanism:
      'Ketegangan fascia suboksipital yang memicu nyeri alih ke puncak bahu dan pelipis.',
    keyPoints: ['GB21 (Jianjing — teknik cubit lembut)', 'GB20 (Fengchi — suboksipital)', 'SI11 (Tianzong — infraspinatus)', 'LI4 (Hegu — distal pelepas ketegangan)'],
    safeTechniques: ['Ischemic compression 15–20 detik skala 5/10', 'Myofascial release sepanjang tepi atas skapula', 'Passive neck lateral stretch lembut'],
    forbiddenZones: ['Arteri karotis leher depan (trigonum karotikum)', 'Penekanan keras langsung pada prosesus spinosus C1–C7'],
    correctiveExercises: [
      {
        name: 'Chin Tuck Dinding (Koreksi Leher Maju)',
        dosage: '10 repetisi × tahan 5 detik, 2× sehari (pagi & sore)',
        purpose: 'Mengurangi beban tarikan pada otot suboksipital dan servikal C5–C7',
      },
      {
        name: 'Scapular Wall Slide',
        dosage: '8 repetisi pelan × 2 set',
        purpose: 'Membuka bahu membungkuk dan merilekskan upper trapezius',
      },
    ],
    retestMoveMin55: 'Tes menoleh kiri-kanan & angkat bahu 180° sambil bandingkan kelonggaran rentang gerak vs menit ke-0.',
  },
  'Pinggang Bawah': {
    region: 'Pinggang Bawah',
    primaryMechanism:
      'Spasme protektif quadratus lumborum & erector spinae L4–S1 dengan potensi iritasi saraf skiatika bila disertai rasa menjalar.',
    secondaryMechanism:
      'Pemendekan otot psoas dan gluteus medius akibat duduk berkepanjangan sehingga panggul terkunci.',
    keyPoints: ['BL23 (Shenshu — paraspinal L2)', 'BL25 (Dachangshu — paraspinal L4)', 'GB30 (Huantiao — piriformis lateral)', 'BL40 (Weizhong — fosa poplitea lembut)'],
    safeTechniques: ['Sustained myofascial release paraspinal (hindari tulang belakang tengah)', 'Ischemic compression titik piriformis skala 5–6/10', 'Decompression gentle pelvic rocking'],
    forbiddenZones: ['Penekanan vertikal keras langsung di atas tulang belakang lumbal/diskus menonjol', 'Manuver bunyi (HVLA thrust) saat nyeri akut'],
    correctiveExercises: [
      {
        name: 'Cat-Cow Napas Lambat',
        dosage: '10 siklus lambat (4 detik tarik, 6 detik hembus), pagi bangun tidur',
        purpose: 'Melumasi sendi faset lumbal dan meredakan kekakuan pagi hari',
      },
      {
        name: 'Supine Piriformis / Knee-to-Chest Ringan',
        dosage: 'Tahan 25 detik per sisi × 2 kali sebelum tidur',
        purpose: 'Mengurai jepitan otot bokong pada jalur saraf skiatika',
      },
    ],
    retestMoveMin55: 'Tes membungkuk ke depan (jarak ujung jari ke lutut/lantai) & tes bangun dari posisi duduk tanpa nyeri menyentak.',
  },
  'Bokong/Paha': {
    region: 'Bokong/Paha',
    primaryMechanism:
      'Sindrom ketegangan piriformis & gluteus medius yang mengiritasi serabut saraf iskiadikus menuju paha belakang.',
    secondaryMechanism:
      'Ketegangan hamstring proksimal dan kompensasi panggul asimetris saat berdiri/duduk.',
    keyPoints: ['GB30 (Huantiao — piriformis)', 'BL36 (Chengfu — lipatan gluteal)', 'GB34 (Yanglingquan — lateral lutut)', 'BL57 (Chengshan — tengah betis)'],
    safeTechniques: ['Myofascial release gluteus dengan tekanan bertahap 30 detik', 'Trigger point release piriformis dengan napas dalam', 'Gentle nerve gliding pasif'],
    forbiddenZones: ['Tekanan menyentak langsung pada jalur saraf skiatika saat kesetrum/baal tajam'],
    correctiveExercises: [
      {
        name: 'Figure-4 Glute Release Terlentang',
        dosage: 'Tahan 30 detik per sisi × 2 set sore hari',
        purpose: 'Melonggarkan piriformis yang menjepit jalur saraf ke paha',
      },
      {
        name: 'Sciatic Nerve Flossing Duduk',
        dosage: '10 ayunan pelan tanpa memicu nyeri tajam, 1× sehari',
        purpose: 'Membantu saraf meluncur mulus tanpa tarikan mendadak',
      },
    ],
    retestMoveMin55: 'Tes angkat kaki lurus (SLR ringan) & jongkok seperempat untuk membandingkan tarikan di bokong/paha.',
  },
  'Punggung Atas': {
    region: 'Punggung Atas',
    primaryMechanism:
      'Trigger point rhomboid & trapezius tengah akibat bahu membulat saat bekerja/menyetir berjam-jam.',
    secondaryMechanism:
      'Kekakuan segmen torakal T4–T8 yang membatasi ekspansi napas dada.',
    keyPoints: ['BL13–BL17 (Paraspinal torakal medial skapula)', 'SI11 (Tianzong)', 'GB21 (Jianjing)'],
    safeTechniques: ['Stripping myofascial sejajar tepi medial skapula', 'Ischemic compression 20 detik sambil pasien hembus napas panjang'],
    forbiddenZones: ['Tekanan keras pada tulang rusuk melayang atau tulang belikat yang menonjol'],
    correctiveExercises: [
      {
        name: 'Open-Book Thoracic Rotation',
        dosage: '8 repetisi per sisi × 2 set, 1× sehari',
        purpose: 'Membuka segmen torakal yang kaku dan meredakan pegal belikat',
      },
    ],
    retestMoveMin55: 'Tes tarik napas dalam + putar bahu kanan-kiri sambil menilai rasa plong di antara tulang belikat.',
  },
  'Lutut/Betis': {
    region: 'Lutut/Betis',
    primaryMechanism:
      'Ketegangan tendon kuadrisep, otot gastrocnemius, dan ketidakseimbangan tarikan tempurung lutut (patellofemoral).',
    secondaryMechanism:
      'Stagnasi sirkulasi tungkai bawah akibat berdiri lama atau kelebihan beban lutut.',
    keyPoints: ['ST36 (Zusanli — 4 jari bawah lutut lateral)', 'SP9 (Yinlingquan — medial lutut)', 'GB34 (Yanglingquan)', 'BL57 (Chengshan — betis)'],
    safeTechniques: ['Drainase lembut arah proksimal (bawah ke atas)', 'Myofascial release betis dan paha depan tanpa menekan sendi lutut bengkak'],
    forbiddenZones: ['Sendi lutut yang sedang bengkak/merah/hangat (dilarang ditekan langsung)', 'Lipatan belakang lutut dalam (arteri poplitea)'],
    correctiveExercises: [
      {
        name: 'Isometric Quad Set (Kencangkan Paha Tanpa Tekuk Lutut)',
        dosage: '10 repetisi × tahan 6 detik, 2× sehari',
        purpose: 'Menguatkan penyangga tempurung lutut tanpa menggesek tulang rawan',
      },
      {
        name: 'Calf Wall Stretch Ringan',
        dosage: 'Tahan 25 detik per kaki × 2 set',
        purpose: 'Mengurangi tarikan kaku betis terhadap sendi lutut dan tumit',
      },
    ],
    retestMoveMin55: 'Tes tekuk-lurus lutut & bangun dari kursi perlahan untuk mengukur berkurangnya rasa kaku/ngilu.',
  },
  'Kaki/Telapak': {
    region: 'Kaki/Telapak',
    primaryMechanism:
      'Ketegangan plantar fascia dan neuropati perifer ringan / sirkulasi mikro ujung kaki yang melambat.',
    secondaryMechanism:
      'Ketegangan otot tibialis posterior dan betis bawah yang menarik tumit saat melangkah pertama kali di pagi hari.',
    keyPoints: ['KI1 (Yongquan — cekungan telapak lembut)', 'LV3 (Taichong — punggung kaki)', 'SP6 (Sanyinjiao — 4 jari atas mata kaki dalam)', 'BL60 (Kunlun)'],
    safeTechniques: ['Drainase lembut punggung & telapak kaki', 'Myofascial release lengkung telapak skala 3–4/10 (ekstra lembut bila riwayat gula darah tinggi)'],
    forbiddenZones: ['Area luka terbuka, lecet diabetik, atau kulit kebas total (hindari tekanan keras/alat panas)'],
    correctiveExercises: [
      {
        name: 'Towel Scrunch & Ankle Pump',
        dosage: '15 pompa pergelangan kaki + 10 tarikan handuk pagi hari sebelum turun ranjang',
        purpose: 'Melancarkan sirkulasi mikro telapak dan menyiapkan plantar fascia',
      },
    ],
    retestMoveMin55: 'Tes berdiri menapak penuh & berjalan 5 langkah di ruang terapi untuk menilai rasa kebas/nyeri tumit.',
  },
  'Kepala/Pusing': {
    region: 'Kepala/Pusing',
    primaryMechanism:
      'Tension-type headache servikogenik akibat spasme otot suboksipital dan ketegangan rahang/pelipis.',
    secondaryMechanism:
      'Aktivasi saraf simpatis berlebih (kurang tidur/stres) yang menyempitkan aliran oksigenasi otot leher atas.',
    keyPoints: ['GB20 (Fengchi — cekungan dasar tengkorak)', 'Yintang (antara alis — tekan super lembut)', 'Taiyang (pelipis — usap memutar lembut)', 'LI4 (Hegu)'],
    safeTechniques: ['Suboccipital cradle release (tahan lembut 45 detik)', 'Drainase kranial ritmis pelan'],
    forbiddenZones: ['Tekanan kuat di pelipis atau manipulasi leher mendadak'],
    correctiveExercises: [
      {
        name: 'Physiological Sigh (2 Tarik Hidung + 1 Hembus Panjang Mulut)',
        dosage: '6 siklus pelan saat kepala mulai terasa berat atau sebelum tidur',
        purpose: 'Menurunkan tonus saraf simpatis dan merilekskan ketegangan suboksipital',
      },
    ],
    retestMoveMin55: 'Tes menoleh perlahan kanan-kiri & evaluasi kejernihan kepala/mata saat duduk tegak.',
  },
  'Ulu Hati/Dada': {
    region: 'Ulu Hati/Dada',
    primaryMechanism:
      'Ketegangan diafragma dan refleks viserosomatik lambung-saraf vagus (GERD/dispepsia fungsional) yang menjalar ke dada & punggung tengah.',
    secondaryMechanism:
      'Pola napas dada dangkal kronis yang membuat otot interkostal dan ulu hati terus tegang.',
    keyPoints: ['PC6 (Neiguan — 3 jari atas lipatan pergelangan dalam)', 'CV12 (Zhongwan — sentuhan hangat super lembut, BUKAN tekan dalam)', 'ST36 (Zusanli)', 'BL21 (Weishu — punggung tengah)'],
    safeTechniques: ['Diaphragmatic release super lembut searah hembusan napas', 'Totok distal PC6 & ST36 untuk meredakan mual/begah'],
    forbiddenZones: ['Tekanan dalam di ulu hati bila baru makan (<2 jam) atau ada nyeri dada akut/sesak'],
    correctiveExercises: [
      {
        name: 'Napas Diafragma 4-6 (Tangan di Perut)',
        dosage: '5 menit setelah bangun tidur & 30 menit sebelum tidur',
        purpose: 'Mengendurkan kejang diafragma dan menenangkan refleks asam lambung via saraf vagus',
      },
    ],
    retestMoveMin55: 'Tes tarik napas penuh dari perut sambil menilai rasa plong di ulu hati dan punggung tengah.',
  },
};

export const DRUG_SAFETY_MATRIX: Record<string, DrugSafetyRule> = {
  'Pengencer Darah': {
    medicationClass: 'Pengencer Darah (Aspirin/Clopidogrel/Warfarin)',
    maxPressureScale10: 'Maksimal 3–4/10 (Tekanan Lembut — Risiko Memar Tinggi)',
    touchAdjustment: 'Dilarang kerokan, bekam basah, atau tekanan dalam yang menimbulkan memar subkutan.',
    herbalInteractionNote: 'HINDARI jahe dosis tinggi, kunyit pekat, bawang putih mentah, dan ginkgo karena berpotensi menambah efek pengenceran darah.',
    spacingRule: 'Bila konsumsi minuman hangat netral (daun pandan/serai ringan), beri jeda minimal 2 jam dari obat rutin.',
  },
  'Obat Tensi': {
    medicationClass: 'Obat Tensi (Antihipertensi)',
    maxPressureScale10: 'Maksimal 4–5/10 (Ritmis Pelan, Bantu Transisi Bangun Perlahan)',
    touchAdjustment: 'Minta pasien duduk 1–2 menit sebelum berdiri pasca terapi untuk mencegah pusing ortostatik.',
    herbalInteractionNote: 'Hindari akar manis (licorice) dan hindari dosis herbal penurun tensi ekstrem (seledri pekat berlebih) agar tensi tidak turun terlalu drastis.',
    spacingRule: 'Beri jeda minimal 2 jam antara minuman herbal ringan dan jadwal minum obat tensi; jangan hentikan obat sepihak.',
  },
  'Obat Gula/Insulin': {
    medicationClass: 'Obat Gula / Insulin',
    maxPressureScale10: 'Maksimal 4/10 pada Tungkai & Telapak Kaki (Cek Sensasi Kebas)',
    touchAdjustment: 'Periksa integritas kulit kaki sebelum menyentuh; hindari gesekan keras bila ada neuropati/kebas.',
    herbalInteractionNote: 'Hati-hati kombinasi pare/brotowali/kayu manis dosis tinggi agar gula darah tidak anjlok mendadak (hipoglikemia).',
    spacingRule: 'Pastikan pasien sudah makan 1–2 jam sebelum sesi terapi; beri jeda 2 jam dari obat gula.',
  },
  'Obat Lambung': {
    medicationClass: 'Obat Lambung (PPI/Antasida/Sukralfat)',
    maxPressureScale10: 'Maksimal 3/10 pada Area Ulu Hati/Perut Atas',
    touchAdjustment: 'Fokuskan pelepasan ketegangan di punggung torakal (BL20–BL21) dan titik distal PC6 + ST36.',
    herbalInteractionNote: 'HINDARI jahe merah pedas, lada hitam, jeruk nipis saat perut kosong, dan kopi hitam. Pilih kunyit segar rebus lembut atau air hangat tajin/temulawak ringan setelah makan.',
    spacingRule: 'Minum setelah makan ringan dan beri jeda minimal 2 jam dari obat lambung.',
  },
  'Pereda Nyeri/Kortikosteroid': {
    medicationClass: 'Pereda Nyeri (NSAID) / Kortikosteroid',
    maxPressureScale10: 'Maksimal 3–4/10 (Hati-hati Kulit Tipis & Ambang Nyeri Tersamar)',
    touchAdjustment: 'Obat pereda nyeri menyamarkan sinyal sakit asli — jangan memaksa tekanan keras karena pasien bisa tidak merasakan batas cedera jaringan.',
    herbalInteractionNote: 'Pilih seduhan ramah lambung (kunyit 1 ruas + madu 1 sdt setelah makan); hindari herbal bersifat iritatif lambung.',
    spacingRule: 'Beri jeda minimal 2 jam dari konsumsi obat pereda nyeri/steroid.',
  },
};

export const MAKASSAR_REALISTIC_MEAL_GUIDE = {
  pagi: 'Nasi hangat porsi sedang (1 centong) atau bubur beras merah + ikan bolu/kembung kukus/pindang kuning bening + sayur bening daun kelor atau bayam (hindari gorengan tepung pagi hari).',
  siang: 'Nasi secukupnya + ikan bakar/kuah pallumara segar tanpa santan kental + tumis kangkung/labu siam sedikit minyak + 2 potong tempe/tahu kukus atau panggang.',
  malam: 'Porsi ringan maksimal pukul 19.30 WITA: sup ayam kampung bening dengan wortel & kentang, atau ikan kuah asam bening + sayur bening (kurangi coto/konro berlemak pekat & mie instan malam hari).',
  hidrasi: 'Minum air hangat 250 ml saat bangun tidur, 1 gelas 30 menit sebelum makan (bukan bersamaan banyak air saat makan), target bertahap 1,5–2 liter sesuai kondisi ginjal/jantung.',
};

export interface TotokKnowledgeContext {
  subjective: Partial<TotokSubjectiveData>;
  objective: Partial<TotokObjectiveData>;
  safety: Partial<TotokSafetyData>;
  lifestyle: Partial<TotokLifestyleData>;
}

/**
 * Selects grounded biomechanical rules, drug constraints, and Nusantara herbal guidance
 * tailored directly to this specific patient's 4-step assessment data.
 */
export function buildTotokGroundedBrief(ctx: TotokKnowledgeContext): {
  matchedRegions: BiomechanicalRegionRule[];
  matchedDrugs: DrugSafetyRule[];
  hasHardRedFlag: boolean;
  redFlagReasons: string[];
  recommendedHerbal: { name: string; recipe: string; timing: string; safetyNote: string };
} {
  const locations = Array.isArray(ctx.subjective.locations) && ctx.subjective.locations.length > 0
    ? ctx.subjective.locations
    : ['Pinggang Bawah'];

  const matchedRegions: BiomechanicalRegionRule[] = [];
  for (const loc of locations) {
    const found = TOTOK_BIOMECHANICAL_MAP[loc];
    if (found) matchedRegions.push(found);
  }
  if (matchedRegions.length === 0) {
    matchedRegions.push(TOTOK_BIOMECHANICAL_MAP['Pinggang Bawah']);
  }

  const meds = Array.isArray(ctx.safety.regular_medications) ? ctx.safety.regular_medications : [];
  const matchedDrugs: DrugSafetyRule[] = meds
    .map((m) => DRUG_SAFETY_MATRIX[m])
    .filter((r): r is DrugSafetyRule => Boolean(r));

  const redFlagReasons: string[] = Array.isArray(ctx.safety.red_flags)
    ? [...ctx.safety.red_flags]
    : [];

  // Also check objective vital extremes as clinical safety brakes
  const sys = ctx.objective.systolic_bp ?? null;
  const dia = ctx.objective.diastolic_bp ?? null;
  const gds = ctx.objective.blood_sugar_mgdl ?? null;
  if ((sys !== null && sys >= 180) || (dia !== null && dia >= 110)) {
    redFlagReasons.push(`Tekanan darah sangat tinggi (${sys}/${dia} mmHg)`);
  }
  if (gds !== null && (gds < 70 || gds > 300)) {
    redFlagReasons.push(`Gula darah ekstrem (${gds} mg/dL)`);
  }

  const hasHardRedFlag = Boolean(ctx.safety.has_red_flag) || redFlagReasons.length > 0;

  // Drug-safe Nusantara herbal recommendation with exact grams/sdm/ml
  const hasBloodThinner = meds.includes('Pengencer Darah');
  const hasGerdMeds = meds.includes('Obat Lambung') || locations.includes('Ulu Hati/Dada');
  const hasSugarMeds = meds.includes('Obat Gula/Insulin');

  let recommendedHerbal = {
    name: 'Seduhan Jahe Emprit + Serai Hangat',
    recipe: '15 gram jahe emprit (2 ruas geprek) + 1 batang serai geprek, seduh dalam 250 ml air panas selama 8 menit, saring.',
    timing: '1× sehari sore hari setelah makan (jeda minimal 2 jam dari obat rutin).',
    safetyNote: 'Membantu menghangatkan sirkulasi mikro otot dan merilekskan ketegangan fasia.',
  };

  if (hasBloodThinner) {
    recommendedHerbal = {
      name: 'Infusa Daun Pandan & Kayu Manis Ringan (Aman Pengencer Darah)',
      recipe: '2 lembar daun pandan segar ikat simpul + 1/3 batang kecil (2 gram) kayu manis, rebus dalam 250 ml air selama 7 menit tanpa tambahan jahe/kunyit pekat.',
      timing: '1× sehari sore atau 1 jam sebelum tidur, jeda minimal 2 jam dari obat pengencer darah.',
      safetyNote: 'Bebas jahe/kunyit dosis tinggi agar tidak menambah risiko pengenceran darah.',
    };
  } else if (hasGerdMeds) {
    recommendedHerbal = {
      name: 'Rebusan Kunyit Segar Ramah Lambung',
      recipe: '10 gram kunyit segar kupas iris tipis + 250 ml air, didihkan api kecil 10 menit, diamkan hangat kuku lalu tambah 1 sdt (5 ml) madu murni (tanpa madu jika gula darah tinggi).',
      timing: '1× sehari 30 menit setelah makan pagi atau sore, jeda 2 jam dari obat lambung.',
      safetyNote: 'Bebas jahe merah pedas dan lada hitam agar tidak memicu rasa perih di ulu hati.',
    };
  } else if (hasSugarMeds) {
    recommendedHerbal = {
      name: 'Seduhan Serai + Daun Salam Tawar',
      recipe: '2 lembar daun salam segar + 1 batang serai geprek, rebus dalam 300 ml air hingga tersisa 250 ml, minum hangat tanpa gula/madu.',
      timing: '1× sehari setelah makan siang, jeda minimal 2 jam dari obat gula/insulin.',
      safetyNote: 'Tanpa pemanis tambahan dan bukan dosis penurun gula ekstrem sehingga aman dari hipoglikemia.',
    };
  }

  return {
    matchedRegions,
    matchedDrugs,
    hasHardRedFlag,
    redFlagReasons,
    recommendedHerbal,
  };
}
