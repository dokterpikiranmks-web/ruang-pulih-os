/**
 * RUANG PULIH OS — STRUCTURED CLINICAL KNOWLEDGE BASE (4 PILAR REFERENSI KLINIS)
 * Praktisi: Ahmad Jawahir Zain, CHt — Praktisi Totok Saraf, Akupresur & Hipnoterapi Klinis Ruang Pulih Makassar
 *
 * Deterministik & context-matched: dipilih secara dinamis berdasarkan keluhan, tanda vital,
 * palpasi, layanan, dan obat rutin pasien sebelum dikirim ke mesin Dewan Pakar AI (Gemini).
 */

export const PRACTITIONER_OFFICIAL_IDENTITY =
  'Ahmad Jawahir Zain, CHt — Praktisi Totok Saraf, Akupresur & Hipnoterapi Klinis Ruang Pulih Makassar';

export const PRACTITIONER_SHORT_NAME = 'Ahmad Jawahir Zain, CHt';

export type ClinicServiceType = 'Totok Saraf' | 'Hipnoterapi Klinis' | 'Integratif';
export type RedFlagUrgencyLevel = 'AMAN' | 'PERHATIAN' | 'RUJUK_MEDIS';

export interface ClinicAssessmentData {
  // Identitas & Jenis Sesi
  age?: number | null;
  gender?: 'Laki-laki' | 'Perempuan' | '';
  occupation_activity?: string[];
  occupation_note?: string;
  service_type?: ClinicServiceType;

  // Tanda Vital & Pengukuran Cepat
  systolic_bp?: number | null;
  diastolic_bp?: number | null;
  blood_sugar_mgdl?: number | null;
  blood_sugar_context?: 'Sewaktu' | 'Puasa' | '2 Jam PP' | '';
  heart_rate?: number | null;
  vas_pain_score?: number | null; // 0-10
  duration_category?: 'Akut (<2 minggu)' | 'Subakut (2 minggu–3 bulan)' | 'Kronis (>3 bulan)' | '';

  // Peta Keluhan & Lokasi
  complaint_areas?: string[];
  chief_complaint_note?: string;

  // Temuan Pemeriksaan Praktisi (Palpasi & Observasi di Klinik)
  palpation_chips?: string[];
  palpation_findings?: string;

  // Riwayat Obat Medis & Kondisi Khusus
  medications_categories?: string[];
  specific_medications?: string;

  // Pola Hidup & Psikosomatis Ringkas
  avg_sleep_hours?: number | null;
  stress_level?: number | null; // 1-10
  triggers_note?: string;

  // Catatan Prioritas Praktisi & Tanda Bahaya Cepat
  practitioner_notes?: string;
  red_flag_symptoms?: string[];
}

export interface RedFlagEvaluation {
  has_red_flag: boolean;
  urgency_level: RedFlagUrgencyLevel;
  findings: string[];
  action: string;
}

export interface NeuromuscularProtocolRef {
  id: 'cervical_shoulder_head' | 'lumbar_sciatica_lower' | 'vascular_bp_metabolic' | 'gastric_autonomic_thoracic';
  title: string;
  dermatome_scope: string;
  key_muscles: string[];
  acupressure_points: Array<{
    code: string;
    name: string;
    location_and_role: string;
  }>;
  techniques: string[];
  diagnostic_differentiators?: string[];
  precautions: string[];
}

export interface HerbalProtocolRef {
  id: 'anti_inflammatory_nerve' | 'vascular_bp_support' | 'glycemic_stability' | 'gastric_psychosomatic';
  title: string;
  indication: string;
  exact_ingredients: string[];
  preparation_and_timing: string;
  duration: string;
  contraindications: string[];
}

export interface DrugInteractionAlert {
  category:
    | 'ANTICOAGULANT'
    | 'ANTIHYPERTENSIVE'
    | 'ANTIDIABETIC'
    | 'PREGNANCY'
    | 'SPINAL_SURGERY_STROKE'
    | 'GASTRIC_MEDS'
    | 'PAIN_MEDS';
  matched_medications: string[];
  risk_level: 'PERHATIAN' | 'KONTRAINDIKASI';
  herbal_guidance: string;
  therapy_precaution: string;
  mandatory_medical_rule: string;
}

export interface MindBodyProtocolRef {
  id: 'physiological_sigh' | 'parasympathetic_478_box' | 'somatic_body_scan_pmr';
  name: string;
  physiological_mechanism: string;
  timing_and_duration: string;
  exact_steps: string[];
}

export interface MatchedClinicalKnowledge {
  red_flag_evaluation: RedFlagEvaluation;
  matched_pillars: {
    neuromuscular_ids: NeuromuscularProtocolRef['id'][];
    herbal_ids: HerbalProtocolRef['id'][];
    mind_body_ids: MindBodyProtocolRef['id'][];
  };
  neuromuscular_refs: NeuromuscularProtocolRef[];
  herbal_refs: HerbalProtocolRef[];
  drug_interactions: DrugInteractionAlert[];
  makassar_nutrition_tips: string[];
  mind_body_refs: MindBodyProtocolRef[];
  cortisol_stress_mechanism: string;
  post_therapy_adaptation: {
    normal_24_48h_reactions: string[];
    when_to_report_wa_immediately: string[];
  };
  prompt_context_block: string;
}

