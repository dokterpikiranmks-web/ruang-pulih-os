/**
 * Deterministic Indonesian Layman Translator for Ruang Pulih OS V3
 * Converts stored/live clinical & anatomical jargon into plain, actionable Indonesian
 * so practitioners without medical degrees and patients can read every card immediately.
 */

const EXACT_PHRASE_REPLACEMENTS: Array<[RegExp, string]> = [
  // Point labels (old WHO + Pinyin + Latin format -> Plain Indonesian landmark)
  [/BL23\s*\([^)]*\)/gi, 'Otot pinggang kanan-kiri sejajar pusar (2 jari samping tulang belakang)'],
  [/BL25\s*\([^)]*\)/gi, 'Otot pinggang bawah di atas tulang pinggul (2 jari samping tulang belakang)'],
  [/GB30\s*\([^)]*\)/gi, 'Cekungan otot bokong bagian samping luar'],
  [/BL40\s*\([^)]*\)/gi, 'Tengah lipatan belakang lutut (sentuh lembut)'],
  [/BL36\s*\([^)]*\)/gi, 'Tengah garis lipatan bawah bokong'],
  [/BL57\s*\([^)]*\)/gi, 'Cekungan tengah belakang otot betis'],
  [/BL60\s*\([^)]*\)/gi, 'Cekungan antara mata kaki luar dan urat tumit'],
  [/BL13[–-]BL17\s*\([^)]*\)/gi, '2 jari samping tulang punggung area belikat atas/tengah'],
  [/BL20[–-]BL21\s*\([^)]*\)/gi, '2 jari samping tulang punggung tengah sejajar ulu hati'],
  [/BL21\s*\([^)]*\)/gi, '2 jari samping tulang punggung tengah sejajar ulu hati'],
  [/GB20\s*\([^)]*\)/gi, 'Dua cekungan di bawah dasar tengkorak belakang'],
  [/GB21\s*\([^)]*\)/gi, 'Puncak otot bahu antara leher dan sendi bahu'],
  [/SI11\s*\([^)]*\)/gi, 'Tengah tulang belikat kiri/kanan'],
  [/LI4\s*\([^)]*\)/gi, 'Sela otot antara jempol dan telunjuk tangan'],
  [/LI10\s*\([^)]*\)/gi, '2 jari ke arah tangan dari lipatan siku luar'],
  [/LI11\s*\([^)]*\)/gi, 'Ujung luar lipatan siku'],
  [/PC6\s*\([^)]*\)/gi, '3 jari di atas lipatan pergelangan tangan sisi dalam'],
  [/CV12\s*\([^)]*\)/gi, 'Ulu hati / pertengahan ujung tulang dada dan pusar (sentuh lembut)'],
  [/ST36\s*\([^)]*\)/gi, '4 jari di bawah cekungan samping luar lutut'],
  [/SP9\s*\([^)]*\)/gi, 'Bawah lipatan sisi dalam lutut'],
  [/GB34\s*\([^)]*\)/gi, 'Cekungan samping luar tepat di bawah lutut'],
  [/SP6\s*\([^)]*\)/gi, '4 jari di atas mata kaki sisi dalam'],
  [/LV3\s*\([^)]*\)/gi, 'Punggung kaki di sela jari jempol dan jari kedua'],
  [/KI1\s*\([^)]*\)/gi, 'Cekungan tengah telapak kaki bagian depan'],

  // Old Stage 2 section titles & technique sentences
  [/Pemanasan Fasia\s*&\s*Penurunan Alarm Simpatis/gi, 'Pemanasan Otot & Menenangkan Tubuh'],
  [/Pelepasan Inti Jalur/gi, 'Totok & Pijat Inti Area'],
  [/Integrasi Segmen Penyangga\s*&\s*Drainase Lembut/gi, 'Melemaskan Otot Penyangga & Melancarkan Aliran Darah'],
  [/Pembuktian Instan Menit ke-55\s*&\s*Edukasi 21 Hari/gi, 'Tes Bukti Gerak Menit ke-55 & Panduan Rumah 21 Hari'],
  [/Sustained myofascial release paraspinal\s*\([^)]*\)/gi, 'Urut lembut memanjang di otot samping kanan-kiri tulang belakang (jangan tekan tulang tengahnya)'],
  [/Sustained myofascial release paraspinal/gi, 'Urut lembut memanjang di otot samping tulang belakang'],
  [/Usapan myofascial lembut searah serat otot/gi, 'Usapan hangat lembut searah otot'],
  [/Stripping myofascial sejajar tepi medial skapula/gi, 'Urut memanjang sejajar tepi dalam tulang belikat'],
  [/Myofascial release gluteus dengan tekanan bertahap/gi, 'Tekan-lepas lembut otot bokong bertahap'],
  [/Myofascial release sepanjang tepi atas skapula/gi, 'Urut pelan melonggarkan sepanjang bahu atas'],
  [/Myofascial release lengkung telapak/gi, 'Lemaskan telapak kaki secara lembut'],
  [/Myofascial release/gi, 'Urut lembut untuk melonggarkan otot'],
  [/myofascial/gi, 'otot dan jaringan'],
  [/Ischemic compression titik piriformis/gi, 'Tekan-tahan lembut pada cekungan otot bokong'],
  [/Ischemic compression/gi, 'Tekan-tahan lembut 15–20 detik'],
  [/Decompression gentle pelvic rocking/gi, 'Goyangkan pinggul pelan kanan-kiri agar otot mengendur'],
  [/Passive neck lateral stretch lembut/gi, 'Miringkan leher pelan ke samping tanpa menyentak'],
  [/Gentle nerve gliding pasif/gi, 'Ayun kaki pelan dibantu terapis agar jalur saraf tidak tertarik'],
  [/Suboccipital cradle release/gi, 'Menopang bagian belakang kepala dengan ujung jari secara tenang'],
  [/Diaphragmatic release super lembut/gi, 'Usapan hangat super lembut di area dada bawah'],
  [/Drainase lembut arah proksimal\s*\(bawah ke atas\)/gi, 'Usapan lembut dari mata kaki mengarah ke atas'],
  [/Drainase lembut dan peregangan pasif ringan/gi, 'Usapan panjang pelan mengarah ke atas dan peregangan santai'],
  [/Drainase kranial ritmis pelan/gi, 'Usapan pelan dan teratur dari dahi ke pelipis'],
  [/Drainase lembut/gi, 'Usapan lembut melancarkan aliran darah'],
  [/aliran balik/gi, 'aliran darah menuju jantung'],
  [/Manuver bunyi\s*\(HVLA thrust\)/gi, 'Membunyikan atau memelintir sendi secara paksa'],
  [/HVLA thrust/gi, 'hentakan bunyi sendi'],
  [/tulang belakang lumbal\/diskus menonjol/gi, 'ruas tulang pinggang atau bantalan sendi yang menonjol'],
  [/diskus menonjol/gi, 'bantalan tulang belakang yang menonjol'],
  [/tulang belakang lumbal/gi, 'tulang belakang pinggang'],
  [/prosesus spinosus\s*[A-Z0-9–-]*/gi, 'bagian tengah ruas tulang belakang'],
  [/trigonum karotikum/gi, 'area pembuluh nadi leher'],
  [/arteri karotis/gi, 'pembuluh nadi besar di leher'],
  [/arteri poplitea/gi, 'pembuluh darah di lipatan belakang lutut'],

  // Anatomical & clinical mechanism phrases
  [/Hipertonus upper trapezius\s*&\s*levator scapulae/gi, 'Otot bahu atas dan pangkal leher menegang keras'],
  [/postur forward-head/gi, 'posisi kepala sering maju/menunduk menatap layar'],
  [/jalur saraf servikal\s*[A-Z0-9–-]*/gi, 'jalur saraf di leher'],
  [/fascia suboksipital/gi, 'otot di bawah tengkorak belakang'],
  [/otot suboksipital/gi, 'otot di dasar tengkorak belakang'],
  [/Spasme protektif quadratus lumborum\s*&\s*erector spinae\s*[A-Z0-9–-]*/gi, 'Otot penyangga pinggang bawah mengunci kaku untuk melindungi pinggang'],
  [/mode spasme protektif/gi, 'mode kaku mengunci untuk melindungi tubuh'],
  [/spasme otot lokal/gi, 'otot area keluhan teraba mengeras'],
  [/spasme protektif/gi, 'kaku mengunci'],
  [/Spasme Otot Keras/gi, 'Otot Teraba Keras Mengunci'],
  [/Trigger Point Memantul/gi, 'Ada Titik Pegal yang Memantul'],
  [/trigger point release/gi, 'tekan-lepas titik pegal'],
  [/Trigger point rhomboid\s*&\s*trapezius tengah/gi, 'Otot di sela tulang belikat menegang menggumpal'],
  [/segmen torakal\s*[A-Z0-9–-]*/gi, 'punggung bagian tengah'],
  [/gluteus medius/gi, 'otot samping bokong'],
  [/otot piriformis|titik piriformis|piriformis lateral|piriformis/gi, 'otot dalam bokong'],
  [/serabut saraf iskiadikus|saraf skiatika/gi, 'jalur saraf utama dari bokong menuju kaki'],
  [/hamstring proksimal/gi, 'otot paha bagian belakang atas'],
  [/psoas/gi, 'otot lipat paha depan'],
  [/tendon kuadrisep/gi, 'urat otot paha depan'],
  [/otot gastrocnemius/gi, 'otot betis belakang'],
  [/patellofemoral/gi, 'sekitar tempurung lutut'],
  [/plantar fascia/gi, 'jaringan lengkung telapak kaki'],
  [/tibialis posterior/gi, 'otot bagian dalam betis bawah'],
  [/neuropati perifer ringan/gi, 'saraf ujung kaki yang sedang sensitif/kebas'],
  [/refleks viserosomatik lambung-saraf vagus/gi, 'hubungan saraf lambung dan ketegangan tubuh'],
  [/dispepsia fungsional/gi, 'lambung sensitif / maag'],
  [/otot interkostal/gi, 'otot di sela tulang iga'],
  [/Tension-type headache servikogenik/gi, 'Sakit kepala tegang yang berawal dari otot leher kaku'],
  [/sirkulasi mikro/gi, 'aliran darah halus'],
  [/luncuran serabut saraf/gi, 'kelancaran gerak saraf'],
  [/pelepasan fasia bertahap pada segmen/gi, 'totok dan urut lembut bertahap pada area'],
  [/pelepasan fasia/gi, 'upaya melemaskan otot yang kaku'],
  [/fasia/gi, 'jaringan pembungkus otot'],
  [/temuan palpasi/gi, 'hasil rabaan otot di ruang periksa'],
  [/\btendon Achilles\b/gi, 'urat belakang tumit'],
  [/\bviserosomatik\b/gi, 'hubungan saraf organ dalam dan otot'],
  [/\bsuboksipital\b/gi, 'dasar tengkorak belakang'],
  [/\bservikal\b/gi, 'area leher'],
  [/\btorakal\b/gi, 'punggung tengah'],
  [/\bsakral\b/gi, 'area tulang ekor'],
  [/\bpalpasi\b/gi, 'pemeriksaan rabaan otot'],
  [/provokatif/gi, 'yang memancing rasa sakit'],
  [/ortostatik/gi, 'saat bangkit berdiri'],
  [/interkostal/gi, 'sela tulang iga'],
  [/skapula/gi, 'tulang belikat'],
  [/kranial/gi, 'area kepala'],
  [/faset lumbal/gi, 'sendi pinggang bawah'],
  [/terowongan karpal/gi, 'jalur saraf di pergelangan tangan'],
  [/ekstensor\/fleksor/gi, 'penggerak jari dan pergelangan tangan'],
  [/\bfosa poplitea\b/gi, 'lipatan belakang lutut'],
  [/\bparaspinal\b/gi, 'otot kanan-kiri tulang belakang'],
  [/\blumbal\b/gi, 'pinggang bawah'],
  [/\bgluteal\b/gi, 'bawah bokong'],
  [/\bsimpatis\b/gi, 'mode siaga/tegang tubuh'],

  // Hypno clinical terms
  [/\bgut-brain axis\b/gi, 'hubungan pikiran dan lambung'],
  [/\bglobus sensation\b/gi, 'rasa mengganjal di tenggorokan'],
  [/\bfight-or-flight\b/gi, 'reaksi waspada menghadapi bahaya'],
  [/\bamigdala\b/gi, 'pusat rasa waspada di otak'],
  [/\bEye Fixation\b/gi, 'fokus tatapan titik nyaman'],
  [/\bProgressive Muscle Relaxation\b/gi, 'melemaskan otot tubuh secara bertahap'],
];

