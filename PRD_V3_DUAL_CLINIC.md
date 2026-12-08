# PRD V3 — RUANG PULIH OS DUAL-CLINIC CLINICAL EMR & STAGED AI ENGINE

**Versi:** 3.0 (Fase A–D Roadmap)  
**Praktisi Utama:** Ahmad Jawahir Zain, CHt  
**Lokasi Klinik:** Jl. Batua Raya 10B No. 9, Makassar (Zona Waktu Tunggal: `Asia/Makassar` / WITA, UTC+8)  
**Status Fase Aktif:** Fase A — Fondasi Database Dual-Klinik (`ts_*` vs `hp_*`), MRN, Cross-Referral Terisolasi & Workspace Switcher `/admin`.

---

## 1. Visi Arsitektur Dual-Klinik

Ruang Pulih OS V3 memisahkan secara struktural dan operasional dua layanan klinis yang memiliki karakter asesmen, protokol terapi, dan tingkat kerahasiaan data berbeda dalam satu aplikasi Next.js + Supabase, dilindungi oleh autentikasi `/admin` utama (Supabase Auth + `ADMIN_EMAILS`, tanpa PIN tambahan):

1. **Klinik Totok Saraf & Metabolik (`totok_saraf` / prefix `ts_*`)**
   - Nomor Rekam Medis: `RM-TS-YYYY-NNNN` (contoh: `RM-TS-2026-0001`).
   - Fokus klinis: nyeri somatik & muskuloskeletal, kesemutan/kebas saraf tepi, keluhan metabolik (tensi, gula darah, asam lambung/GERD), palpasi & tes gerak fisik, serta rencana tindakan titik totok saraf & edukasi gaya hidup.
   - Indikator progres utama: skala nyeri **VAS (0–10)**, tekanan darah (sistolik/diastolik), dan gula darah.

2. **Klinik Hipnoterapi Klinis (`hipnoterapi` / prefix `hp_*`)**
   - Nomor Rekam Medis: `RM-HP-YYYY-NNNN` (contoh: `RM-HP-2026-0001`).
   - Fokus klinis: psikosomatis, kecemasan, trauma emosional, fobia, insomnia psikogenik, hambatan kebiasaan/performa, profil **VAKOG**, **Safe Place**, nilai/spiritual (`ISLAMI_DOA` | `NETRAL_UNIVERSAL`), formulasi 4P, induksi & skrip CHt penuh siap baca.
   - Indikator progres utama: skala distress **SUDS (0–10)** pra-sesi vs pasca-sesi dan `anchor_cue_established`.

---

## 2. Guardrail Mutlak & Kompatibilitas Produksi

1. **Zero Data Loss & 100% Backward Compatible**
   - Seluruh tabel produksi eksisting (`patients`, `appointments`, `patient_intakes`, `clinical_protocols`, `leads_triage`, `progress_logs`, `wa_queue`, `ai_usage_logs`, `review_feedbacks`, `patient_reviews`, `wa_bot_*`) **tidak pernah dihapus, diganti nama, atau dirusak strukturnya**.
   - Semua alur publik (triage quiz, booking slot WITA, portal pasien, bot WA resepsionis, reminder H-1/H-2j Fonnte Free) wajib tetap berjalan tanpa gangguan.
   - Penambahan kolom pada `appointments` (`clinic_domain`, `domain_patient_id`) bersifat opsional/nullable dengan fallback aman di lapisan aplikasi jika migrasi SQL `008_dual_clinic_v3.sql` belum dijalankan di produksi.

2. **Isolasi Mutlak Data Klinis (`ts_*` vs `hp_*`)**
   - Profil medis, riwayat kunjungan (*encounters*), keluhan trauma, VAKOG, skrip hipnoterapi, dan catatan sesi Hipnoterapi **dilarang keras** bercampur atau disalin ke domain Totok Saraf, begitu pula sebaliknya.
   - **Rujukan Lintas Klinik (`clinic_cross_referrals`)** HANYA boleh menyalin 4 identitas dasar non-klinis:
     1. `full_name`
     2. `wa_number` (normalized `628...`)
     3. `age`
     4. `gender`
   - Field medis/psikologis seperti `allergies_json`, `medical_history_json`, `active_medications_json`, `safe_place_description`, `psychiatric_meds_notes`, `subjective_json`, `client_intake_json`, `ai_formulation_json`, `ai_script_protocol_json`, dan catatan klinis apa pun **wajib tidak pernah disalin** saat rujukan lintas klinik.