// ============================================================================
// PILAR 1 — NEUROMUSKULAR, BIOMEKANIKA, DERMATOM & TITIK TOTOK/AKUPRESUR
// ============================================================================
export const PILLAR_1_NEUROMUSCULAR: Record<NeuromuscularProtocolRef['id'], NeuromuscularProtocolRef> = {
  cervical_shoulder_head: {
    id: 'cervical_shoulder_head',
    title: 'Cervical, Bahu & Kepala (C1–C7, Migrain, Leher Kaku, Kesemutan Jari Tangan)',
    dermatome_scope: 'Segmen servikal C1–C7, pleksus brakialis, jalur vaskular suboksipital menuju kepala & jari tangan',
    key_muscles: [
      'Suboccipital (rectus capitis & obliquus capitis)',
      'Upper Trapezius',
      'Levator Scapulae',
      'Scalenes (anterior & medius)',
      'Sternocleidomastoid (SCM)',
    ],
    acupressure_points: [
      { code: 'GB20', name: 'Fengchi', location_and_role: 'Cekungan dasar tengkorak lateral C1–C2; dekompresi suboksipital, migrain, pusing/vertigo' },
      { code: 'GB21', name: 'Jianjing', location_and_role: 'Puncak bahu (upper trapezius); rilis beban pundak & ketegangan servikal (kontraindikasi ibu hamil)' },
      { code: 'BL10', name: 'Tianzhu', location_and_role: 'Sisi lateral m. trapezius setinggi batas rambut C1–C2; mengurai kaku tengkuk & nyeri kepala tegang' },
      { code: 'LI4', name: 'Hegu', location_and_role: 'Punggung tangan antara metakarpal 1–2; analgesik alami kepala-leher-wajah (kontraindikasi ibu hamil)' },
      { code: 'SI3', name: 'Houxi', location_and_role: 'Sisi ulnar lipatan telapak tangan dekat sendi MCP 5; meredakan kekakuan leher & jalur skapula' },
      { code: 'TE5', name: 'Waiguan', location_and_role: '2 cun di atas lipatan pergelangan tangan sisi dorsal; mengurangi kesemutan lengan/jari & migrain temporal' },
    ],
    techniques: [
      'Tekanan statis terukur (ischemic compression) 15–30 detik pada trigger point aktif upper trapezius, levator scapulae, dan suboccipital (skala nyeri nyaman 5–6/10)',
      'Myofascial glide perlahan searah serabut otot dari dasar tengkorak menuju akromion & skapula',
      'Pelepasan bertahap otot scalenes & SCM dengan tekanan jari lembut sambil pasien melakukan embusan napas panjang',
      'DILARANG melakukan manipulasi hentakan ekstrem leher (HVLA/kretek paksa servikal) untuk menjaga keamanan arteri vertebralis',
    ],
    precautions: [
      'Hindari tekanan langsung di atas arteri karotis (anterior SCM) dan hindari manipulasi hentakan mendadak pada leher',
      'Jika pasien hamil: SKIP titik GB21 Jianjing dan LI4 Hegu',
    ],
  },

  lumbar_sciatica_lower: {
    id: 'lumbar_sciatica_lower',
    title: 'Lumbal, Saraf Kejepit & Ekstremitas Bawah (L4–L5–S1, Nyeri Pinggang, Skiatika, Kebas Betis/Telapak Kaki)',
    dermatome_scope: 'Segmen lumbosakral L4–L5–S1, saraf iskiadikus (sciatic nerve), rantai miofasial posterior',
    key_muscles: [
      'Quadratus Lumborum (QL)',
      'Erector Spinae lumbalis',
      'Gluteus Medius & Maximus',
      'Piriformis (kompresor ekstraspinal saraf skiatik)',
      'Hamstring (biceps femoris, semitendinosus)',
      'Gastrocnemius & Soleus',
    ],
    acupressure_points: [
      { code: 'BL23', name: 'Shenshu', location_and_role: '1,5 cun lateral tepi bawah prosesus spinosus L2; tonifikasi lumbal & redakan pegal pinggang kronis' },
      { code: 'BL25', name: 'Dachangshu', location_and_role: '1,5 cun lateral tepi bawah L4; dekompresi segmen L4–L5 & spasme paraspinal bawah' },
      { code: 'GB30', name: 'Huantiao', location_and_role: 'Sepertiga lateral garis trokanter mayor ke hiatus sakralis; titik utama rilis m. piriformis & skiatika' },
      { code: 'BL40', name: 'Weizhong', location_and_role: 'Tengah lipatan belakang lutut (fosa poplitea); titik distal utama nyeri pinggang bawah & ketegangan hamstring (tekanan lembut terukur)' },
      { code: 'BL57', name: 'Chengshan', location_and_role: 'Pertemuan 2 kepala otot gastrocnemius betis belakang; meredakan kram, tarikan betis & penjalaran skiatik' },
      { code: 'BL60', name: 'Kunlun', location_and_role: 'Cekungan antara malleolus lateral dan tendon Achilles; melancarkan jalur saraf kaki & nyeri lumbosakral' },
      { code: 'KI1', name: 'Yongquan', location_and_role: 'Sepertiga anterior telapak kaki di cekungan plantar; membantu kebas telapak kaki, sirkulasi perifer & relaksasi otonom' },
    ],
    techniques: [
      'Pelepasan rantai posterior bertahap: erector spinae & quadratus lumborum → gluteus medius & piriformis (GB30) → hamstring → gastrocnemius (BL57) → telapak kaki (KI1)',
      'Ischemic compression 20–30 detik pada simpul piriformis (GB30) & QL dengan posisi lutut pasien sedikit fleksi untuk mengurangi tarikan akar saraf',
      'Myofascial release lembut paraspinal L2–S1 tanpa menekan langsung prosesus spinosus tulang belakang',
    ],
    diagnostic_differentiators: [
      'Tes pembeda Piriformis Syndrome vs Radikulopati Diskogenik (L4–S1): nyeri tekan lokal tajam di bokong (GB30) yang memburuk saat duduk lama/rotasi internal panggul (FAIR test) mengarah ke Piriformis Syndrome; sedangkan nyeri listrik menjalar melewati lutut hingga jari kaki disertai kelemahan dorsofleksi/refleks menurun dan nyeri saat batuk/mengejan (SLR positif <45°) mengarah ke radikulopati L4–S1',
    ],
    precautions: [
      'Wajib skrining tanda cauda equina (hilang kontrol BAK/BAB, baal area sadel) sebelum terapi dimulai',
      'Jika ada riwayat operasi tulang belakang / pasang pen: DILARANG menekan langsung area implan atau melakukan dorongan/traksi spinal keras',
    ],
  },

  vascular_bp_metabolic: {
    id: 'vascular_bp_metabolic',
    title: 'Regulasi Vaskular, Tensi & Metabolik (Hipertensi Fungsional, Gula Darah Fluktuatif, Pegal Berat Menyeluruh)',
    dermatome_scope: 'Regulasi tonus vaskular otonom, mikrosirkulasi perifer, dan keseimbangan simpatis-parasimpatis',
    key_muscles: [
      'Suboccipital & Paraspinal torakolumbal (area refleks simpatis)',
      'Diafragma & Otot pernapasan aksesori',
      'Otot betis & plantar kaki (pompa vena perifer)',
    ],
    acupressure_points: [
      { code: 'LV3', name: 'Taichong', location_and_role: 'Punggung kaki antara metakarpal 1–2; menurunkan ketegangan simpatis & mendukung regulasi tekanan darah' },
      { code: 'ST36', name: 'Zusanli', location_and_role: '3 cun di bawah patela, 1 jari lateral krista tibia; vitalitas metabolik, pencernaan & stabilitas energi' },
      { code: 'SP6', name: 'Sanyinjiao', location_and_role: '3 cun di atas malleolus medial di belakang tepi tibia; regulasi metabolik, tidur & sirkulasi (kontraindikasi ibu hamil)' },
      { code: 'PC6', name: 'Neiguan', location_and_role: '2 cun proksimal lipatan pergelangan tangan bagian dalam antara 2 tendon; menenangkan jantung berdebar, cemas & tekanan dada' },
      { code: 'LI11', name: 'Quchi', location_and_role: 'Ujung lateral lipatan siku saat fleksi; membantu pendinginan vaskular & regulasi tensi fungsional' },
      { code: 'GV20', name: 'Baihui', location_and_role: 'Puncak kepala (pertemuan garis tengah & puncak telinga); sentuhan SANGAT LEMBUT untuk menenangkan pikiran & meredakan rasa berat kepala' },
    ],
    techniques: [
      'Stimulasi parasimpatis ritmis, lambat, dan terukur pada LV3, PC6, ST36, LI11, dan sentuhan lembut GV20',
      'Jika tensi tinggi akut >160/100 mmHg (namun <180/110 tanpa gejala krisis): WAJIB teknik parasimpatis lembut saja, posisi kepala sedikit ditinggikan (semi-Fowler), HINDARI stimulasi nyeri tajam atau tekanan dalam yang memicu lonjakan adrenalin',
      'Pelepasan lembut otot betis & telapak kaki untuk mendukung aliran balik vena dan perfusi perifer',
    ],
    precautions: [
      'Cek ulang tensi sebelum dan sesudah sesi jika tensi awal >150/95 mmHg',
      'Pada pasien diabetes/obat gula: pastikan pasien sudah makan ringan 1–2 jam sebelum sesi dan siapkan air manis/teh hangat jaga-jaga jika muncul keringat dingin/gemetar',
      'Jika pasien hamil: SKIP titik SP6 Sanyinjiao',
    ],
  },

  gastric_autonomic_thoracic: {
    id: 'gastric_autonomic_thoracic',
    title: 'Lambung Psikosomatis, GERD, Dada Tertekan & Disregulasi Otonom (Gut-Brain Axis)',
    dermatome_scope: 'Segmen torakal T5–T9 (inervasi simpatis lambung), otot diafragma, dan saraf vagus (CN X)',
    key_muscles: [
      'Diafragma (batas subkostal anterior)',
      'Interkostal & Pektoralis minor (penarik dada saat napas dangkal)',
      'Paraspinal torakal tengah T5–T9',
    ],
    acupressure_points: [
      { code: 'PC6', name: 'Neiguan', location_and_role: '2 cun di atas lipatan pergelangan tangan sisi dalam; meredakan mual, dada sesak cemas, dan refluks fungsional' },
      { code: 'CV12', name: 'Zhongwan', location_and_role: 'Pertengahan antara prosesus xifoideus dan pusar; sentuhan melingkar SANGAT LEMBUT untuk meredakan begah ulu hati (jangan ditekan keras saat penuh makanan)' },
      { code: 'ST36', name: 'Zusanli', location_and_role: '3 cun di bawah lutut sisi luar tulang kering; memperkuat motilitas lambung & meredakan kembung' },
      { code: 'BL20', name: 'Pishu', location_and_role: '1,5 cun lateral T11; dukungan fungsi pencernaan & kelelahan metabolik' },
      { code: 'BL21', name: 'Weishu', location_and_role: '1,5 cun lateral T12; meredakan ketegangan refleks segmen lambung di punggung tengah-bawah' },
      { code: 'HT7', name: 'Shenmen', location_and_role: 'Lipatan pergelangan tangan sisi ulnar dekat tulang pisiformis; menenangkan insomnia, jantung berdebar & pikiran gelisah' },
    ],
    techniques: [
      'Rilis lembut lengkung subkostal (diafragma) disinkronkan dengan embusan napas panjang pasien (6–8 siklus)',
      'Tekanan lembut menenangkan pada PC6 Neiguan, HT7 Shenmen, ST36 Zusanli (15–20 detik per titik)',
      'Pelepasan paraspinal torakal T5–T12 posisi duduk atau tengkurap nyaman dengan bantal penyangga dada agar lambung tidak tertekan',
    ],
    precautions: [
      'Pastikan nyeri dada bukan nyeri dada kardiak (menjalar ke rahang/lengan kiri, keringat dingin, sesak napas berat)',
      'Hindari penekanan perut kuat jika pasien baru makan <90 menit',
    ],
  },
};