/**
 * Translates clinical/anatomical jargon in any text string into plain Indonesian.
 * Optionally preserves or strips trailing WHO point codes like ` (BL23)`.
 */
export function humanizeMedicalJargonId(
  text: string | null | undefined,
  options?: { stripPointCodes?: boolean }
): string {
  if (!text || typeof text !== 'string') return '';
  let out = text;

  for (const [pattern, replacement] of EXACT_PHRASE_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }

  if (options?.stripPointCodes) {
    out = out
      .replace(/\s*\((?:BL|GB|SI|LI|PC|CV|ST|SP|LV|KI)\d+(?:[–-](?:BL|GB|SI|LI|PC|CV|ST|SP|LV|KI)?\d+)?\)/gi, '')
      .replace(/\s*\((?:Yintang|Taiyang)\)/gi, '');
  }

  return out.replace(/\s{2,}/g, ' ').trim();
}

/**
 * Recursively transforms all string fields inside an object/array using `humanizeMedicalJargonId`.
 */
export function humanizeClinicalObject<T>(
  value: T,
  options?: { stripPointCodes?: boolean }
): T {
  if (typeof value === 'string') {
    return humanizeMedicalJargonId(value, options) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => humanizeClinicalObject(item, options)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = humanizeClinicalObject(v, options);
    }
    return out as T;
  }
  return value;
}