3. **Kepatuhan Klinis & Komunikasi**
   - **0 kata "dokter"** di seluruh UI, prompt AI, dan pesan WA. Gelar resmi praktisi: **`Ahmad Jawahir Zain, CHt`**.
   - **0 klaim kesembuhan absolut** (dilarang menggunakan frasa seperti "sembuh 100%", "sembuh total", "dijamin sembuh").
   - **Pesan WA Fonnte Free bebas tautan `https://`** pada jalur notifikasi otomatis.
   - **Zero Secret Leak:** Dilarang mencetak/membocorkan token, API key, `SUPABASE_SERVICE_ROLE_KEY`, atau kredensial ke log maupun client bundle.

---

## 3. Arsitektur Skema Database V3 (`008_dual_clinic_v3.sql`)

### 3.1 Domain Totok Saraf (`ts_*`)
- `ts_patients`: `id` (UUID PK), `mrn` (TEXT UNIQUE, `RM-TS-YYYY-NNNN`), `legacy_patient_id` (UUID NULLABLE -> `patients.id`), `full_name`, `wa_number` (normalized `628...`), `age`, `gender`, `occupation_posture`, `allergies_json` (JSONB), `medical_history_json` (JSONB), `active_medications_json` (JSONB), `created_at`, `updated_at`.
- `ts_encounters`: `id` (UUID PK), `ts_patient_id` (FK -> `ts_patients.id`), `appointment_id` (UUID NULLABLE -> `appointments.id`), `visit_number` (INT), `encounter_date` (TIMESTAMPTZ), `status` (`DRAFT` | `SIGNED_LOCKED`), `subjective_json`, `objective_json`, `safety_screening_json`, `lifestyle_json`, `ai_reasoning_json`, `ai_protocol_json`, `practitioner_execution_notes`, `post_session_vas` (INT NULLABLE), `signed_at` (TIMESTAMPTZ NULLABLE), `created_at`, `updated_at`.

### 3.2 Domain Hipnoterapi Klinis (`hp_*`)
- `hp_patients`: `id` (UUID PK), `mrn` (TEXT UNIQUE, `RM-HP-YYYY-NNNN`), `legacy_patient_id` (UUID NULLABLE -> `patients.id`), `full_name`, `wa_number` (normalized `628...`), `age`, `gender`, `life_role_occupation`, `vakog_dominant` (`VISUAL` | `AUDITORI` | `KINESTETIK` | `CAMPURAN`), `safe_place_description`, `value_preference` (`ISLAMI_DOA` | `NETRAL_UNIVERSAL`), `psychiatric_meds_notes`, `created_at`, `updated_at`.
- `hp_encounters`: `id` (UUID PK), `hp_patient_id` (FK -> `hp_patients.id`), `appointment_id` (UUID NULLABLE -> `appointments.id`), `visit_number` (INT), `encounter_date` (TIMESTAMPTZ), `status` (`DRAFT` | `SIGNED_LOCKED`), `client_intake_json`, `mind_profile_json`, `safety_screening_json`, `ai_formulation_json`, `ai_script_protocol_json`, `session_response_notes`, `suds_post` (INT NULLABLE), `anchor_cue_established`, `signed_at` (TIMESTAMPTZ NULLABLE), `created_at`, `updated_at`.

### 3.3 Kolom Domain di `appointments` & Tabel Audit Rujukan
- `appointments.clinic_domain`: `TEXT` (`'totok_saraf' | 'hipnoterapi'`), auto-backfill berbasis `package_type`, `notes`, dan jam slot WITA.
- `appointments.domain_patient_id`: `UUID NULLABLE`, merujuk ke `ts_patients.id` atau `hp_patients.id` sesuai `clinic_domain`.
- `clinic_cross_referrals`: `id`, `from_domain`, `from_patient_id`, `to_domain`, `to_patient_id`, `referral_reason`, `created_at`.
- **Generator MRN Anti-Bentrok:** Menggunakan tabel counter atomik `clinic_mrn_sequences (domain, year, last_number)` dengan fungsi SQL `generate_clinic_mrn(p_domain TEXT, p_year INT)` yang melakukan upsert atomik (`ON CONFLICT DO UPDATE`) sehingga aman dari race condition.
- **Row Level Security (RLS):** Aktif di semua tabel baru (`ts_patients`, `ts_encounters`, `hp_patients`, `hp_encounters`, `clinic_cross_referrals`, `clinic_mrn_sequences`) dengan akses penuh HANYA untuk `service_role` dan `authenticated` (admin praktisi); `anon` tidak diberi akses baca/tulis pada tabel rekam medis klinis V3.

---

## 4. Alur Kuesioner 4-Langkah di Klinik (Target Fase B & C)