// ============================================================================
// PILAR 2 — NUTRISI FUNGSIONAL, HERBAL NUSANTARA TERUKUR & MATRIKS INTERAKSI OBAT
// ============================================================================
export const PILLAR_2_HERBALS: Record<HerbalProtocolRef['id'], HerbalProtocolRef> = {
  anti_inflammatory_nerve: {
    id: 'anti_inflammatory_nerve',
    title: 'Seduhan Anti-Inflamasi Otot & Jalur Saraf (Jahe Merah + Kunyit + Lada Hitam)',
    indication: 'Inflamasi sendi, pegal otot dalam, saraf kejepit/skiatika, dan kekakuan leher-pinggang',
    exact_ingredients: [
      'Jahe merah segar 15–20 gram (sekitar 1 ruas jempol, cuci bersih lalu memarkan)',
      'Kunyit segar 10–15 gram (sekitar 1 ruas telunjuk, kupas tipis lalu iris tipis)',
      'Lada hitam tumbuk halus sejumput (± 1/8 sdt — sumber piperin untuk meningkatkan penyerapan kurkumin)',
      'Air panas 250 ml',
    ],
    preparation_and_timing:
      'Seduh semua bahan dengan 250 ml air panas mendidih, tutup cangkir 10 menit, saring lalu minum selagi hangat tepat 30 menit SETELAH makan siang atau sarapan (1 kali sehari).',
    duration: '7–14 hari, lalu evaluasi keluhan dan jeda 3 hari sebelum mengulang bila perlu.',
    contraindications: [
      'HINDARI atau turunkan drastis jika pasien minum obat pengencer darah (Aspirin/Miniaspi, Clopidogrel, Warfarin)',
      'HINDARI jahe dosis tinggi & lada hitam bila lambung/GERD sedang perih akut',
    ],
  },

  vascular_bp_support: {
    id: 'vascular_bp_support',
    title: 'Rebusan Daun Salam & Hidrasi Elektrolit Alami (Dukungan Sirkulasi & Tensi)',
    indication: 'Hipertensi fungsional, tengkuk berat vaskular, pegal berat menyeluruh',
    exact_ingredients: [
      'Daun salam segar/kering bersih 5–7 lembar',
      'Air matang 400 ml (rebus hingga tersisa ± 200 ml)',
      'Opsional pendukung: 1 batang seledri segar dalam kuah sayur bening, atau 200 ml air kelapa muda murni TANPA sirup/gula (hanya bila fungsi ginjal normal)',
    ],
    preparation_and_timing:
      'Rebus 5–7 lembar daun salam dengan api kecil 10–15 menit hingga tersisa 200 ml. Minum hangat 1 kali sehari (pagi atau sore), WAJIB diberi jeda minimal 2 jam dari obat tensi medis.',
    duration: '7–14 hari disertai pemantauan tensi berkala.',
    contraindications: [
      'Wajib jeda minimal 2 jam dari Amlodipine, Candesartan, Captopril, Bisoprolol, atau antihipertensi lain',
      'Air kelapa muda dibatasi bila ada riwayat gangguan ginjal / kalium tinggi',
    ],
  },

  glycemic_stability: {
    id: 'glycemic_stability',
    title: 'Seduhan Kayu Manis Terukur (Dukungan Stabilitas Gula Darah)',
    indication: 'Gula darah fluktuatif, mudah mengantuk setelah makan, kesemutan metabolik',
    exact_ingredients: [
      'Kayu manis Ceylon/lokal: ½ sendok teh bubuk murni ATAU 1 batang kecil panjang 4–5 cm',
      'Air hangat/panas 200 ml',
      'Pendukung nutrisi: sayur bening daun kelor 1 mangkuk saat makan siang',
    ],
    preparation_and_timing:
      'Seduh kayu manis dengan 200 ml air panas selama 10 menit, minum hangat 15–30 menit SETELAH makan utama yang mengandung karbohidrat (1 kali sehari). WAJIB jeda minimal 2 jam dari obat gula medis.',
    duration: '14 hari sambil memantau respon gula darah & tanda pusing/lemas.',
    contraindications: [
      'Wajib jeda minimal 2 jam dari Metformin, Glimepiride, Insulin; pantau risiko hipoglikemia (keringat dingin, gemetar, pusing)',
      'Hindari dosis kayu manis berlebih pada gangguan liver berat atau kehamilan',
    ],
  },

  gastric_psychosomatic: {
    id: 'gastric_psychosomatic',
    title: 'Seduhan Kunyit Segar Ramah Lambung (GERD / Lambung Psikosomatis)',
    indication: 'Lambung perih/begah, GERD, mual cemas, ulu hati mengganjal',
    exact_ingredients: [
      'Kunyit segar 10–15 gram (kupas, iris tipis atau parut halus lalu peras airnya)',
      'Air hangat kuku 200 ml (jangan terlalu panas mendidih)',
      'Madu murni 1 sendok teh (ONLY jika pasien TIDAK diabetes/gula darah tinggi)',
    ],
    preparation_and_timing:
      'Campurkan sari/seduhan kunyit segar ke dalam 200 ml air hangat, tambahkan 1 sdt madu murni (bila gula darah normal). Minum perlahan 30 menit SETELAH makan siang (1 kali sehari). Hindari jahe dosis tinggi & minuman asam saat lambung akut perih.',
    duration: '10–14 hari secara teratur.',
    contraindications: [
      'Tanpa madu bila pasien memiliki diabetes atau gula darah tinggi',
      'Beri jeda minimal 2 jam jika pasien sedang mengonsumsi obat lambung (Omeprazole/Lansoprazole/Antasida) atau pengencer darah (kurangi ke porsi kuliner ringan saja)',
    ],
  },
};

