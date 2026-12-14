'use client';

import { useMemo, useState } from 'react';
import { MapPin, AlertTriangle } from 'lucide-react';

export interface BodyPointDefinition {
  code: string;
  titleId: string;
  view: 'FRONT' | 'BACK';
  x: number; // percentage on SVG viewBox 0..160
  y: number; // percentage on SVG viewBox 0..320
  fingerLandmark: string;
  pregnancyRestricted?: boolean;
}

export const BODY_POINT_CATALOG: BodyPointDefinition[] = [
  // HEAD & NECK
  {
    code: 'YINTANG',
    titleId: 'Titik Tengah Alis (Yintang)',
    view: 'FRONT',
    x: 80,
    y: 26,
    fingerLandmark: 'Tepat di pertengahan kedua pangkal alis mata. Sentuh/usap super lembut memutar searah jarum jam.',
  },
  {
    code: 'TAIYANG',
    titleId: 'Pelipis (Taiyang)',
    view: 'FRONT',
    x: 66,
    y: 28,
    fingerLandmark: 'Cekungan lembut sekitar 1 jari di samping luar sudut mata/alis kanan & kiri. Usap pelan, jangan ditekan keras.',
  },
  {
    code: 'GB20',
    titleId: 'Cekungan Dasar Tengkorak (GB20)',
    view: 'BACK',
    x: 70,
    y: 38,
    fingerLandmark: 'Dua cekungan kiri & kanan tepat di bawah tulang tengkorak belakang (sejajar daun telinga bawah).',
  },
  {
    code: 'GB21',
    titleId: 'Puncak Bahu (GB21)',
    view: 'BACK',
    x: 54,
    y: 62,
    fingerLandmark: 'Titik tertinggi otot bahu antara pangkal leher dan ujung tulang bahu. Cubit lembut perlahan.',
    pregnancyRestricted: true,
  },
  // CHEST / STOMACH / UPPER BACK
  {
    code: 'CV12',
    titleId: 'Ulu Hati / Tengah Perut Atas (CV12)',
    view: 'FRONT',
    x: 80,
    y: 112,
    fingerLandmark: 'Pertengahan antara ujung tulang dada bawah dan pusar. Cukup tempel hangat atau tekan super lembut skala 2/10.',
  },
  {
    code: 'SI11',
    titleId: 'Tengah Belikat (SI11)',
    view: 'BACK',
    x: 56,
    y: 84,
    fingerLandmark: 'Cekungan di tengah-tengah tulang belikat kiri/kanan. Sering terasa pegal memantul saat otot punggung kaku.',
  },
  {
    code: 'BL13',
    titleId: 'Samping Tulang Punggung Atas (BL13–BL17)',
    view: 'BACK',
    x: 71,
    y: 84,
    fingerLandmark: '2 jari di samping kiri-kanan tulang belakang area belikat atas/tengah. Jangan tekan di atas tulang belakang.',
  },
  {
    code: 'BL21',
    titleId: 'Samping Punggung Tengah/Lambung (BL20–BL21)',
    view: 'BACK',
    x: 71,
    y: 108,
    fingerLandmark: '2 jari di samping kiri-kanan tulang punggung tepat sejajar area ulu hati/bawah tulang rusuk.',
  },
  // LOWER BACK & HIP
  {
    code: 'BL23',
    titleId: 'Otot Pinggang Atas (BL23)',
    view: 'BACK',
    x: 70,
    y: 126,
    fingerLandmark: '2 jari di samping kiri-kanan tulang belakang pinggang (sejajar pusar). Urut sejajar otot pinggang.',
  },
  {
    code: 'BL25',
    titleId: 'Otot Pinggang Bawah (BL25)',
    view: 'BACK',
    x: 70,
    y: 140,
    fingerLandmark: '2 jari di samping kiri-kanan tulang belakang pinggang bawah tepat di atas lengkung tulang pinggul.',
  },
  {
    code: 'GB30',
    titleId: 'Cekungan Samping Bokong (GB30)',
    view: 'BACK',
    x: 60,
    y: 158,
    fingerLandmark: 'Cekungan otot bokong samping (sepertiga luar garis antara puncak bokong dan tulang paha samping). Titik kunci keluhan menjalar.',
  },
  {
    code: 'BL36',
    titleId: 'Lipatan Bawah Bokong (BL36)',
    view: 'BACK',
    x: 67,
    y: 170,
    fingerLandmark: 'Tepat di tengah garis lipatan bawah bokong. Tekan perlahan sambil pasien bernapas dalam.',
  },
  // ARMS & HANDS
  {
    code: 'LI11',
    titleId: 'Ujung Luar Lipatan Siku (LI11)',
    view: 'FRONT',
    x: 34,
    y: 112,
    fingerLandmark: 'Tekuk siku 90°, cari titik tepat di ujung paling luar garis lipatan siku.',
  },
  {
    code: 'LI10',
    titleId: '2 Jari Bawah Lipat Siku (LI10)',
    view: 'FRONT',
    x: 31,
    y: 124,
    fingerLandmark: 'Dari ujung lipatan siku luar (LI11), geser 2 jari ke arah pergelangan tangan.',
  },
  {
    code: 'PC6',
    titleId: '3 Jari Atas Pergelangan Dalam (PC6)',
    view: 'FRONT',
    x: 24,
    y: 146,
    fingerLandmark: 'Letakkan 3 jari di atas garis lipatan pergelangan tangan sisi dalam, tepat di antara dua urat tengah.',
  },
  {
    code: 'LI4',
    titleId: 'Sela Jempol & Telunjuk (LI4)',
    view: 'FRONT',
    x: 20,
    y: 162,
    fingerLandmark: 'Puncak gundukan otot saat ibu jari & telunjuk dirapatkan.',
    pregnancyRestricted: true,
  },
  // LEGS & FEET
  {
    code: 'ST36',
    titleId: '4 Jari Bawah Lutut Luar (ST36)',
    view: 'FRONT',
    x: 62,
    y: 232,
    fingerLandmark: 'Tempelkan 4 jari di bawah cekungan samping luar tempurung lutut, berjarak 1 jari ke arah luar tulang kering.',
  },
  {
    code: 'GB34',
    titleId: 'Cekungan Samping Luar Lutut (GB34)',
    view: 'FRONT',
    x: 57,
    y: 222,
    fingerLandmark: 'Cekungan tepat di depan & bawah tonjolan kepala tulang betis samping luar lutut.',
  },
  {
    code: 'SP9',
    titleId: 'Bawah Lipatan Dalam Lutut (SP9)',
    view: 'FRONT',
    x: 71,
    y: 226,
    fingerLandmark: 'Cekungan di bawah tonjolan tulang sisi dalam tepat di bawah lutut.',
  },
  {
    code: 'BL40',
    titleId: 'Lipatan Belakang Lutut (BL40)',
    view: 'BACK',
    x: 67,
    y: 218,
    fingerLandmark: 'Tepat di tengah lipatan belakang lutut. Cukup tekan sangat lembut/usap pelan — hindari tekanan dalam.',
  },
  {
    code: 'BL57',
    titleId: 'Tengah Betis Belakang (BL57)',
    view: 'BACK',
    x: 67,
    y: 250,
    fingerLandmark: 'Cekungan huruf V tepat di perbatasan bawah gumpalan otot betis belakang saat berjinjit.',
  },
  {
    code: 'SP6',
    titleId: '4 Jari Atas Mata Kaki Dalam (SP6)',
    view: 'FRONT',
    x: 70,
    y: 278,
    fingerLandmark: '4 jari di atas puncak tonjolan mata kaki sisi dalam, tepat di tepi belakang tulang kering.',
    pregnancyRestricted: true,
  },
  {
    code: 'BL60',
    titleId: 'Cekungan Belakang Mata Kaki Luar (BL60)',
    view: 'BACK',
    x: 61,
    y: 288,
    fingerLandmark: 'Cekungan di antara mata kaki sisi luar dan urat belakang tumit.',
  },
  {
    code: 'LV3',
    titleId: 'Punggung Kaki Sela Jempol (LV3)',
    view: 'FRONT',
    x: 67,
    y: 300,
    fingerLandmark: 'Di punggung kaki, geser jari ke atas di antara tulang jari jempol dan jari kedua hingga cekungan bertemu.',
  },
  {
    code: 'KI1',
    titleId: 'Tengah Cekungan Telapak Kaki (KI1)',
    view: 'BACK',
    x: 65,
    y: 302,
    fingerLandmark: 'Sepertiga bagian depan cekungan tengah telapak kaki (muncul saat jari kaki ditekuk ke bawah).',
  },
];

