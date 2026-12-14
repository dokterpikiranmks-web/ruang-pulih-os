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
      'Otot bahu atas dan pangkal leher menegang keras karena posisi kepala sering maju atau menunduk menatap HP/layar, sehingga menekan jalur saraf leher.',
    secondaryMechanism:
      'Ketegangan otot di bawah tengkorak belakang ikut menarik ke puncak bahu dan pelipis.',
    keyPoints: [
      'Puncak otot bahu antara leher dan sendi bahu — cubit lembut (GB21)',
      'Dua cekungan di bawah dasar tengkorak belakang (GB20)',
      'Tengah tulang belikat kiri/kanan (SI11)',
      'Sela otot antara jempol dan telunjuk tangan (LI4)',
    ],
    safeTechniques: [
      'Tekan-tahan lembut 15–20 detik sambil pasien buang napas (skala 5/10)',
      'Urut pelan melonggarkan sepanjang tepi atas tulang belikat',
      'Miringkan kepala pasien ke samping perlahan tanpa menyentak',
    ],
    forbiddenZones: [
      'Leher bagian depan/samping tepat di atas denyut nadi (karotis)',
      'Menekan keras langsung di atas tulang belakang leher',
    ],
    correctiveExercises: [
      {
        name: 'Tarik Dagu ke Belakang (Koreksi Leher Menunduk)',
        dosage: '10 kali × tahan 5 detik, 2× sehari (pagi & sore)',
        purpose: 'Mengurangi tarikan pada otot tengkuk belakang dan leher',
      },
      {
        name: 'Geser Tangan di Dinding (Buka Bahu Membungkuk)',
        dosage: '8 kali pelan × 2 set',
        purpose: 'Membuka bahu yang tertarik ke depan dan melemaskan otot bahu atas',
      },
    ],
    retestMoveMin55: 'Minta pasien menoleh ke kiri-kanan dan angkat kedua bahu tinggi-tinggi, lalu bandingkan rasa longgarnya dibanding sebelum terapi.',
  },
  'Pinggang Bawah': {
    region: 'Pinggang Bawah',
    primaryMechanism:
      'Otot penyangga pinggang bawah kanan-kiri mengunci kaku untuk melindungi pinggang, sehingga ikut menekan jalur saraf yang turun ke kaki (terutama bila terasa menjalar/kesetrum).',
    secondaryMechanism:
      'Otot lipat paha depan dan otot bokong ikut memendek akibat duduk terlalu lama sehingga pinggul terasa terkunci saat bangun.',
    keyPoints: [
      'Otot pinggang kanan-kiri sejajar pusar, 2 jari samping tulang belakang (BL23)',
      'Otot pinggang bawah tepat di atas lengkung pinggul, 2 jari samping tulang belakang (BL25)',
      'Cekungan otot bokong bagian samping luar (GB30)',
      'Tengah lipatan belakang lutut — sentuh sangat lembut (BL40)',
    ],
    safeTechniques: [
      'Urut lembut melebar di otot samping kanan-kiri tulang belakang (jangan tekan tulang tengahnya)',
      'Tekan-tahan perlahan titik cekungan bokong samping selama 20 detik (skala 5–6/10)',
      'Goyangkan pinggul kanan-kiri perlahan agar otot pinggang mengendur',
    ],
    forbiddenZones: [
      'Menekan lurus ke bawah tepat di atas ruas tulang belakang pinggang',
      'Membunyikan/memelintir tulang pinggang secara paksa saat nyeri masih tajam',
    ],
    correctiveExercises: [
      {
        name: 'Gerakan Kucing-Sapi di Kasur + Napas Pelan',
        dosage: '10 kali pelan (4 detik tarik napas, 6 detik hembus), pagi saat bangun',
        purpose: 'Melenturkan sendi pinggang dan mengurangi rasa kaku pagi hari',
      },
      {
        name: 'Tarik Lutut ke Dada Sambil Terlentang',
        dosage: 'Tahan 25 detik per kaki × 2 kali sebelum tidur',
        purpose: 'Mengendurkan otot bokong yang sering menjepit saraf ke arah kaki',
      },
    ],
    retestMoveMin55: 'Minta pasien membungkuk pelan ke depan dan mencoba bangun dari duduk, lalu tanyakan apakah rasa tarik/nyerinya sudah berkurang.',
  },
  'Bokong/Paha': {
    region: 'Bokong/Paha',
    primaryMechanism:
      'Otot di bagian dalam bokong menegang keras dan mengganjal jalur saraf besar yang turun menyusuri paha belakang.',
    secondaryMechanism:
      'Otot paha belakang ikut tertarik kaku dan panggul bekerja miring saat berdiri atau duduk.',
    keyPoints: [
      'Cekungan otot bokong samping luar (GB30)',
      'Tengah garis lipatan bawah bokong (BL36)',
      'Cekungan samping luar tepat di bawah lutut (GB34)',
      'Cekungan tengah belakang betis (BL57)',
    ],
    safeTechniques: [
      'Tekan-lepas otot bokong bertahap 30 detik mengikuti hembusan napas pasien',
      'Urut memanjang dari lipatan bawah bokong ke paha belakang dengan pelan',
      'Ayunkan kaki pasien secara pasif dan lembut agar saraf tidak terasa tertarik',
    ],
    forbiddenZones: [
      'Menekan menyentak tepat di tengah jalur nyeri saat pasien sedang kesetrum/baal tajam',
    ],
    correctiveExercises: [
      {
        name: 'Silangkan Pergelangan Kaki di Atas Lutut (Terlentang)',
        dosage: 'Tahan 30 detik per kaki × 2 kali sore hari',
        purpose: 'Melemaskan otot dalam bokong yang menjepit jalur saraf ke paha',
      },
      {
        name: 'Ayun Ujung Kaki Duduk Pelan',
        dosage: '10 ayunan pelan tanpa memancing nyeri tajam, 1× sehari',
        purpose: 'Membantu saraf bergerak lancar di sepanjang paha tanpa tarikan mendadak',
      },
    ],
    retestMoveMin55: 'Tes angkat kaki lurus perlahan dan jongkok seperempat sambil membandingkan berkurangnya rasa ketarik di bokong/paha.',
  },
  'Punggung Atas': {
    region: 'Punggung Atas',
    primaryMechanism:
      'Otot di sela tulang belikat menegang menggumpal karena bahu sering membungkuk ke depan saat bekerja atau menyetir berjam-jam.',
    secondaryMechanism:
      'Punggung tengah ikut kaku sehingga tarikan napas dada terasa kurang plong.',
    keyPoints: [
      '2 jari di samping tulang punggung area belikat atas/tengah (BL13–BL17)',
      'Tengah tulang belikat kiri/kanan (SI11)',
      'Puncak otot bahu (GB21)',
    ],
    safeTechniques: [
      'Urut memanjang sejajar tepi dalam tulang belikat',
      'Tekan-tahan 20 detik di gumpalan otot belikat sambil pasien hembus napas panjang',
    ],
    forbiddenZones: [
      'Menekan keras tepat di atas tulang rusuk atau tulang belikat yang menonjol',
    ],
    correctiveExercises: [
      {
        name: 'Buka Lengan ke Samping Sambil Berbaring Miring',
        dosage: '8 kali per sisi × 2 set, 1× sehari',
        purpose: 'Membuka punggung atas yang kaku dan melegakan area di antara tulang belikat',
      },
    ],
    retestMoveMin55: 'Tes tarik napas dalam dan putar bahu kanan-kiri sambil menilai rasa plong di antara tulang belikat.',
  },
  'Lutut/Betis': {
    region: 'Lutut/Betis',
    primaryMechanism:
      'Otot paha depan dan otot betis menegang kaku sehingga tarikan di sekitar tempurung lutut terasa berat dan tidak seimbang.',
    secondaryMechanism:
      'Aliran darah tungkai bawah melambat akibat terlalu lama berdiri atau menumpu beban berat.',
    keyPoints: [
      '4 jari di bawah cekungan samping luar lutut (ST36)',
      'Bawah lipatan sisi dalam lutut (SP9)',
      'Cekungan samping luar lutut (GB34)',
      'Tengah belakang betis (BL57)',
    ],
    safeTechniques: [
      'Usapan lembut mengarah ke atas (dari mata kaki ke arah paha) untuk melancarkan aliran darah',
      'Lemasakan otot betis dan paha depan tanpa menekan tempurung lutut yang nyeri',
    ],
    forbiddenZones: [
      'Sendi lutut yang sedang bengkak, merah, atau hangat (jangan ditekan langsung)',
      'Tekanan dalam di cekungan belakang lutut karena banyak pembuluh darah',
    ],
    correctiveExercises: [
      {
        name: 'Kencangkan Otot Paha Sambil Luruskan Kaki di Kasur',
        dosage: '10 kali × tahan 6 detik, 2× sehari',
        purpose: 'Menguatkan otot penyangga lutut tanpa membebani sendi lutut',
      },
      {
        name: 'Peregangan Betis Mendorong Dinding Pelan',
        dosage: 'Tahan 25 detik per kaki × 2 set',
        purpose: 'Mengurangi tarikan kaku betis ke lutut dan tumit',
      },
    ],
    retestMoveMin55: 'Tes tekuk-luruskan lutut dan berdiri pelan dari kursi untuk mengecek berkurangnya rasa kaku atau ngilu.',
  },
  'Kaki/Telapak': {
    region: 'Kaki/Telapak',
    primaryMechanism:
      'Jaringan telapak kaki menegang kaku dan aliran darah ujung kaki melambat (terkadang disertai saraf kaki sensitif/kebas).',
    secondaryMechanism:
      'Otot betis bawah ikut menarik tumit ke atas sehingga langkah pertama pagi hari terasa perih/tegang.',
    keyPoints: [
      'Cekungan tengah telapak kaki bagian depan — tekan super lembut (KI1)',
      'Punggung kaki sela jari jempol dan telunjuk kaki (LV3)',
      '4 jari di atas mata kaki sisi dalam (SP6)',
      'Cekungan antara mata kaki luar dan urat tumit (BL60)',
    ],
    safeTechniques: [
      'Usapan lembut di punggung & lengkung telapak kaki',
      'Totok ringan skala 3–4/10 (ekstra lembut bila pasien punya riwayat gula darah tinggi)',
    ],
    forbiddenZones: [
      'Area luka terbuka, lecet diabetes, atau bagian kulit yang sudah kebas total (hindari tekan keras atau alat panas)',
    ],
    correctiveExercises: [
      {
        name: 'Putar Pergelangan Kaki & Tarik Handuk Pakai Jari Kaki',
        dosage: '15 putaran pergelangan + 10 tarikan handuk pagi sebelum turun ranjang',
        purpose: 'Melancarkan aliran darah ujung kaki dan melemaskan telapak kaki',
      },
    ],
    retestMoveMin55: 'Tes menapak penuh dan berjalan 5 langkah pelan di ruangan untuk mengecek rasa kebas atau nyeri tumit.',
  },
  'Kepala/Pusing': {
    region: 'Kepala/Pusing',
    primaryMechanism:
      'Pusing tegang akibat otot di dasar tengkorak belakang, rahang, dan pelipis mengunci kaku.',
    secondaryMechanism:
      'Tubuh sedang terlalu lelah/tegang (kurang tidur atau pikiran penuh) sehingga aliran oksigen ke kepala terasa berat.',
    keyPoints: [
      'Dua cekungan dasar tengkorak belakang sejajar daun telinga (GB20)',
      'Tengah antara kedua alis mata — tekan super lembut (Yintang)',
      'Cekungan pelipis samping sudut mata — usap memutar pelan (Taiyang)',
      'Sela otot jempol dan telunjuk tangan (LI4)',
    ],
    safeTechniques: [
      'Menopang belakang tengkorak dengan ujung jari diam tenang selama 45 detik',
      'Usapan ritmis pelan dari tengah dahi ke pelipis',
    ],
    forbiddenZones: [
      'Menekan kuat area pelipis atau memutar leher dengan hentakan mendadak',
    ],
    correctiveExercises: [
      {
        name: 'Napas Panjang Penenang (2 Tarik Hidung + 1 Hembus Panjang Mulut)',
        dosage: '6 kali pelan saat kepala mulai berat atau menjelang tidur',
        purpose: 'Menurunkan ketegangan tubuh dan melemaskan otot tengkuk atas',
      },
    ],
    retestMoveMin55: 'Tes menoleh pelan ke kanan-kiri dan duduk tegak sambil menilai kejernihan kepala dan pandangan mata.',
  },
  'Ulu Hati/Dada': {
    region: 'Ulu Hati/Dada',
    primaryMechanism:
      'Otot penyekat napas dada-perut (diafragma) mengencang karena lambung sering naik/sensitif atau stres, sehingga menjalar terasa sesak di dada dan punggung tengah.',
    secondaryMechanism:
      'Kebiasaan bernapas pendek di dada membuat ulu hati dan otot sela iga terus terasa mengganjal.',
    keyPoints: [
      '3 jari di atas lipatan pergelangan tangan sisi dalam (PC6)',
      'Pertengahan ujung tulang dada dan pusar — cukup sentuh hangat, JANGAN ditekan dalam (CV12)',
      '4 jari di bawah cekungan samping luar lutut (ST36)',
      '2 jari samping tulang punggung tengah sejajar ulu hati (BL20–BL21)',
    ],
    safeTechniques: [
      'Usapan hangat super lembut di area dada bawah searah hembusan napas',
      'Totok titik tangan (3 jari atas pergelangan dalam) & titik bawah lutut untuk meredakan mual dan begah',
    ],
    forbiddenZones: [
      'Menekan dalam di ulu hati bila baru makan (<2 jam) atau bila ada keluhan nyeri dada tajam/sesak berat',
    ],
    correctiveExercises: [
      {
        name: 'Napas Perut 4-6 (Tangan di Atas Perut)',
        dosage: '5 menit setelah bangun tidur & 30 menit sebelum tidur',
        purpose: 'Mengendurkan kejang otot perut atas dan menenangkan refleks asam lambung',
      },
    ],
    retestMoveMin55: 'Tes tarik napas dalam dari perut sambil menilai rasa plong di ulu hati dan punggung tengah.',
  },
  'Tangan/Lengan': {
    region: 'Tangan/Lengan',
    primaryMechanism:
      'Otot lengan bawah kejang akibat kerja tangan berulang sehingga menekan jalur saraf menuju jari-jari tangan.',
    secondaryMechanism:
      'Tarikan kaku ikut merambat dari pangkal bahu dan leher bawah akibat mengetik, menggendong, atau membawa barang.',
    keyPoints: [
      'Ujung luar lipatan siku saat siku ditekuk 90° (LI11)',
      '2 jari ke arah tangan dari ujung lipatan siku luar (LI10)',
      'Sela otot antara jempol dan telunjuk tangan (LI4)',
      '3 jari di atas lipatan pergelangan tangan sisi dalam (PC6)',
    ],
    safeTechniques: [
      'Tekan-lepas lembut skala 4/10 di sepanjang otot lengan bawah',
      'Lemasakan telapak tangan dan pangkal jempol tanpa menekan tulang pergelangan',
    ],
    forbiddenZones: [
      'Menekan keras tepat di lipatan siku dalam atau di atas denyut nadi pergelangan',
      'Titik sela jempol-telunjuk (LI4) dilarang keras bila pasien sedang hamil',
    ],
    correctiveExercises: [
      {
        name: 'Buka-Tutup Jari & Putar Pergelangan Tangan Pelan',
        dosage: '8 ayunan lembut per tangan, 2× sehari',
        purpose: 'Melancarkan gerak saraf lengan dan mengurangi rasa kesemutan di jari',
      },
    ],
    retestMoveMin55: 'Tes kepal-buka jari dan putar pergelangan tangan sambil menilai berkurangnya rasa tebal/kebas.',
  },
  'Relaksasi Umum / Metabolik': {
    region: 'Relaksasi Umum / Metabolik',
    primaryMechanism:
      'Sistem ketegangan tubuh menyala terlalu lama akibat kurang tidur, kelelahan, atau gula/tensi kurang stabil sehingga seluruh otot terasa kaku dan berat.',
    secondaryMechanism:
      'Pernapasan dada dangkal membuat otot punggung dan bahu sulit benar-benar beristirahat.',
    keyPoints: [
      '4 jari di bawah cekungan samping luar lutut (ST36)',
      '3 jari di atas lipatan pergelangan tangan sisi dalam (PC6)',
      'Dua cekungan dasar tengkorak belakang (GB20)',
      'Tengah antara kedua alis — usap super lembut (Yintang)',
    ],
    safeTechniques: [
      'Usapan santai kanan-kiri sepanjang otot punggung skala ringan 3–4/10',
      'Totok lembut titik tangan dan bawah lutut untuk menurunkan ketegangan tubuh',
    ],
    forbiddenZones: [
      'Tekanan dalam atau mendadak saat pasien tampak sangat lemas atau belum makan',
    ],
    correctiveExercises: [
      {
        name: 'Napas Panjang 4-6 & Jalan Kaki Santai 10 Menit',
        dosage: '1× sehari sore atau menjelang malam',
        purpose: 'Menenangkan saraf tubuh dan membantu kelancaran aliran darah harian',
      },
    ],
    retestMoveMin55: 'Tes tarik napas dalam dan evaluasi rasa ringan di bahu, mata, serta ketenangan badan.',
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
  isPregnant: boolean;
  recommendedHerbal: { name: string; recipe: string; timing: string; safetyNote: string };
  adaptedMealGuide: { pagi: string; siang: string; malam: string; hidrasi: string };
} {
  const meds = Array.isArray(ctx.safety.regular_medications) ? ctx.safety.regular_medications : [];
  const rawComplaint = (ctx.subjective.visit_chief_complaint || ctx.subjective.chief_complaint || '').toLowerCase();
  const rawHistory = `${ctx.safety.medical_history_note || ''} ${ctx.safety.allergies_note || ''} ${rawComplaint}`.toLowerCase();
  const isPregnant = /\b(hamil|kehamilan|bumil|mengandung|trisemester|trimester)\b/i.test(rawHistory);

  // Infer smart region fallback instead of blindly forcing 'Pinggang Bawah'
  let locations = Array.isArray(ctx.subjective.locations) && ctx.subjective.locations.length > 0
    ? [...ctx.subjective.locations]
    : [];

  if (locations.length === 0) {
    if (/kebas|tangan|jari|pergelangan|lengan/.test(rawComplaint)) locations.push('Tangan/Lengan');
    else if (/leher|bahu|pundak/.test(rawComplaint)) locations.push('Leher/Bahu');
    else if (/kepala|pusing|migrain|vertigo/.test(rawComplaint)) locations.push('Kepala/Pusing');
    else if (/lambung|ulu hati|gerd|maag|dada/.test(rawComplaint) || meds.includes('Obat Lambung')) locations.push('Ulu Hati/Dada');
    else if (/kaki|telapak|tumit/.test(rawComplaint) || meds.includes('Obat Gula/Insulin')) locations.push('Kaki/Telapak');
    else if (/lutut|betis/.test(rawComplaint)) locations.push('Lutut/Betis');
    else if (/pinggang|saraf kejepit|boyok|punggung bawah/.test(rawComplaint)) locations.push('Pinggang Bawah');
    else locations.push('Relaksasi Umum / Metabolik');
  }

  const matchedRegions: BiomechanicalRegionRule[] = [];
  for (const loc of locations) {
    const found = TOTOK_BIOMECHANICAL_MAP[loc];
    if (found) matchedRegions.push(found);
  }
  if (matchedRegions.length === 0) {
    matchedRegions.push(TOTOK_BIOMECHANICAL_MAP['Relaksasi Umum / Metabolik']);
  }

  const matchedDrugs: DrugSafetyRule[] = meds
    .map((m) => DRUG_SAFETY_MATRIX[m])
    .filter((r): r is DrugSafetyRule => Boolean(r));

  const redFlagReasons: string[] = Array.isArray(ctx.safety.red_flags)
    ? [...ctx.safety.red_flags]
    : [];

  // Vital extremes as clinical safety brakes
  const sys = ctx.objective.systolic_bp ?? null;
  const dia = ctx.objective.diastolic_bp ?? null;
  const gds = ctx.objective.blood_sugar_mgdl ?? null;
  if ((sys !== null && sys >= 180) || (dia !== null && dia >= 110)) {
    redFlagReasons.push(`Tekanan darah sangat tinggi (${sys}/${dia} mmHg)`);
  }
  if (gds !== null && (gds < 70 || gds > 300)) {
    redFlagReasons.push(`Gula darah ekstrem (${gds} mg/dL)`);
  }
  if (isPregnant) {
    // Inject explicit pregnancy forbidden points across matched regions
    matchedRegions.forEach((reg) => {
      reg.forbiddenZones = Array.from(
        new Set([
          ...reg.forbiddenZones,
          'KEHAMILAN: Dilarang keras menekan titik LI4 (sela jempol-telunjuk), SP6 (4 jari atas mata kaki dalam), GB21 (puncak bahu), dan perut/panggul dalam. Wajib posisi miring nyaman skala <= 3/10.',
        ])
      );
    });
  }

  const hasHardRedFlag = Boolean(ctx.safety.has_red_flag) || redFlagReasons.length > 0;

  // Combinatorial multi-comorbidity safety flags
  const hasBloodThinner = meds.includes('Pengencer Darah');
  const hasGerd = meds.includes('Obat Lambung') || locations.includes('Ulu Hati/Dada') || /\b(gerd|maag|asam lambung)\b/.test(rawHistory);
  const hasDiabetes = meds.includes('Obat Gula/Insulin') || (gds !== null && gds >= 180) || /\b(diabetes|gula)\b/.test(rawHistory);
  const hasHypertension = meds.includes('Obat Tensi') || (sys !== null && sys >= 140) || /\b(hipertensi|darah tinggi|tensi)\b/.test(rawHistory);
  const hasUricAcid = /\b(asam urat|gout)\b/.test(rawHistory);

  // Combinatorial Nusantara herbal selector (NO coumarin/cinnamon on blood thinners, NO honey on diabetes, NO spicy ginger on GERD!)
  let recommendedHerbal = {
    name: 'Seduhan Jahe Emprit + Serai Hangat',
    recipe: '15 gram jahe emprit (2 ruas geprek) + 1 batang serai geprek, seduh dalam 250 ml air panas selama 8 menit, saring.',
    timing: '1× sehari sore hari setelah makan (jeda minimal 2 jam dari obat rutin).',
    safetyNote: 'Membantu menghangatkan sirkulasi mikro otot dan merilekskan ketegangan jaringan.',
  };

  if (hasBloodThinner) {
    // Safe even when combined with GERD, Diabetes, Hypertension, or Pregnancy: zero coumarin/cinnamon, zero high-dose ginger/turmeric
    recommendedHerbal = {
      name: 'Infusa Daun Pandan & Serai Hangat Lembut (Aman Pengencer Darah)',
      recipe: '2 lembar daun pandan segar ikat simpul + 1/2 batang kecil serai bagian putih geprek ringan, rebus dalam 250 ml air selama 7 menit lalu saring hangat (minum tawar).',
      timing: '1× sehari sore setelah makan atau 1 jam sebelum tidur, wajib jeda minimal 2 jam dari obat pengencer darah.',
      safetyNote: 'Bebas jahe, kunyit pekat, maupun rempah kaya coumarin agar tetap aman terhadap obat pengencer darah dan lambung.',
    };
  } else if (hasGerd && hasDiabetes) {
    recommendedHerbal = {
      name: 'Rebusan Kunyit Segar Tawar (Ramah Lambung & Aman Gula)',
      recipe: '10 gram kunyit segar kupas iris tipis + 250 ml air, didihkan api kecil 10 menit lalu saring hangat. Minum tawar TANPA tambahan madu atau gula.',
      timing: '1× sehari 30 menit setelah makan siang, jeda minimal 2 jam dari obat lambung & obat gula.',
      safetyNote: 'Bebas jahe pedas/asam untuk lindungi lambung dan bebas pemanis/madu untuk jaga kestabilan gula darah.',
    };
  } else if (hasGerd) {
    recommendedHerbal = {
      name: 'Rebusan Kunyit Segar Ramah Lambung',
      recipe: '10 gram kunyit segar kupas iris tipis + 250 ml air, didihkan api kecil 10 menit, diamkan hangat kuku lalu tambah 1 sdt (5 ml) madu murni.',
      timing: '1× sehari 30 menit setelah makan pagi atau sore, jeda 2 jam dari obat lambung.',
      safetyNote: 'Bebas jahe merah pedas dan lada hitam agar tidak memicu rasa perih di ulu hati.',
    };
  } else if (hasDiabetes) {
    recommendedHerbal = {
      name: 'Seduhan Serai + Daun Salam Tawar',
      recipe: '2 lembar daun salam segar + 1 batang serai geprek, rebus dalam 300 ml air hingga tersisa 250 ml, minum hangat tanpa gula atau madu.',
      timing: '1× sehari setelah makan siang, jeda minimal 2 jam dari obat gula/insulin.',
      safetyNote: 'Tanpa pemanis tambahan dan bukan dosis penurun gula ekstrem sehingga aman dari gula darah anjlok.',
    };
  } else if (hasHypertension) {
    recommendedHerbal = {
      name: 'Seduhan Daun Pandan + Seledri Ringan Hangat',
      recipe: '2 lembar daun pandan wangi + 3 tangkai kecil seledri segar, seduh dalam 250 ml air hangat-panas selama 8 menit lalu saring.',
      timing: '1× sehari sore hari setelah makan, beri jeda minimal 2 jam dari obat tensi.',
      safetyNote: 'Dosis ringan ramah lambung dan tidak menurunkan tekanan darah secara mendadak.',
    };
  }

  // Condition-adaptive Makassar meal plan
  const adaptedMealGuide = { ...MAKASSAR_REALISTIC_MEAL_GUIDE };
  if (hasDiabetes) {
    adaptedMealGuide.pagi = 'Porsi nasi kecil (1/2 centong) beras merah/jagung + 2 butir putih telur atau ikan bolu kukus + sayur bening daun kelor/bayam (hindari kue manis pagi & teh manis).';
    adaptedMealGuide.siang = '1/2–3/4 centong nasi dingin/merah + ikan bakar/pallumara tanpa gula tambahan + banyak sayur tumis ringan + 2 potong tempe kukus.';
  }
  if (hasHypertension || hasUricAcid) {
    adaptedMealGuide.malam = 'Porsi ringan maksimal pukul 19.30 WITA: ikan kukus atau sup ayam bening rendah garam (hindari coto, konro bersantan pekat, jeroan, emping, serta penyedap/garam berlebih).';
  }
  if (hasGerd) {
    adaptedMealGuide.malam = 'Makan porsi kecil-sedang maksimal 3 jam sebelum berbaring (pukul 18.30–19.00 WITA): nasi lunak/tim + ikan pindang tidak pedas + labu siam kukus (hindari santan, sambal, jeruk asam, dan kopi).';
  }

  return {
    matchedRegions,
    matchedDrugs,
    hasHardRedFlag,
    redFlagReasons,
    isPregnant,
    recommendedHerbal,
    adaptedMealGuide,
  };
}