export const MAKASSAR_DAILY_NUTRITION_GUIDELINES: string[] = [
  'Protein anti-inflamasi lokal Makassar: pilih ikan laut segar (cakalang, bandeng/bolu, ikan kembung) diolah kukus, bakar tanpa gosong, atau kuah pallumara rendah minyak.',
  'Sayur mineral penenang otot & gula: sayur bening daun kelor, bayam, atau labu siam (minimal 1 mangkuk penuh saat makan siang dan malam).',
  'Urutan makan strategis untuk meredam lonjakan gula & rasa kantuk: makan Sayur/Serat dahulu → lanjut Lauk Protein → terakhir Nasi/Karbohidrat.',
  'Atur porsi nasi (½–¾ porsi biasa atau campur nasi merah) dan selesaikan makan malam maksimal 3 jam sebelum tidur (idealnya sebelum pukul 19.30 WITA).',
  'Fase pemulihan akut (7–14 hari): batasi dulu coto/konro bersantan-jeroan berat, gorengan minyak berulang, kopi kental saat perut kosong, dan minuman es bergula tinggi (es buah/pisang epe manis berlebih).',
];

// ============================================================================
// PILAR 3 — MIND-BODY MEDICINE, REGULASI SARAF VAGUS & HIPNOTERAPI KLINIS (CHt)
// ============================================================================
export const CORTISOL_STRESS_MECHANISM =
  'Stres kronis dan beban pikiran yang menumpuk memicu dominasi saraf simpatis (sympathetic overdrive) serta pelepasan hormon kortisol & adrenalin berkepanjangan. Secara fisiologis, hal ini menyebabkan: (1) otot leher, bahu, dan pinggang terus berkontraksi defensif membentuk simpul nyeri; (2) penyempitan pembuluh darah (vasokonstriksi) yang menaikkan tekanan darah; (3) lonjakan gula darah akibat stimulasi glukoneogenesis oleh kortisol; (4) perlambatan pengosongan lambung & naiknya asam lambung melalui aksis otak-usus (gut-brain axis); serta (5) kesulitan masuk fase tidur dalam (deep sleep) yang menghambat pemulihan jaringan.';

export const PILLAR_3_MIND_BODY: Record<MindBodyProtocolRef['id'], MindBodyProtocolRef> = {
  physiological_sigh: {
    id: 'physiological_sigh',
    name: 'Physiological Sigh (Reset Cepat Saraf Vagus)',
    physiological_mechanism:
      'Dua tarikan napas beruntun membuka kembali kantong udara paru (alveoli) yang kolaps akibat napas dangkal saat tegang, diikuti embusan panjang yang langsung merangsang saraf vagus memperlambat detak jantung dalam <60 detik.',
    timing_and_duration: '5 siklus beruntun (± 1–2 menit) kapan pun nyeri menusuk, dada tertekan, tensi naik, atau cemas muncul.',
    exact_steps: [
      'Duduk tegak santai dan turunkan kedua bahu menjauh dari telinga.',
      'Tarik napas 1 kali lewat hidung (isi ±75% paru), lalu tanpa mengembuskan, lakukan 1 tarikan pendek tambahan lewat hidung sampai paru penuh.',
      'Embuskan napas SANGAT PERLAHAN dan panjang lewat mulut (6–8 detik) seolah meniup melalui sedotan tipis.',
      'Ulangi tepat 5 siklus berturut-turut sambil merasakan rahang dan bahu ikut melemas.',
    ],
  },

  parasympathetic_478_box: {
    id: 'parasympathetic_478_box',
    name: 'Pernapasan Parasimpatis 4-7-8 / Box Breathing 4-4-4-4 Sebelum Tidur',
    physiological_mechanism:
      'Memperpanjang fase embusan napas menggeser sistem saraf dari mode siaga (simpatis) ke mode pemulihan & tidur dalam (parasimpatis), menurunkan kadar kortisol malam hari.',
    timing_and_duration: '5 menit tepat sebelum tidur malam di kamar temaram tanpa layar HP.',
    exact_steps: [
      'Berbaring nyaman (jika lambung/GERD mudah naik, gunakan 2 bantal miring 15–20 cm; jika pinggang nyeri, ganjal bawah lutut dengan 1 bantal).',
      'Letakkan satu tangan di perut bagian bawah. Tarik napas lembut lewat hidung dalam 4 hitungan hingga perut mengembang.',
      'Tahan napas dengan rileks selama 7 hitungan (atau 4 hitungan pada Box Breathing bila terasa engap).',
      'Embuskan napas halus lewat mulut selama 8 hitungan (atau 4 hitungan pada Box Breathing) hingga perut mengempis total.',
      'Lakukan selama 5 menit (sekitar 8–10 siklus) lalu lanjutkan membaca kalimat penguatan malam.',
    ],
  },

  somatic_body_scan_pmr: {
    id: 'somatic_body_scan_pmr',
    name: 'Somatic Body Scan & Progressive Muscle Release (5 Menit)',
    physiological_mechanism:
      'Melatih otak mengenali perbedaan sensasi tegang vs rileks pada area spasme spesifik sehingga sinyal penjagaan otot berlebih (muscle guarding) berhenti.',
    timing_and_duration: '5 menit di sore hari setelah aktivitas atau malam sebelum tidur.',
    exact_steps: [
      'Pejamkan mata sejenak dalam posisi duduk bersandar atau berbaring nyaman.',
      'Arahkan perhatian ke area tubuh yang paling kaku/nyeri hari ini (misal leher-bahu, pinggang-bokong, atau ulu hati).',
      'Tarik napas pelan sambil sedikit mengencangkan otot di sekitar area tersebut selama 4 detik (hanya 30% tenaga, jangan sampai memicu nyeri tajam).',
      'Saat mengembuskan napas 6 detik, lepaskan ketegangan itu sepenuhnya sambil membayangkan otot mencair dan terasa hangat.',
      'Ulangi 3 kali pada area utama, lalu sapukan kesadaran dari dahi, rahang, bahu, perut, hingga telapak kaki selama total 5 menit.',
    ],
  },
};