interface BodyPointMapSvgProps {
  activePointStrings: string[];
  showCodes?: boolean;
}

function formatPointLabel(titleId: string, showCodes: boolean): string {
  if (showCodes) return titleId;
  return titleId.replace(/\s*\([^)]*\)\s*$/, '').trim() || titleId;
}

export default function BodyPointMapSvg({
  activePointStrings,
  showCodes = false,
}: BodyPointMapSvgProps) {
  const matchedPoints = useMemo(() => {
    const joined = activePointStrings.join(' | ').toUpperCase();
    return BODY_POINT_CATALOG.filter((pt) => {
      if (pt.code === 'BL13') {
        return joined.includes('BL13') || joined.includes('BL15') || joined.includes('BL17');
      }
      if (pt.code === 'BL21') {
        return joined.includes('BL20') || joined.includes('BL21');
      }
      return joined.includes(pt.code);
    });
  }, [activePointStrings]);

  const [selectedCode, setSelectedCode] = useState<string | null>(null);

  const displayPoints = matchedPoints.length > 0 ? matchedPoints : BODY_POINT_CATALOG.slice(0, 4);
  const activeDetail =
    displayPoints.find((p) => p.code === selectedCode) || displayPoints[0] || null;

  const frontPoints = displayPoints.filter((p) => p.view === 'FRONT');
  const backPoints = displayPoints.filter((p) => p.view === 'BACK');

  const renderSilhouette = (
    title: string,
    pts: BodyPointDefinition[],
    isBack: boolean
  ) => (
    <div className="rounded-xl border border-emerald-200 bg-white p-3 flex flex-col items-center">
      <div className="text-[11px] font-extrabold text-emerald-900 mb-1.5 uppercase tracking-wide">
        {title}
      </div>
      <svg viewBox="0 0 160 320" className="w-36 h-64 select-none">
        {/* Minimalist clean anatomical silhouette */}
        <g fill="#f1f5f9" stroke="#cbd5e1" strokeWidth="1.8" strokeLinejoin="round">
          {/* Head & Neck */}
          <circle cx="80" cy="28" r="16" />
          <rect x="74" y="43" width="12" height="12" rx="4" />
          {/* Torso */}
          <path d="M52,58 C52,55 108,55 108,58 L103,148 C103,155 98,162 80,162 C62,162 57,155 57,148 Z" />
          {/* Left Arm */}
          <path d="M52,58 L36,112 L22,162 C20,168 27,171 30,164 L44,116 L57,72 Z" />
          {/* Right Arm */}
          <path d="M108,58 L124,112 L138,162 C140,168 133,171 130,164 L116,116 L103,72 Z" />
          {/* Left Leg */}
          <path d="M58,158 L55,222 L59,288 L56,304 C56,309 70,309 72,304 L73,286 L74,224 L78,162 Z" />
          {/* Right Leg */}
          <path d="M102,158 L105,222 L101,288 L104,304 C104,309 90,309 88,304 L87,286 L86,224 L82,162 Z" />
          {/* Spine line on back view */}
          {isBack && (
            <line
              x1="80"
              y1="56"
              x2="80"
              y2="152"
              stroke="#94a3b8"
              strokeWidth="1.2"
              strokeDasharray="3 3"
            />
          )}
        </g>

        {/* Highlighted Therapeutic Points */}
        {pts.map((pt) => {
          const isSelected = activeDetail?.code === pt.code;
          const displayIdx = displayPoints.findIndex((dp) => dp.code === pt.code) + 1;
          return (
            <g
              key={pt.code}
              onClick={() => setSelectedCode(pt.code)}
              className="cursor-pointer"
            >
              <circle
                cx={pt.x}
                cy={pt.y}
                r={isSelected ? 11 : 8}
                fill={pt.pregnancyRestricted ? '#f59e0b' : '#059669'}
                fillOpacity={0.22}
              />
              <circle
                cx={pt.x}
                cy={pt.y}
                r={isSelected ? 6.5 : 5.5}
                fill={pt.pregnancyRestricted ? '#d97706' : '#059669'}
                stroke="#ffffff"
                strokeWidth="1.4"
              />
              {showCodes ? (
                <text
                  x={pt.x + 8}
                  y={pt.y + 3}
                  fontSize="8.5"
                  fontWeight="bold"
                  fill="#064e3b"
                >
                  {pt.code}
                </text>
              ) : (
                <text
                  x={pt.x}
                  y={pt.y + 2.8}
                  textAnchor="middle"
                  fontSize="7.2"
                  fontWeight="bold"
                  fill="#ffffff"
                >
                  {displayIdx}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );

  return (
    <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-extrabold text-emerald-950">
          <MapPin className="h-4 w-4 text-emerald-700" />
          <span>Peta Lokasi Titik Tubuh Sesi Ini (Klik Titik Untuk Panduan Jari)</span>
        </div>
        <span className="text-[10px] font-semibold text-emerald-800">
          {matchedPoints.length > 0
            ? `${matchedPoints.length} titik aktif disorot otomatis`
            : 'Panduan titik dasar'}
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-stretch">
        <div className="md:col-span-6 grid grid-cols-2 gap-2.5">
          {renderSilhouette('Tampak Depan', frontPoints, false)}
          {renderSilhouette('Tampak Belakang', backPoints, true)}
        </div>

        <div className="md:col-span-6 flex flex-col justify-between gap-2.5">
          {/* Point Chips Selector */}
          <div className="flex flex-wrap gap-1.5">
            {displayPoints.map((pt, idx) => {
              const isSelected = activeDetail?.code === pt.code;
              const label = formatPointLabel(pt.titleId, showCodes);
              return (
                <button
                  key={pt.code}
                  type="button"
                  onClick={() => setSelectedCode(pt.code)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition border ${
                    isSelected
                      ? 'border-emerald-700 bg-emerald-700 text-white shadow-2xs'
                      : 'border-emerald-200 bg-white text-emerald-950 hover:bg-emerald-50'
                  }`}
                >
                  {showCodes ? label : `${idx + 1}. ${label}`}
                </button>
              );
            })}
          </div>

          {/* Active Landmark Guide Card */}
          {activeDetail && (
            <div className="flex-1 rounded-xl border border-emerald-200 bg-white p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-extrabold text-emerald-950">
                  {formatPointLabel(activeDetail.titleId, showCodes)}
                </span>
                <span className="rounded-md bg-emerald-100 px-2 py-0.5 font-mono text-[10px] font-black text-emerald-900">
                  {activeDetail.view === 'FRONT' ? 'Sisi Depan' : 'Sisi Belakang'}
                </span>
              </div>
              <p className="text-gray-700 leading-relaxed">
                <strong>Cara Mencari di Badan Pasien:</strong> {activeDetail.fingerLandmark}
              </p>
              {activeDetail.pregnancyRestricted && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-bold text-amber-950 flex items-start gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-700 shrink-0 mt-0.5" />
                  <span>Peringatan: Dilarang ditekan bila pasien sedang hamil.</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
