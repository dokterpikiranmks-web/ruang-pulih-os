# TASKS V3 — RUANG PULIH OS DUAL-CLINIC ROADMAP (FASE A–D)

Dokumen pelacakan eksekusi bertahap untuk transformasi Ruang Pulih OS V3 dengan isolasi penuh **Klinik Totok Saraf & Metabolik (`ts_*`)** dan **Klinik Hipnoterapi Klinis (`hp_*`)**.

---

## FASE A — Fondasi Database Dual-Klinik & Workspace Switcher `/admin`

- [x] **A.1 Audit Skema Produksi & Alur Eksisting**
  - Audit migrasi `001`–`007`, `src/types/database.ts`, `src/app/admin/page.tsx`, `src/app/api/appointments/book/route.ts`, `src/app/api/admin/appointments/manual-book/route.ts`, dan `src/lib/wa/receptionist-engine.ts`.
- [x] **A.2 Dokumentasi Arsitektur Persisten**
  - Tulis `PRD_V3_DUAL_CLINIC.md` dan `TASKS_V3.md` di root proyek.
- [x] **A.3 Migrasi SQL Idempoten (`supabase/migrations/008_dual_clinic_v3.sql`)**
  - Tabel `ts_patients` & `ts_encounters` (Domain Totok Saraf, MRN `RM-TS-YYYY-NNNN`).
  - Tabel `hp_patients` & `hp_encounters` (Domain Hipnoterapi, MRN `RM-HP-YYYY-NNNN`).
  - Kolom opsional `appointments.clinic_domain` & `appointments.domain_patient_id` + backfill otomatis berbasis layanan.
  - Tabel `clinic_cross_referrals` & counter atomik `clinic_mrn_sequences` + fungsi SQL `generate_clinic_mrn`.
  - RLS ketat & grant privileges mengikuti pola keamanan produksi.
- [x] **A.4 Skrip Backfill Idempoten (`scripts/backfill-dual-clinic.mjs`)**
  - Mode default `--dry-run`, mode eksekusi `--execute`.
  - Migrasi aman data lama (`patients`, `appointments`, `patient_intakes`, `clinical_protocols`) ke domain `ts_*` atau `hp_*` tanpa duplikasi dan tanpa menghapus data lama.
- [x] **A.5 Layer Service, API Domain & Routing Booking Otomatis**
  - Modul `src/lib/clinic/dual-clinic.ts`: `resolveClinicDomain`, `ensureDomainPatient`, `crossReferPatient`, `formatClinicMrn`, fallback aman bila migrasi 008 belum dijalankan.
  - Update `src/types/database.ts` untuk definisi tipe tabel V3.
  - Endpoint `GET /api/admin/clinic/patients?domain=totok_saraf|hipnoterapi&q=...`.
  - Endpoint `POST /api/admin/clinic/refer` (salin HANYA Nama, WA, Usia, Gender — 0 catatan medis/trauma).
  - Sinkronisasi otomatis di `POST /api/appointments/book`, `POST /api/admin/appointments/manual-book`, dan booking WA bot.
- [x] **A.6 Workspace Switcher & Direktori Database Pasien di `/admin`**
  - Workspace Switcher di header `/admin`: **Klinik Totok Saraf (Emerald)**, **Klinik Hipnoterapi (Indigo)**, dan **Semua Hari Ini** (kalender bentrok lintas layanan).
  - KPI omzet, jadwal hari ini, pasien hadir, dan antrean jadwal otomatis terfilter sesuai workspace aktif.
  - Sub-tab **Database Pasien** dengan kolom No. RM (`RM-TS-*` / `RM-HP-*`), Nama & WA, Total Kunjungan, Ringkasan Keluhan Terakhir, Progres VAS/Tensi atau SUDS, aksi `Buka Rekam Medis`, `+ Sesi Lagi`, dan modal `Rujuk ke Klinik Lain`.
  - Banner pemberitahuan ramah bila migrasi SQL `008_dual_clinic_v3.sql` belum dijalankan di Supabase produksi (tanpa error 500).
- [x] **A.7 Gerbang Build-Test-Pass & Deploy Fase A**
  - Buat `scripts/test-dual-clinic.mjs` dan daftarkan di `npm run test:all`.
  - Verifikasi `npx tsc --noEmit`, `npm run test:all`, dan `npm run build` 100% PASS.
  - Commit & push ke `origin main`.

---

## FASE B — Kuesioner Klinik 4-Langkah, Encounter SOAP Terkunci & Grafik Progres Longitudinal