// ============================================================================
// PILAR 4 — PENANDA TINDAK LANJUT & REAKSI ADAPTASI PASCA TERAPI
// ============================================================================
export const PILLAR_4_POST_THERAPY_ADAPTATION = {
  normal_24_48h_reactions: [
    'Pegal ringan atau rasa "ngilu empuk" mirip habis berolahraga di area titik totok (wajar 24–48 jam akibat pelepasan simpul otot dan aliran darah baru yang masuk ke jaringan).',
    'Rasa mengantuk lebih cepat dan tidur malam terasa lebih pulas karena sistem saraf parasimpatis mulai aktif bekerja memulihkan jaringan.',
    'Frekuensi buang air kecil (BAK) sedikit meningkat atau tubuh terasa lebih hangat — tanda sirkulasi cairan dan pembuangan sisa metabolisme otot berjalan lebih lancar (cukup imbangi minum air putih hangat).',
  ],
  when_to_report_wa_immediately: [
    'Nyeri tajam yang justru terus meningkat progresif melebihi sebelum terapi setelah 48 jam.',
    'Muncul kebas/kesemutan baru yang meluas, kelemahan mendadak pada tangan atau kaki, atau kesulitan menahan BAK/BAB.',
    'Pusing berputar hebat, nyeri dada menjalar, sesak napas, atau lonjakan tensi ≥180/110 mmHg (untuk tanda darurat ini segera menuju IGD rumah sakit terdekat dan kabari kami).',
    'Muncul pusing kliyengan/keringat dingin/gemetar setelah minum herbal atau obat gula/tensi.',
  ],
};

// ============================================================================
// HELPER: PARSE BLOOD PRESSURE & RED FLAG DETECTOR (DETERMINISTIC)
// ============================================================================
export function parseBloodPressureString(bp?: string | null): { systolic: number | null; diastolic: number | null } {
  if (!bp) return { systolic: null, diastolic: null };
  const match = String(bp).match(/(\d{2,3})\s*[/\\-]\s*(\d{2,3})/);
  if (!match) return { systolic: null, diastolic: null };
  const sys = parseInt(match[1], 10);
  const dia = parseInt(match[2], 10);
  return {
    systolic: Number.isFinite(sys) ? sys : null,
    diastolic: Number.isFinite(dia) ? dia : null,
  };
}

export interface RedFlagInput {
  systolic_bp?: number | null;
  diastolic_bp?: number | null;
  blood_sugar_mgdl?: number | null;
  complaint_text?: string;
  palpation_text?: string;
  practitioner_notes?: string;
  red_flag_checklist?: string[];
  has_red_flag_flag?: boolean;
  medications_categories?: string[];
  specific_medications?: string;
}

export function evaluateClinicalRedFlags(input: RedFlagInput): RedFlagEvaluation {
  const combinedText = [
    input.complaint_text || '',
    input.palpation_text || '',
    input.practitioner_notes || '',
    (input.red_flag_checklist || []).join(' '),
  ]
    .join(' ')
    .toLowerCase();

  const medsText = [
    (input.medications_categories || []).join(' '),
    input.specific_medications || '',
  ]
    .join(' ')
    .toLowerCase();

  const urgentFindings: string[] = [];
  const cautionFindings: string[] = [];

  // 1. Kardiovaskular / Nyeri dada menjalar / Sesak berat
  if (
    /nyeri dada menjalar|serangan jantung|nyeri_dada|sesak napas berat|sesak_napas_berat|dada terasa ditindih/.test(
      combinedText
    )
  ) {
    urgentFindings.push(
      'Kecurigaan kegawatdaruratan kardiovaskular/paru (nyeri dada menjalar atau sesak napas berat).'
    );
  }

  // 2. FAST Stroke / Kelemahan separuh badan / bicara pelo mendadak
  if (
    /lumpuh mendadak|kelumpuhan mendadak|kelemahan separuh badan|separuh badan lemas|bicara pelo|mulut mencong|stroke mendadak|fast stroke/.test(
      combinedText
    )
  ) {
    urgentFindings.push(
      'Kecurigaan defisit neurologis akut / stroke (FAST: kelemahan separuh badan, bicara pelo, atau kelumpuhan mendadak).'
    );
  }

  // 3. Cauda Equina / Hilang kontrol BAK-BAB / Baal area sadel
  if (
    /tidak bisa kontrol bab|tidak bisa kontrol bak|hilang kontrol bak|hilang kontrol bab|inkontinensia akut|baal area sadel|baal selangkangan|saddle anesthesia|cauda equina/.test(
      combinedText
    )
  ) {
    urgentFindings.push(
      'Kecurigaan Sindrom Cauda Equina (hilangnya kontrol BAK/BAB atau baal di area sadel/selangkangan).'
    );
  }

  // 4. Tensi Krisis >= 180/110 mmHg
  const sys = input.systolic_bp ?? null;
  const dia = input.diastolic_bp ?? null;
  if ((sys !== null && sys >= 180) || (dia !== null && dia >= 110)) {
    const hasCrisisSymptoms = /sakit kepala hebat|pandangan kabur|mual muntah|nyeri dada|sesak/.test(combinedText);
    urgentFindings.push(
      `Krisis Hipertensi terukur (${sys ?? '-'}/${dia ?? '-'} mmHg${
        hasCrisisSymptoms ? ' disertai gejala target organ seperti sakit kepala hebat/pandangan kabur' : ''
      }).`
    );
  } else if ((sys !== null && sys > 160) || (dia !== null && dia > 100)) {
    cautionFindings.push(
      `Tekanan darah tinggi akut (${sys ?? '-'}/${dia ?? '-'} mmHg > 160/100 mmHg): WAJIB teknik parasimpatis lembut, posisi kepala sedikit ditinggikan, hindari stimulasi nyeri tajam.`
    );
  }

  // 5. Gula Darah Ekstrem (< 70 atau > 300 mg/dL)
  const bs = input.blood_sugar_mgdl ?? null;
  if (bs !== null && bs > 0 && bs < 70) {
    urgentFindings.push(
      `Hipoglikemia akut (${bs} mg/dL < 70 mg/dL): risiko penurunan kesadaran, wajib penanganan gula cepat & evaluasi medis segera.`
    );
  } else if (bs !== null && bs > 300) {
    urgentFindings.push(
      `Hiperglikemia ekstrem (${bs} mg/dL > 300 mg/dL): risiko ketoasidosis/HHS terutama bila disertai mual muntah atau lemas berat.`
    );
  } else if (bs !== null && bs >= 220) {
    cautionFindings.push(
      `Gula darah cukup tinggi (${bs} mg/dL): pantau hidrasi, jangan lakukan sesi saat perut kosong ekstrem, dan cek ulang berkala.`
    );
  }

  // 6. Demam tinggi + nyeri tulang belakang / kecurigaan fraktur atau infeksi akut
  if (
    (/demam tinggi/.test(combinedText) && /tulang belakang|pinggang|punggung|leher/.test(combinedText)) ||
    /kecurigaan fraktur|patah tulang|fraktur akut|infeksi tulang belakang|osteomielitis|abses spinal/.test(
      combinedText
    )
  ) {
    urgentFindings.push(
      'Kecurigaan fraktur akut atau infeksi tulang belakang (demam tinggi disertai nyeri tulang belakang/trauma).'
    );
  }

  // 7. Explicit non-medication emergency red_flag_checklist items from legacy intakes
  if (input.has_red_flag_flag && (input.red_flag_checklist || []).length > 0 && urgentFindings.length === 0) {
    const nonCautionChecklist = (input.red_flag_checklist || []).filter((item) => {
      const l = item.toLowerCase();
      return !(
        l.includes('pengencer darah') ||
        l.includes('hamil') ||
        l.includes('operasi tulang belakang') ||
        l.includes('pasang pen')
      );
    });
    if (nonCautionChecklist.length > 0) {
      urgentFindings.push(`Checklist tanda bahaya aktif: ${nonCautionChecklist.join(', ')}.`);
    }
  }

  // Caution conditions (PERHATIAN)
  if (/pengencer darah|aspirin|miniaspi|clopidogrel|warfarin/.test(medsText)) {
    cautionFindings.push('Pasien menggunakan pengencer darah: hindari tekanan totok dalam yang berisiko memar/hematoma.');
  }
  if (/hamil/.test(medsText) || /sedang hamil/.test(combinedText)) {
    cautionFindings.push('Pasien sedang hamil: kontraindikasi titik LI4, SP6, GB21, dan area sakral dalam.');
  }
  if (/operasi tulang belakang|pasang pen|riwayat stroke/.test(medsText) || /pasang pen/.test(combinedText)) {
    cautionFindings.push('Riwayat operasi tulang belakang / pasang pen / stroke: larangan dorongan langsung pada area operasi & manipulasi leher keras.');
  }

  if (urgentFindings.length > 0) {
    return {
      has_red_flag: true,
      urgency_level: 'RUJUK_MEDIS',
      findings: urgentFindings,
      action:
        'RUJUK MEDIS / IGD SEGERA: Tunda seluruh manipulasi totok saraf intensif hari ini. Stabilkan posisi pasien dengan tenang dan sarankan pemeriksaan segera ke IGD rumah sakit atau dokter terdekat sebelum melanjutkan terapi komplementer di Ruang Pulih Makassar.',
    };
  }

  if (cautionFindings.length > 0) {
    return {
      has_red_flag: false,
      urgency_level: 'PERHATIAN',
      findings: cautionFindings,
      action:
        'AMAN DENGAN MODIFIKASI KHUSUS: Terapi dapat dijalankan dengan protokol tekanan lembut/terukur, menghindari titik kontraindikasi, dan menjaga jeda aman dengan obat medis pasien.',
    };
  }

  return {
    has_red_flag: false,
    urgency_level: 'AMAN',
    findings: ['Tidak ditemukan tanda bahaya (red flags) medis akut pada pemeriksaan awal hari ini.'],
    action:
      'AMAN UNTUK TERAPI: Lanjutkan sesi sesuai protokol terukur Ruang Pulih Makassar dengan pemantauan kenyamanan pasien secara berkala.',
  };
}

