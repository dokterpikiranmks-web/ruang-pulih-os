'use client';

import { useState, useEffect } from 'react';
import {
  X,
  Sparkles,
  Activity,
  HeartPulse,
  Brain,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  FileText,
} from 'lucide-react';

export interface ManualIntakeModalProps {
  isOpen: boolean;
  onClose: () => void;
  appointmentId: string;
  patientName?: string;
  initialIntake?: any;
  initialPackage?: string;
  onSuccess: (updatedData: {
    confidence_score: number;
    intake: any;
    package_type?: string;
  }) => void;
}

export default function ManualIntakeModal({
  isOpen,
  onClose,
  appointmentId,
  patientName,
  initialIntake,
  initialPackage,
  onSuccess,
}: ManualIntakeModalProps) {
  const [currentPackage, setCurrentPackage] = useState<'SINGLE_150K' | 'PACKAGE_3X_400K'>(
    initialPackage === 'PACKAGE_3X_400K' || initialPackage === 'PACKAGE_3_SESSIONS'
      ? 'PACKAGE_3X_400K'
      : 'SINGLE_150K'
  );

  // 6-Dimension States
  const [sifatRasaWaktu, setSifatRasaWaktu] = useState<string[]>([]);
  const [lamaKeluhan, setLamaKeluhan] = useState<string>('');
  const [pemicuKeluhan, setPemicuKeluhan] = useState<string[]>([]);
  const [tidurPencernaan, setTidurPencernaan] = useState<string[]>([]);
  const [kondisiPikiran, setKondisiPikiran] = useState<string[]>([]);
  const [kebiasaanHarian, setKebiasaanHarian] = useState<string[]>([]);
  const [obatRutin, setObatRutin] = useState<string[]>([]);
  const [tingkatGangguan, setTingkatGangguan] = useState<string>('');
  const [catatanTambahan, setCatatanTambahan] = useState<string>('');

  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Sync initial data when modal opens
  useEffect(() => {
    if (isOpen) {
      setErrorMsg(null);
      setCurrentPackage(
        initialPackage === 'PACKAGE_3X_400K' || initialPackage === 'PACKAGE_3_SESSIONS'
          ? 'PACKAGE_3X_400K'
          : 'SINGLE_150K'
      );

      const ci = initialIntake?.atm_timeline_json?.clinical_intake;
      if (ci) {
        setSifatRasaWaktu(Array.isArray(ci.sifat_rasa_waktu) ? ci.sifat_rasa_waktu : []);
        setLamaKeluhan(ci.lama_keluhan || '');
        setPemicuKeluhan(Array.isArray(ci.pemicu_keluhan) ? ci.pemicu_keluhan : []);
        setTidurPencernaan(Array.isArray(ci.tidur_pencernaan) ? ci.tidur_pencernaan : []);
        setKondisiPikiran(Array.isArray(ci.kondisi_pikiran) ? ci.kondisi_pikiran : []);
        setKebiasaanHarian(Array.isArray(ci.kebiasaan_harian) ? ci.kebiasaan_harian : []);
        setObatRutin(Array.isArray(ci.obat_rutin_kondisi_khusus) ? ci.obat_rutin_kondisi_khusus : []);
        setTingkatGangguan(ci.tingkat_gangguan || '');
        setCatatanTambahan(ci.catatan_tambahan || '');
      } else {
        // Fallback from raw intake fields if available
        setSifatRasaWaktu([]);
        setLamaKeluhan('');
        setPemicuKeluhan([]);
        setTidurPencernaan([]);
        setKondisiPikiran([]);
        setKebiasaanHarian([]);
        setObatRutin([]);
        setTingkatGangguan('');
        setCatatanTambahan('');
      }
    }
  }, [isOpen, initialIntake, initialPackage]);

  if (!isOpen) return null;

  const toggleMulti = (list: string[], item: string, setter: (val: string[]) => void) => {
    if (list.includes(item)) {
      setter(list.filter((x) => x !== item));
    } else {
      setter([...list, item]);
    }
  };

  const handleToggleObat = (item: string) => {
    if (item === 'Tidak ada / tidak minum obat rutin') {
      setObatRutin(['Tidak ada / tidak minum obat rutin']);
    } else {
      const filtered = obatRutin.filter((x) => x !== 'Tidak ada / tidak minum obat rutin');
      if (filtered.includes(item)) {
        setObatRutin(filtered.filter((x) => x !== item));
      } else {
        setObatRutin([...filtered, item]);
      }
    }
  };

  const handleSave = async () => {
    if (!appointmentId) {
      setErrorMsg('ID reservasi tidak valid.');
      return;
    }

    setIsSaving(true);
    setErrorMsg(null);

    try {
      const payload = {
        package_type: currentPackage,
        clinical_intake: {
          sifat_rasa_waktu: sifatRasaWaktu,
          lama_keluhan: lamaKeluhan,
          pemicu_keluhan: pemicuKeluhan,
          tidur_pencernaan: tidurPencernaan,
          kondisi_pikiran: kondisiPikiran,
          kebiasaan_harian: kebiasaanHarian,
          obat_rutin_kondisi_khusus: obatRutin,
          tingkat_gangguan: tingkatGangguan,
          catatan_tambahan: catatanTambahan.trim(),
        },
      };

      const res = await fetch(`/api/admin/appointments/${appointmentId}/intake`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal menyimpan data kuesioner praktisi.');
      }

      onSuccess({
        confidence_score: data.confidence_score || 85,
        intake: data.intake,
        package_type: currentPackage,
      });

      onClose();
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-4 backdrop-blur-xs">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-2xl border border-klinik-border bg-white shadow-2xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-klinik-primary">
                Input / Edit Kuesioner Pasien (Lapisan 2 — Manual Klinik)
              </h3>
              <p className="text-[11px] text-klinik-muted">
                {patientName ? `Pasien: ${patientName} • ` : ''}Tingkatkan akurasi diagnosa AI ke 78%–88%
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600 transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Modal Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5 text-xs">
          {/* Pilihan Paket Layanan */}
          <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-3.5 space-y-2">
            <label className="block text-xs font-bold text-klinik-primary uppercase tracking-wider">
              Pilihan Paket Layanan Pasien
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setCurrentPackage('SINGLE_150K')}
                className={`flex items-center justify-between rounded-xl border p-2.5 text-left transition ${
                  currentPackage === 'SINGLE_150K'
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-950 font-bold ring-1 ring-emerald-600 shadow-xs'
                    : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                }`}
              >
                <div>
                  <div className="text-xs">1 Sesi Evaluasi & Terapi</div>
                  <div className="text-[11px] text-gray-500 font-semibold">Rp 150.000 (60 mnt)</div>
                </div>
                {currentPackage === 'SINGLE_150K' && <CheckCircle2 className="h-4 w-4 text-emerald-600" />}
              </button>

              <button
                type="button"
                onClick={() => setCurrentPackage('PACKAGE_3X_400K')}
                className={`flex items-center justify-between rounded-xl border p-2.5 text-left transition ${
                  currentPackage === 'PACKAGE_3X_400K'
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-950 font-bold ring-1 ring-emerald-600 shadow-xs'
                    : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                }`}
              >
                <div>
                  <div className="text-xs">Paket Pemulihan 3 Sesi</div>
                  <div className="text-[11px] text-emerald-700 font-semibold">Rp 400.000 (Hemat Rp 50k)</div>
                </div>
                {currentPackage === 'PACKAGE_3X_400K' && <CheckCircle2 className="h-4 w-4 text-emerald-600" />}
              </button>
            </div>
          </div>

          {/* 1. Sifat Rasa & Waktu */}
          <div>
            <label className="flex items-center gap-1.5 font-bold text-klinik-primary">
              <Activity className="h-4 w-4 text-emerald-600" />
              <span>1. Sifat Rasa Keluhan & Waktu Paling Terasa (Multi-select)</span>
            </label>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {[
                'Kebas / Kesemutan',
                'Nyeri Menjalar',
                'Kaku / Keras',
                'Berdenyut / Pusing',
                'Lemas / Berat',
                'Bangun tidur',
                'Habis duduk/kerja',
                'Malam hari',
                'Terus-menerus',
              ].map((opt) => {
                const isSelected = sifatRasaWaktu.includes(opt);
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => toggleMulti(sifatRasaWaktu, opt, setSifatRasaWaktu)}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                      isSelected
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800 font-bold shadow-xs'
                        : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-white'
                    }`}
                  >
                    {isSelected ? '✓ ' : ''}{opt}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Lama Keluhan */}
          <div className="border-t border-gray-100 pt-3">
            <label className="block font-bold text-klinik-primary">
              2. Lama Keluhan Berlangsung
            </label>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {['< 1 bulan', '1–6 bulan', '6 bulan–2 tahun', '> 2 tahun (Menahun)'].map((opt) => {
                const isSelected = lamaKeluhan === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setLamaKeluhan(opt)}
                    className={`rounded-xl border p-2 text-center text-xs font-medium transition ${
                      isSelected
                        ? 'border-klinik-primary bg-emerald-50 font-bold text-klinik-primary ring-1 ring-klinik-primary'
                        : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-white'
                    }`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Pemicu Awal Keluhan */}
          <div className="border-t border-gray-100 pt-3">
            <label className="block font-bold text-klinik-primary">
              3. Awal Mula / Pemicu yang Dirasa (Multi-select)
            </label>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {[
                'Pernah jatuh / cedera',
                'Kerja duduk / angkat berat',
                'Beban pikiran berat',
                'Pasca sakit / operasi',
                'Muncul pelan tanpa sebab jelas',
              ].map((opt) => {
                const isSelected = pemicuKeluhan.includes(opt);
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => toggleMulti(pemicuKeluhan, opt, setPemicuKeluhan)}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                      isSelected
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800 font-bold shadow-xs'
                        : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-white'
                    }`}
                  >
                    {isSelected ? '✓ ' : ''}{opt}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. Pola Tidur & Metabolisme/Pencernaan */}
          <div className="border-t border-gray-100 pt-3">
            <label className="flex items-center gap-1.5 font-bold text-klinik-primary">
              <HeartPulse className="h-4 w-4 text-emerald-600" />
              <span>4. Pola Tidur & Sinyal Tubuh (Multi-select)</span>
            </label>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {[
                'Susah mulai tidur',
                'Sering terbangun dini hari',
                'Bangun tidur badan tetap lelah',
                'Tidur nyenyak',
                'Lambung / kembung / begah',
                'BAB tidak lancar',
                'Sering mengantuk habis makan',
                'Tangan/kaki dingin',
                'Riwayat tensi / gula / kolesterol / asam urat',
              ].map((opt) => {
                const isSelected = tidurPencernaan.includes(opt);
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => toggleMulti(tidurPencernaan, opt, setTidurPencernaan)}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                      isSelected
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800 font-bold shadow-xs'
                        : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-white'
                    }`}
                  >
                    {isSelected ? '✓ ' : ''}{opt}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 5. Kondisi Pikiran 3 Bulan Terakhir */}
          <div className="border-t border-gray-100 pt-3">
            <label className="flex items-center gap-1.5 font-bold text-klinik-primary">
              <Brain className="h-4 w-4 text-emerald-600" />
              <span>5. Kondisi Pikiran 3 Bulan Terakhir (Multi-select)</span>
            </label>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {[
                'Tenang / stabil',
                'Pikiran penuh / overthinking',
                'Cemas / dada berdebar',
                'Mudah lelah emosi',
              ].map((opt) => {
                const isSelected = kondisiPikiran.includes(opt);
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => toggleMulti(kondisiPikiran, opt, setKondisiPikiran)}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                      isSelected
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800 font-bold shadow-xs'
                        : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-white'
                    }`}
                  >
                    {isSelected ? '✓ ' : ''}{opt}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 6. Kebiasaan Harian */}
          <div className="border-t border-gray-100 pt-3">
            <label className="block font-bold text-klinik-primary">
              6. Kebiasaan Harian
            </label>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {[
                'Minum air < 6 gelas/hari',
                'Suka manis / gorengan / kopi kental',
                'Jam makan sering telat / malam',
                'Duduk > 6 jam / jarang gerak',
                'Merokok',
              ].map((opt) => {
                const isSelected = kebiasaanHarian.includes(opt);
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => toggleMulti(kebiasaanHarian, opt, setKebiasaanHarian)}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                      isSelected
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800 font-bold shadow-xs'
                        : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-white'
                    }`}
                  >
                    {isSelected ? '✓ ' : ''}{opt}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 7. Obat Rutin & Kondisi Khusus / Red Flags */}
          <div className="border-t border-gray-100 pt-3">
            <label className="flex items-center gap-1.5 font-bold text-klinik-primary">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              <span>7. Obat Rutin & Kondisi Khusus (Red Flags Keselamatan)</span>
            </label>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {[
                'Obat pengencer darah',
                'Obat darah tinggi',
                'Obat gula / insulin',
                'Obat lambung',
                'Obat pereda nyeri rutin',
                'Riwayat operasi tulang belakang / pasang pen',
                'Sedang hamil',
                'Tidak ada / tidak minum obat rutin',
              ].map((opt) => {
                const isSelected = obatRutin.includes(opt);
                const isRedFlag =
                  opt === 'Obat pengencer darah' ||
                  opt === 'Riwayat operasi tulang belakang / pasang pen' ||
                  opt === 'Sedang hamil';

                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => handleToggleObat(opt)}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                      isSelected
                        ? isRedFlag
                          ? 'border-amber-600 bg-amber-50 text-amber-900 font-bold ring-1 ring-amber-500'
                          : 'border-emerald-600 bg-emerald-50 text-emerald-800 font-bold shadow-xs'
                        : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-white'
                    }`}
                  >
                    {isSelected ? '✓ ' : ''}{opt}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 8. Tingkat Gangguan Aktivitas */}
          <div className="border-t border-gray-100 pt-3">
            <label className="block font-bold text-klinik-primary">
              8. Seberapa Mengganggu Aktivitas / Ibadah?
            </label>
            <div className="mt-2 grid grid-cols-1 sm:grid-cols-3 gap-2">
              {[
                { label: 'Ringan (1–3)', desc: 'Masih aktivitas normal' },
                { label: 'Sedang (4–6)', desc: 'Mulai terganggu sholat/kerja' },
                { label: 'Sangat Mengganggu (7–10)', desc: 'Sulit tidur & gerak terbatas' },
              ].map((item) => {
                const isSelected = tingkatGangguan === item.label;
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => setTingkatGangguan(item.label)}
                    className={`rounded-xl border p-2.5 text-left transition ${
                      isSelected
                        ? 'border-klinik-primary bg-emerald-50 text-klinik-primary font-bold ring-1 ring-klinik-primary'
                        : 'border-gray-200 bg-gray-50 hover:bg-white text-gray-700'
                    }`}
                  >
                    <div className="font-bold">{item.label}</div>
                    <div className="text-[10px] text-gray-500">{item.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 9. Catatan Tambahan Praktisi / Pasien */}
          <div className="border-t border-gray-100 pt-3">
            <label className="flex items-center gap-1.5 font-bold text-klinik-primary">
              <FileText className="h-4 w-4 text-klinik-gold" />
              <span>9. Catatan Tambahan Keluhan Pasien (Opsional)</span>
            </label>
            <textarea
              rows={2}
              value={catatanTambahan}
              onChange={(e) => setCatatanTambahan(e.target.value)}
              placeholder="Misal: Nyeri menjalar ke betis kiri saat ruku', leher kaku setelah lembur..."
              className="mt-1.5 w-full rounded-xl border border-gray-200 bg-white p-2.5 text-xs text-klinik-text placeholder-gray-400 focus:border-klinik-primary focus:outline-none focus:ring-1 focus:ring-klinik-primary"
            />
          </div>

          {/* Error Banner */}
          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Modal Footer Actions */}
        <div className="flex items-center justify-end gap-2.5 border-t border-gray-100 px-5 py-3.5 bg-gray-50/50">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-gray-200 px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 transition"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={handleSave}
            className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 transition disabled:opacity-60"
          >
            {isSaving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Menyimpan...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4" />
                <span>Simpan Kuesioner (Lapisan 2)</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