- [x] **B.1 API Encounter Longitudinal & Auto-Sync Profil Master (`/api/admin/clinic/`)**
  - `GET /api/admin/clinic/patients/[id]?domain=totok_saraf|hipnoterapi` (dukung domain ID maupun fallback `legacy_patient_id`).
  - `POST /api/admin/clinic/encounters` (`visit_number` otomatis +1, status `DRAFT`, auto-sync profil master).
  - `PATCH /api/admin/clinic/encounters/[encounterId]` (proteksi HTTP 409 untuk `SIGNED_LOCKED`, dukungan `unlock` beralasan revisi).
  - `POST /api/admin/clinic/encounters/[encounterId]/sign` (evaluasi pasca-sesi VAS/SUDS + Anchor + kunci `SIGNED_LOCKED`).
- [x] **B.2 Dua Kuesioner Klinik 4-Langkah Terpisah Total**
  - `TotokAssessmentStepper.tsx` (Tema Emerald, ±2 menit: Keluhan & VAS → Objektif Tensi/GDS/3 Tes Gerak/Palpasi → Obat Rutin & 5 Red Flag → Kebiasaan & Catatan, auto-save per langkah).
  - `HypnoAssessmentStepper.tsx` (Tema Indigo, ±3 menit standar CHt: Verbatim & SUDS → Peta 4P & Somatic Signal → VAKOG, Safe Place & Nilai → Obat Psikiatri & 3 Kontraindikasi CHt).
- [x] **B.3 Grafik Tren Progres Longitudinal Pure SVG & Halaman EMR Dual-Klinik**
  - `LongitudinalProgressChart.tsx` (SVG murni tanpa library chart berat: VAS Pra vs Pasca + Tensi/GDS; SUDS Pra vs Pasca + % penurunan + Anchor).
  - Halaman `/admin/clinic/[domain]/patients/[id]` lengkap dengan Header Profil Master, Ringkasan Sesi Sebelumnya, Tab Kunjungan Aktif vs Riwayat Terkunci, dan kartu Penutupan Sesi (`DRAFT` → `SIGNED_LOCKED`).
  - Integrasi tautan dari `/admin`, `ClinicPatientDirectory`, dan `/admin/patients/[id]`.
- [x] **B.4 Gerbang Build-Test-Pass & Deploy Fase B**
  - Suite `scripts/test-clinic-stepper-emr.mjs` terdaftar di `npm run test:all`.
  - Verifikasi `npx tsc --noEmit`, `npm run test:all`, dan `npm run build` 100% PASS, lalu commit & push ke `origin main`.

---

## FASE C — EMR Klinik Hipnoterapi Klinis & Full CHt Script Engine (`hp_*`)

- [ ] **C.1 Halaman Rekam Medis Hipnoterapi (`/admin/clinic/hp/[id]`)**
  - Profil permanen `hp_patients` (VAKOG dominan, Safe Place, preferensi nilai, obat psikiatri) + timeline `hp_encounters` terisolasi penuh.
- [ ] **C.2 Form Kuesioner 4-Langkah Konseling CHt**
  - Keluhan Verbatim & SUDS Pra-Sesi + 4P → Profil Pikiran (VAKOG & Safe Place) → Skrining 3 Kontraindikasi CHt → Catatan Respons, SUDS Pasca-Sesi & Anchor Cue.
- [ ] **C.3 Staged AI Pipeline 2-Tahap Hipnoterapi**
  - Stage 1: Formulasi 4P & Audit Risiko CHt (`ai_formulation_json`).
  - Stage 2: Blueprint CHt + Skrip Penuh Siap Baca + Peta Harta Karun (`ai_script_protocol_json`).
- [ ] **C.4 Mode Baca Skrip Praktisi & Penguncian (`SIGNED_LOCKED`)**
  - Tampilan teleprompter/script-reader bebas distraksi saat sesi terapi berlangsung.

---

## FASE D — Analitik Longitudinal, Audit Isolasi & Integrasi Portal Pasien

- [ ] **D.1 Grafik Progres Longitudinal per Domain**
  - Tren penurunan VAS & stabilisasi Tensi/Gula Darah (`ts_encounters`), serta tren penurunan SUDS pra vs pasca sesi (`hp_encounters`).
- [ ] **D.2 Laporan Kinerja & Retensi Dual-Klinik**
  - Rasio repeat visit, omzet per klinik, dan ringkasan rujukan lintas klinik (`clinic_cross_referrals`).
- [ ] **D.3 Sinkronisasi Edukasi Aman ke Portal Pasien**
  - Menyajikan ringkasan latihan rumah / pengingat anchor yang telah dipublikasikan praktisi tanpa membuka catatan internal klinis.