// ============================================================================
// DRUG INTERACTION MATRIX EVALUATOR (DETERMINISTIC)
// ============================================================================
export function evaluateDrugInteractions(
  medsCategories: string[] = [],
  specificMedications: string = '',
  legacyMedsJson: unknown[] = []
): DrugInteractionAlert[] {
  const legacyNames = (legacyMedsJson || [])
    .map((m) => (typeof m === 'object' && m !== null && 'name' in m ? String((m as { name?: string }).name || '') : String(m || '')))
    .filter(Boolean);

  const combined = [...medsCategories, specificMedications, ...legacyNames].join(' | ');
  const lower = combined.toLowerCase();
  const alerts: DrugInteractionAlert[] = [];

  // 1. Pengencer Darah
  const bloodThinnerMatches = ['aspirin', 'miniaspi', 'clopidogrel', 'warfarin', 'rivaroxaban', 'pengencer darah'].filter((kw) =>
    lower.includes(kw)
  );
  if (bloodThinnerMatches.length > 0) {
    alerts.push({
      category: 'ANTICOAGULANT',
      matched_medications: bloodThinnerMatches,
      risk_level: 'KONTRAINDIKASI',
      herbal_guidance:
        'HINDARI jahe dosis tinggi, kunyit pekat/ekstrak kurkumin tinggi, bawang putih dosis tinggi, dan ginkgo biloba karena dapat memperkuat efek pengenceran darah dan meningkatkan risiko perdarahan.',
      therapy_precaution:
        'WAJIB beri peringatan risiko memar/hematoma saat totok tekanan dalam. Gunakan tekanan ringan-sedang (myofascial glide lembut) dan hindari ischemic compression keras atau kerokan/cupping.',
      mandatory_medical_rule:
        'DILARANG menghentikan atau mengubah dosis obat pengencer darah tanpa persetujuan dokter yang meresepkan.',
    });
  }

  // 2. Obat Tensi
  const bpMedMatches = [
    'amlodipine',
    'candesartan',
    'captopril',
    'bisoprolol',
    'valsartan',
    'lisinopril',
    'nifedipine',
    'irbesartan',
    'losartan',
    'obat tensi',
    'obat darah tinggi',
  ].filter((kw) => lower.includes(kw));
  if (bpMedMatches.length > 0) {
    alerts.push({
      category: 'ANTIHYPERTENSIVE',
      matched_medications: bpMedMatches,
      risk_level: 'PERHATIAN',
      herbal_guidance:
        'Wajib beri jeda minimal 2 jam antara obat tensi medis dan seduhan herbal (seperti rebusan daun salam/seledri). Pantau gejala pusing atau hipotensi ortostatik (kliyengan saat berdiri).',
      therapy_precaution:
        'Lakukan perubahan posisi dari berbaring ke duduk lalu berdiri secara perlahan setelah sesi totok saraf karena relaksasi parasimpatis dapat menurunkan tekanan darah sementara.',
      mandatory_medical_rule:
        'TEGASKAN kepada pasien: JANGAN menghentikan atau mengurangi dosis obat tensi medis tanpa izin dokter yang meresepkan.',
    });
  }

  // 3. Obat Gula / Insulin
  const diabetesMedMatches = [
    'metformin',
    'glimepiride',
    'insulin',
    'glibenclamide',
    'sitagliptin',
    'acarbose',
    'obat gula',
  ].filter((kw) => lower.includes(kw));
  if (diabetesMedMatches.length > 0) {
    alerts.push({
      category: 'ANTIDIABETIC',
      matched_medications: diabetesMedMatches,
      risk_level: 'PERHATIAN',
      herbal_guidance:
        'Wajib beri jeda minimal 2 jam antara obat gula medis/insulin dan herbal penstabil gula (kayu manis, daun salam, sambiloto). Pantau tanda hipoglikemia (pusing, gemetar, keringat dingin, lemas mendadak).',
      therapy_precaution:
        'Pastikan pasien sudah makan 1–2 jam sebelum terapi (hindari kondisi perut kosong panjang). Hindari madu dalam resep herbal.',
      mandatory_medical_rule:
        'TEGASKAN kepada pasien: JANGAN menghentikan obat gula/insulin secara sepihak tanpa evaluasi dan izin dokter yang meresepkan.',
    });
  }

  // 4. Obat Lambung
  const gastricMedMatches = ['omeprazole', 'lansoprazole', 'pantoprazole', 'sukralfat', 'antasida', 'obat lambung'].filter((kw) =>
    lower.includes(kw)
  );
  if (gastricMedMatches.length > 0) {
    alerts.push({
      category: 'GASTRIC_MEDS',
      matched_medications: gastricMedMatches,
      risk_level: 'PERHATIAN',
      herbal_guidance:
        'Hindari jahe dosis tinggi, lada hitam berlebih, dan minuman asam saat lambung masih sensitif. Beri jeda minimal 2 jam antara obat lambung dan seduhan kunyit hangat.',
      therapy_precaution:
        'Hindari penekanan perut keras dan posisi tengkurap terlalu lama bila ulu hati terasa begah.',
      mandatory_medical_rule:
        'Tetap ikuti jadwal konsumsi obat lambung sesuai anjuran dokter sambil membenahi pola makan & relaksasi diafragma.',
    });
  }

  // 5. Hamil
  if (lower.includes('hamil')) {
    alerts.push({
      category: 'PREGNANCY',
      matched_medications: ['Kehamilan'],
      risk_level: 'KONTRAINDIKASI',
      herbal_guidance:
        'Hindari ramuan herbal pekat (kayu manis dosis tinggi, sambiloto, jahe dosis besar); cukup hidrasi air hangat dan nutrisi makanan utuh.',
      therapy_precaution:
        'KONTRAINDIKASI MUTLAK titik LI4 Hegu, SP6 Sanyinjiao, GB21 Jianjing, dan penekanan dalam area sakral/lumbal. Gunakan posisi miring kiri dengan bantal penyangga.',
      mandatory_medical_rule:
        'Selalu konsultasikan setiap perubahan suplemen atau keluhan kehamilan bersama dokter kandungan/bidan.',
    });
  }

  // 6. Riwayat Operasi Tulang Belakang / Pasang Pen / Stroke
  if (
    lower.includes('operasi tulang belakang') ||
    lower.includes('pasang pen') ||
    lower.includes('stroke')
  ) {
    alerts.push({
      category: 'SPINAL_SURGERY_STROKE',
      matched_medications: ['Riwayat Operasi Tulang Belakang / Stroke'],
      risk_level: 'KONTRAINDIKASI',
      herbal_guidance:
        'Jika pasien riwayat stroke sedang minum pengencer darah, wajib ikuti pembatasan herbal antiplatelet (hindari jahe/kunyit/bawang putih dosis tinggi).',
      therapy_precaution:
        'DILARANG melakukan penekanan langsung pada segmen operasi/pen tulang belakang atau manipulasi hentakan leher. Fokus pada pelepasan otot sekitar secara lembut & progresif.',
      mandatory_medical_rule:
        'Terapi Ruang Pulih bersifat pendamping rehabilitasi fungsional dan tidak menggantikan kontrol medis spesialis.',
    });
  }

  return alerts;
}

