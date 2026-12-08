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

## FASE C — Staged AI Pipeline 2-Tahap, Otak CHt Skrip Penuh, Anti-Cliché Critic & Peta 21 Hari

- [x] **C.1 Knowledge Graph Klinis & Quality Critic (`src/lib/ai/v3/`)**
  - `totok-knowledge.ts` (peta biomekanika & titik WHO/Travell-Simons, matriks obat aktif + herbal Nusantara eksak, pola makan realistis Makassar).
  - `hypno-knowledge.ts` (formulasi 4P, pemetaan somatik-emosi, pustaka VAKOG, adaptasi `ISLAMI_DOA` vs `NETRAL_UNIVERSAL`, struktur 6-segmen skrip CHt).
  - `quality-critic.ts` (sanitizer 0 kata terlarang/klaim absolut/URL WA + deteksi klise generik + Personalization Anchor Score 0–100).
  - `staged-engine.ts` (hard budget 36.000 ms, dynamic Gemini model discovery, Hard Safety Brake `RUJUK_MEDIS` & `KONTRAINDIKASI_RUJUK`, serta Grounded Local Fallback).
- [x] **C.2 Dua Endpoint Staged AI Vercel-Safe (`ai-stage1` & `ai-stage2`)**
  - `POST /api/admin/clinic/encounters/[encounterId]/ai-stage1` (`runtime = 'nodejs'`, `maxDuration = 60`, proteksi `SIGNED_LOCKED`).
  - `POST /api/admin/clinic/encounters/[encounterId]/ai-stage2` (`runtime = 'nodejs'`, `maxDuration = 60`, wajib Stage 1, menjalankan `quality-critic.ts`).
- [x] **C.3 UI Kokpit Praktisi, Mode Baca Skrip CHt & Peta Harta Karun 21 Hari**
  - `TotokProtocolViewer.tsx` (progres 2-tahap real-time, Kokpit Praktisi menit 0–60 + tes menit-55, Peta 21 Hari, Ringkasan WA bebas URL).
  - `HypnoProtocolViewer.tsx` (Formulasi 4P, Mode Baca Skrip Penuh 6-segmen dengan sorotan `[jeda]` + toggle `A+`, Peta 21 Hari + Protokol 90 Detik, Ringkasan WA bebas URL).
  - Integrasi berantai `Simpan & Lanjut ke Analisa/Blueprint AI` pada `/admin/clinic/[domain]/patients/[id]` tanpa `window.alert`.
- [x] **C.4 Gerbang Build-Test-Pass & Deploy Fase C**
  - Suite `scripts/test-v3-ai-pipeline.mjs` terdaftar di `npm run test:all`.
  - Verifikasi `npx tsc --noEmit`, `npm run test:all`, dan `npm run build` 100% PASS, lalu commit & push ke `origin main`.

---

## FASE D (FINAL) — Dokumen PDF A4 "Peta Harta Karun" & Sinkronisasi Booking Publik Dual-Klinik

- [x] **D.1 Halaman Cetak PDF A4 "Peta Harta Karun" (`print/page.tsx`) & Isolasi Privasi**
  - Route `/admin/clinic/[domain]/patients/[id]/print?encounterId=...&mode=patient|practitioner_script` menggunakan HTML + CSS `@page { size: A4; margin: 14mm; }` tanpa library PDF berat.
  - Mode Pasien Totok Saraf (Emerald + Warm Ivory) & Hipnoterapi (Deep Indigo + Warm Gold) 100% terisolasi dari catatan/formulasi internal praktisi.
  - Mode Internal Praktisi CHt berlabel `DOKUMEN INTERNAL PRAKTISI — JANGAN DIBERIKAN KE PASIEN` lengkap dengan Formulasi 4P & 6 segmen skrip penuh `12pt` spasi `1.65`.
  - Tombol cetak terpasang jelas & terpisah di `TotokProtocolViewer.tsx` dan `HypnoProtocolViewer.tsx`.
- [x] **D.2 Sinkronisasi Booking Publik, Parameter URL Iklan, Tiket WA & Modal `/admin`**
  - Dukungan parameter URL `/?layanan=hipnoterapi` dan `/?layanan=totok` pada halaman utama agar iklan Hipnoterapi langsung menyorot paket & slot Hipnoterapi.
  - Tiket WA dual-domain memuat estimasi durasi (`60`/`90`/`120` menit), tarif akurat, alamat `Jl. Batua Raya 10B No. 9, Makassar`, 0 kata terlarang, 0 `/intake/`, 0 PIN, dan 0 `https://` pada jalur Fonnte Free.
  - Prop `activeWorkspace` diteruskan ke `ManualBookingModal`, `QuickFollowUpBookingModal`, dan `/api/admin/patients/search?domain=...`.
- [x] **D.3 Gerbang Build-Test-Pass Final V3 & Deploy**
  - Suite penutup `scripts/test-v3-phase-d.mjs` terdaftar di `npm run test:all` (12 suite 100% PASS).
  - Verifikasi `npx tsc --noEmit`, `npm run test:all`, dan `npm run build` 100% PASS, lalu commit & push ke `origin main`.