### 4.1 Alur 4-Langkah Klinik Totok Saraf (Meja Terapi)
1. **Langkah 1 — Subjektif & Peta Nyeri:** Lokasi keluhan, sisi tubuh, sifat rasa, pemicu, pereda, durasi, skor **VAS (0–10)**.
2. **Langkah 2 — Objektif & Pemeriksaan Fisik:** Tensi (sistolik/diastolik), gula darah, 3 tes gerak fungsional, temuan palpasi ketegangan/trigger point.
3. **Langkah 3 — Skrining Keamanan (Red Flag):** Obat aktif (pengencer darah, steroid, antihipertensi) & 5 ceklis red flag medis untuk rujukan fasilitas medis bila perlu.
4. **Langkah 4 — Gaya Hidup & Catatan Praktisi:** Postur kerja, pola tidur, hidrasi, catatan eksekusi titik terapi, serta **VAS pasca-sesi**.

### 4.2 Alur 4-Langkah Klinik Hipnoterapi Klinis (Ruang Konseling)
1. **Langkah 1 — Keluhan Verbatim & Target Konkret:** Kata-kata klien apa adanya, kategori isu, skor **SUDS pra-sesi (0–10)**, target hasil terukur, pemetaan 4P (*Predisposing, Precipitating, Perpetuating, Protective*), dan lokasi sensasi somatik.
2. **Langkah 2 — Profil Pikiran & Nilai:** Dominasi **VAKOG**, deskripsi *Safe Place*, preferensi nilai (`ISLAMI_DOA` / `NETRAL_UNIVERSAL`), pengalaman & kekhawatiran terhadap hipnosis.
3. **Langkah 3 — Skrining Keamanan CHt:** Riwayat obat psikiatri & 3 ceklis kontraindikasi CHt (psikosis aktif, ideasi bunuh diri akut, gangguan kesadaran berat).
4. **Langkah 4 — Respons Sesi & Penguncian Anchor:** Catatan kedalaman trance/respons sesi, **SUDS pasca-sesi**, dan `anchor_cue_established`.

---

## 5. Staged AI Pipeline 2-Tahap (Target Fase B & C)

Menggunakan Gemini API dengan dynamic model detection dan pelacakan biaya IDR (`ai_usage_logs`), tanpa hardcode string versi model yang rawan deprecated:

- **Stage 1 — Clinical Reasoner (`ai_reasoning_json` / `ai_formulation_json`)**
  - *Totok Saraf:* Analisis korelasi somatik-metabolik, validasi red flag, prioritas segmen saraf/otot, dan kontraindikasi tekanan.
  - *Hipnoterapi:* Formulasi klinis 4P, identifikasi akar emosional & *secondary gain*, evaluasi kesiapan sugestibilitas VAKOG, dan cek keamanan CHt.

- **Stage 2 — Actionable Protocol Generator (`ai_protocol_json` / `ai_script_protocol_json`)**
  - *Totok Saraf:* **Peta Harta Karun Praktisi** (urutan titik totok saraf langkah-demi-langkah, durasi & intensitas aman, modifikasi postur, serta panduan latihan rumah ramah pasien).
  - *Hipnoterapi:* **Blueprint CHt + Skrip Penuh Siap Baca** (Pre-Talk, Induksi sesuai VAKOG, Deepening, Safe Place, Terapi Inti/Reframing/Parts/Forgiveness sesuai preferensi nilai, Anchoring, Emerging) + **Peta Harta Karun Klien**.

- **Locking & Auditability:** Setiap *encounter* berawal dari status `DRAFT` dan dapat dikunci menjadi `SIGNED_LOCKED` (`signed_at`) oleh Ahmad Jawahir Zain, CHt setelah sesi selesai.

---

## 6. Rencana 4 Fase Implementasi (Fase A–D)

- **Fase A (Fondasi Database Dual-Klinik & Workspace Switcher `/admin`)**: Skema SQL `008_dual_clinic_v3.sql`, skrip backfill idempoten, service `dual-clinic.ts`, API domain & cross-referral, auto-routing booking, Workspace Switcher Emerald vs Indigo + Direktori Database Pasien di `/admin`.
- **Fase B (EMR & Staged AI Pipeline Klinik Totok Saraf)**: Halaman rekam medis khusus `ts_patients` & `ts_encounters`, form 4-langkah meja terapi, Staged AI 2-tahap (Reasoner → Peta Harta Karun), dan penguncian `SIGNED_LOCKED`.
- **Fase C (EMR & Staged AI Pipeline Klinik Hipnoterapi Klinis)**: Halaman rekam medis terisolasi `hp_patients` & `hp_encounters`, form 4-langkah CHt (VAKOG, 4P, SUDS), Staged AI 2-tahap (Formulasi 4P → Full CHt Script siap baca), dan tracking SUDS pra/pasca-sesi.
- **Fase D (Analitik Longitudinal, Audit Privasi & Sinkronisasi Portal Pasien)**: Grafik tren VAS/Tensi & SUDS lintas kunjungan, laporan operasional per domain, serta integrasi ringkasan edukatif yang aman ke portal pasien.