// ============================================================================
// DYNAMIC CONTEXT-MATCHED SELECTOR
// ============================================================================
export interface KnowledgeSelectionInput {
  complaint_text?: string;
  complaint_areas?: string[];
  service_type?: ClinicServiceType | string;
  systolic_bp?: number | null;
  diastolic_bp?: number | null;
  blood_sugar_mgdl?: number | null;
  palpation_text?: string;
  practitioner_notes?: string;
  medications_categories?: string[];
  specific_medications?: string;
  legacy_medications_json?: unknown[];
  stress_level?: number | null;
  avg_sleep_hours?: number | null;
  red_flag_checklist?: string[];
  has_red_flag_flag?: boolean;
}

export function selectClinicalKnowledgeContext(input: KnowledgeSelectionInput): MatchedClinicalKnowledge {
  const areasText = (input.complaint_areas || []).join(' ');
  const combined = [
    input.complaint_text || '',
    areasText,
    input.palpation_text || '',
    input.practitioner_notes || '',
    input.service_type || '',
  ]
    .join(' ')
    .toLowerCase();

  // 1. Evaluate Red Flags deterministically
  const redFlagEval = evaluateClinicalRedFlags({
    systolic_bp: input.systolic_bp,
    diastolic_bp: input.diastolic_bp,
    blood_sugar_mgdl: input.blood_sugar_mgdl,
    complaint_text: `${input.complaint_text || ''} ${areasText}`,
    palpation_text: input.palpation_text,
    practitioner_notes: input.practitioner_notes,
    red_flag_checklist: input.red_flag_checklist,
    has_red_flag_flag: input.has_red_flag_flag,
    medications_categories: input.medications_categories,
    specific_medications: input.specific_medications,
  });

  // 2. Evaluate Drug Interactions deterministically
  const drugInteractions = evaluateDrugInteractions(
    input.medications_categories,
    input.specific_medications,
    input.legacy_medications_json
  );

  // 3. Match Pillar 1 (Neuromuscular) modules
  const neuroIds = new Set<NeuromuscularProtocolRef['id']>();

  const hasCervical =
    /leher|bahu|pundak|tengkuk|punggung atas|migrain|pusing|vertigo|kepala|kesemutan tangan|kebas tangan|jari tangan|cervical|c1|c7|trapezius|scalene/.test(
      combined
    );
  const hasLumbar =
    /pinggang|lumbal|l4|l5|s1|saraf kejepit|skiatika|sciatica|bokong|paha|betis|telapak kaki|kebas kaki|kesemutan kaki|piriformis|hnp|ekstremitas bawah/.test(
      combined
    );
  const hasVascularMetabolic =
    /tensi|hipertensi|darah tinggi|gula darah|diabetes|metabolik|kolesterol|pegal berat menyeluruh|ekstremitas dingin/.test(
      combined
    ) ||
    (input.systolic_bp !== null && input.systolic_bp !== undefined && input.systolic_bp >= 140) ||
    (input.diastolic_bp !== null && input.diastolic_bp !== undefined && input.diastolic_bp >= 90) ||
    (input.blood_sugar_mgdl !== null && input.blood_sugar_mgdl !== undefined && input.blood_sugar_mgdl >= 140) ||
    drugInteractions.some((d) => d.category === 'ANTIHYPERTENSIVE' || d.category === 'ANTIDIABETIC');
  const hasGastricAutonomic =
    /lambung|gerd|maag|asam lambung|begah|ulu hati|dada tertekan|cemas|panik|insomnia|sulit tidur|psikosomatis|diafragma|napas dangkal|hipnoterapi/.test(
      combined
    );

  if (hasCervical) neuroIds.add('cervical_shoulder_head');
  if (hasLumbar) neuroIds.add('lumbar_sciatica_lower');
  if (hasVascularMetabolic) neuroIds.add('vascular_bp_metabolic');
  if (hasGastricAutonomic) neuroIds.add('gastric_autonomic_thoracic');

  if (neuroIds.size === 0) {
    neuroIds.add('cervical_shoulder_head');
    neuroIds.add('vascular_bp_metabolic');
  }

  // 4. Match Pillar 2 (Herbal) modules with safety filtering
  const herbalIds = new Set<HerbalProtocolRef['id']>();
  const hasAnticoagulant = drugInteractions.some((d) => d.category === 'ANTICOAGULANT');
  const isPregnant = drugInteractions.some((d) => d.category === 'PREGNANCY');
  const hasGastricIssue =
    /lambung|gerd|maag|asam lambung|begah|ulu hati|psikosomatis/.test(combined) ||
    drugInteractions.some((d) => d.category === 'GASTRIC_MEDS');
  const hasHighBP =
    /tensi|hipertensi|darah tinggi/.test(combined) ||
    (input.systolic_bp !== null && input.systolic_bp !== undefined && input.systolic_bp >= 140) ||
    drugInteractions.some((d) => d.category === 'ANTIHYPERTENSIVE');
  const hasHighSugar =
    /gula darah|diabetes|kencing manis/.test(combined) ||
    (input.blood_sugar_mgdl !== null && input.blood_sugar_mgdl !== undefined && input.blood_sugar_mgdl >= 140) ||
    drugInteractions.some((d) => d.category === 'ANTIDIABETIC');

  if ((hasLumbar || hasCervical) && !hasAnticoagulant && !hasGastricIssue && !isPregnant) {
    herbalIds.add('anti_inflammatory_nerve');
  }
  if (hasHighBP && !isPregnant) {
    herbalIds.add('vascular_bp_support');
  }
  if (hasHighSugar && !isPregnant) {
    herbalIds.add('glycemic_stability');
  }
  if (hasGastricIssue && !hasAnticoagulant && !isPregnant) {
    herbalIds.add('gastric_psychosomatic');
  }
  // If patient has pain + gastric, prefer gentle gastric kunyit rather than spicy ginger
  if ((hasLumbar || hasCervical) && hasGastricIssue && !hasAnticoagulant && !isPregnant) {
    herbalIds.add('gastric_psychosomatic');
  }
  if (herbalIds.size === 0 && !hasAnticoagulant && !isPregnant) {
    herbalIds.add('anti_inflammatory_nerve');
  }

  // 5. Match Pillar 3 (Mind-Body / CHt) protocols
  const mindBodyIds = new Set<MindBodyProtocolRef['id']>();
  const highStress = (input.stress_level ?? 0) >= 6 || /cemas|stres|pikiran|emosi|hipnoterapi|dada tertekan|lambung|gerd/.test(combined);
  const poorSleep = (input.avg_sleep_hours !== null && input.avg_sleep_hours !== undefined && input.avg_sleep_hours < 6.5) || /insomnia|sulit tidur|bangun malam/.test(combined);
  const hasSpasmOrPain = hasCervical || hasLumbar || /spasme|kaku|nyeri/.test(combined);

  if (highStress || hasHighBP) mindBodyIds.add('physiological_sigh');
  if (poorSleep || highStress || input.service_type === 'Hipnoterapi Klinis' || input.service_type === 'Integratif') {
    mindBodyIds.add('parasympathetic_478_box');
  }
  if (hasSpasmOrPain) mindBodyIds.add('somatic_body_scan_pmr');
  if (mindBodyIds.size === 0) {
    mindBodyIds.add('physiological_sigh');
    mindBodyIds.add('parasympathetic_478_box');
  }

  const neuromuscularRefs = Array.from(neuroIds).map((id) => PILLAR_1_NEUROMUSCULAR[id]);
  const herbalRefs = Array.from(herbalIds).map((id) => PILLAR_2_HERBALS[id]);
  const mindBodyRefs = Array.from(mindBodyIds).map((id) => PILLAR_3_MIND_BODY[id]);

  // Build crisp context block for Gemini prompt injection
  const lines: string[] = [];
  lines.push('=== BASIS REFERENSI KLINIS TERPILIH (CONTEXT-MATCHED RUANG PULIH MAKASSAR) ===');
  lines.push(`STATUS RED FLAG DETERMINISTIK: ${redFlagEval.urgency_level} (has_red_flag=${redFlagEval.has_red_flag})`);
  lines.push(`Temuan Red Flag: ${redFlagEval.findings.join(' | ')}`);
  lines.push(`Tindakan Wajib Red Flag: ${redFlagEval.action}`);
  lines.push('');

  lines.push('--- PILAR 1: NEUROMUSKULAR, DERMATOM & TITIK TOTOK/AKUPRESUR (WHO & TRAVELL-SIMONS) ---');
  for (const ref of neuromuscularRefs) {
    lines.push(`[${ref.title}]`);
    lines.push(`- Dermatom/Cakupan: ${ref.dermatome_scope}`);
    lines.push(`- Otot Kunci: ${ref.key_muscles.join(', ')}`);
    lines.push(
      `- Titik Spesifik: ${ref.acupressure_points.map((p) => `${p.code} ${p.name} (${p.location_and_role})`).join('; ')}`
    );
    lines.push(`- Teknik Terukur: ${ref.techniques.join(' | ')}`);
    if (ref.diagnostic_differentiators?.length) {
      lines.push(`- Pembeda Klinis: ${ref.diagnostic_differentiators.join(' | ')}`);
    }
    lines.push(`- Kehati-hatian: ${ref.precautions.join(' | ')}`);
  }
  lines.push('');

  lines.push('--- PILAR 2: HERBAL NUSANTARA TERUKUR, INTERAKSI OBAT & POLA MAKAN MAKASSAR ---');
  if (drugInteractions.length > 0) {
    lines.push('MATRIKS INTERAKSI OBAT WAJIB DIPATUHI:');
    for (const d of drugInteractions) {
      lines.push(
        `- [${d.risk_level}] Obat/Kondisi (${d.matched_medications.join(', ')}): Herbal: ${d.herbal_guidance} | Terapi: ${d.therapy_precaution} | Aturan Medis: ${d.mandatory_medical_rule}`
      );
    }
  } else {
    lines.push('Matriks Interaksi Obat: Belum ada obat rutin berisiko tinggi yang dilaporkan (tetap jaga dosis kuliner terukur).');
  }

  if (herbalRefs.length > 0) {
    lines.push('Protokol Herbal Cocok:');
    for (const h of herbalRefs) {
      lines.push(`- ${h.title}: Bahan: ${h.exact_ingredients.join('; ')}. Cara & Jam: ${h.preparation_and_timing}. Durasi: ${h.duration}.`);
    }
  } else {
    lines.push(
      'Protokol Herbal: Dibatasi / tidak dianjurkan ramuan herbal aktif karena kontraindikasi obat pengencer darah atau kehamilan; fokus hidrasi air hangat & nutrisi utuh.'
    );
  }
  lines.push(`Pola Makan Lokal Makassar: ${MAKASSAR_DAILY_NUTRITION_GUIDELINES.join(' | ')}`);
  lines.push('');

  lines.push('--- PILAR 3: MIND-BODY MEDICINE, SARAF VAGUS & HIPNOTERAPI KLINIS (CHt) ---');
  lines.push(`Mekanisme Fisiologis: ${CORTISOL_STRESS_MECHANISM}`);
  for (const mb of mindBodyRefs) {
    lines.push(`- ${mb.name} (${mb.timing_and_duration}): ${mb.exact_steps.join(' ')}`);
  }
  lines.push('');

  lines.push('--- PILAR 4: REAKSI ADAPTASI PASCA TERAPI (24–48 JAM) ---');
  lines.push(`Wajar: ${PILLAR_4_POST_THERAPY_ADAPTATION.normal_24_48h_reactions.join(' | ')}`);
  lines.push(`Wajib Lapor WA Cepat: ${PILLAR_4_POST_THERAPY_ADAPTATION.when_to_report_wa_immediately.join(' | ')}`);

  return {
    red_flag_evaluation: redFlagEval,
    matched_pillars: {
      neuromuscular_ids: Array.from(neuroIds),
      herbal_ids: Array.from(herbalIds),
      mind_body_ids: Array.from(mindBodyIds),
    },
    neuromuscular_refs: neuromuscularRefs,
    herbal_refs: herbalRefs,
    drug_interactions: drugInteractions,
    makassar_nutrition_tips: MAKASSAR_DAILY_NUTRITION_GUIDELINES,
    mind_body_refs: mindBodyRefs,
    cortisol_stress_mechanism: CORTISOL_STRESS_MECHANISM,
    post_therapy_adaptation: PILLAR_4_POST_THERAPY_ADAPTATION,
    prompt_context_block: lines.join('\n'),
  };
}
