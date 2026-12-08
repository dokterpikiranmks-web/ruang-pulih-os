'use client';

import { TrendingDown, Activity, Brain, HeartPulse, Sparkles } from 'lucide-react';
import type { LongitudinalProgressSummary } from '@/lib/clinic/encounters';

interface LongitudinalProgressChartProps {
  summary: LongitudinalProgressSummary;
}

export default function LongitudinalProgressChart({
  summary,
}: LongitudinalProgressChartProps) {
  const isHipno = summary.domain === 'hipnoterapi';
  const pointsWithAnyScore = summary.points.filter(
    (p) => p.preScore !== null || p.postScore !== null
  );

  // SVG Coordinate System (pure SVG, responsive via viewBox)
  const width = 560;
  const height = 210;
  const padLeft = 38;
  const padRight = 24;
  const padTop = 22;
  const padBottom = 42;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const getX = (index: number, count: number) => {
    if (count <= 1) return padLeft + chartW / 2;
    return padLeft + (index / (count - 1)) * chartW;
  };

  const getY = (score: number) => {
    const clamped = Math.max(0, Math.min(10, score));
    return padTop + ((10 - clamped) / 10) * chartH;
  };

  const preCoords = pointsWithAnyScore
    .map((p, idx) =>
      p.preScore !== null
        ? { x: getX(idx, pointsWithAnyScore.length), y: getY(p.preScore), p }
        : null
    )
    .filter((v): v is NonNullable<typeof v> => v !== null);

  const postCoords = pointsWithAnyScore
    .map((p, idx) =>
      p.postScore !== null
        ? { x: getX(idx, pointsWithAnyScore.length), y: getY(p.postScore), p }
        : null
    )
    .filter((v): v is NonNullable<typeof v> => v !== null);

  const prePath = preCoords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x} ${c.y}`).join(' ');
  const postPath = postCoords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x} ${c.y}`).join(' ');

  const preColor = isHipno ? '#f43f5e' : '#f59e0b'; // Rose for SUDS Pre, Amber for VAS Pre
  const postColor = isHipno ? '#4f46e5' : '#059669'; // Indigo for SUDS Post, Emerald for VAS Post

  return (
    <div
      className={`rounded-2xl border bg-white p-5 shadow-xs space-y-4 ${
        isHipno ? 'border-indigo-200' : 'border-emerald-200'
      }`}
    >
      {/* Header & KPI Badges */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div
            className={`flex h-9 w-9 items-center justify-center rounded-xl text-white ${
              isHipno ? 'bg-indigo-700' : 'bg-emerald-700'
            }`}
          >
            {isHipno ? <Brain className="h-4 w-4" /> : <Activity className="h-4 w-4" />}
          </div>
          <div>
            <h3
              className={`text-sm font-extrabold ${
                isHipno ? 'text-indigo-950' : 'text-emerald-950'
              }`}
            >
              {isHipno
                ? 'Grafik Tren Beban Emosi (SUDS 0–10) Antar Kunjungan'
                : 'Grafik Tren Nyeri (VAS 0–10) Antar Kunjungan'}
            </h3>
            <p className="text-[11px] text-klinik-muted">
              Perbandingan skor Pra-Sesi vs Pasca-Sesi lintas {summary.totalVisits} kunjungan
            </p>
          </div>
        </div>

        {/* Summary Metric Pills */}
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          {summary.totalDropPoints !== null && (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-extrabold ${
                summary.totalDropPoints > 0
                  ? isHipno
                    ? 'bg-indigo-100 text-indigo-900'
                    : 'bg-emerald-100 text-emerald-900'
                  : 'bg-gray-100 text-gray-700'
              }`}
            >
              <TrendingDown className="h-3.5 w-3.5" />
              <span>
                {summary.totalDropPoints > 0
                  ? `Turun ${summary.totalDropPoints} poin${
                      summary.percentImprovement !== null ? ` (${summary.percentImprovement}%)` : ''
                    }`
                  : summary.totalDropPoints === 0
                  ? 'Stabil (0 perubahan)'
                  : `Naik ${Math.abs(summary.totalDropPoints)} poin`}
              </span>
            </span>
          )}

          {!isHipno && summary.latestBp && (
            <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 border border-teal-200 px-2.5 py-1 font-bold text-teal-900">
              <HeartPulse className="h-3.5 w-3.5 text-teal-700" />
              <span>TD Terakhir: {summary.latestBp}</span>
            </span>
          )}

          {!isHipno && summary.latestBloodSugar !== null && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-1 font-bold text-amber-900">
              <span>GDS: {summary.latestBloodSugar} mg/dL</span>
            </span>
          )}

          {isHipno && summary.latestAnchorCue && (
            <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 border border-violet-200 px-2.5 py-1 font-bold text-violet-900 max-w-[240px] truncate">
              <Sparkles className="h-3 w-3 text-violet-700 shrink-0" />
              <span className="truncate">Anchor: {summary.latestAnchorCue}</span>
            </span>
          )}
        </div>
      </div>

      {/* Pure SVG Chart */}
      {pointsWithAnyScore.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-200 py-8 text-center text-xs text-gray-400">
          Belum ada data skor {summary.metricName} yang tercatat. Isi asesmen & penutupan sesi untuk
          melihat grafik tren progres pasien.
        </div>
      ) : (
        <div className="space-y-2">
          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${width} ${height}`}
              className="w-full min-w-[320px] h-auto select-none"
              role="img"
              aria-label={`Grafik tren ${summary.metricName} antar kunjungan`}
            >
              {/* Horizontal Grid Lines (0, 2, 4, 6, 8, 10) */}
              {[0, 2, 4, 6, 8, 10].map((tick) => {
                const y = getY(tick);
                return (
                  <g key={tick}>
                    <line
                      x1={padLeft}
                      y1={y}
                      x2={width - padRight}
                      y2={y}
                      stroke={tick === 0 ? '#cbd5e1' : '#e2e8f0'}
                      strokeDasharray={tick === 0 ? undefined : '3 3'}
                      strokeWidth={1}
                    />
                    <text
                      x={padLeft - 8}
                      y={y + 3.5}
                      textAnchor="end"
                      fontSize="10"
                      fill="#64748b"
                      fontWeight="600"
                    >
                      {tick}
                    </text>
                  </g>
                );
              })}

              {/* Vertical drop connectors between Pre & Post on same visit */}
              {pointsWithAnyScore.map((p, idx) => {
                if (p.preScore === null || p.postScore === null) return null;
                const x = getX(idx, pointsWithAnyScore.length);
                return (
                  <line
                    key={`drop-${p.encounterId}`}
                    x1={x}
                    y1={getY(p.preScore)}
                    x2={x}
                    y2={getY(p.postScore)}
                    stroke={isHipno ? '#c7d2fe' : '#a7f3d0'}
                    strokeWidth={3}
                    strokeLinecap="round"
                  />
                );
              })}

              {/* Pre-session line */}
              {preCoords.length >= 2 && (
                <path
                  d={prePath}
                  fill="none"
                  stroke={preColor}
                  strokeWidth={2.5}
                  strokeDasharray="5 3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* Post-session line */}
              {postCoords.length >= 2 && (
                <path
                  d={postPath}
                  fill="none"
                  stroke={postColor}
                  strokeWidth={3}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* Pre-session dots & labels */}
              {preCoords.map((c) => (
                <g key={`pre-${c.p.encounterId}`}>
                  <circle
                    cx={c.x}
                    cy={c.y}
                    r={5}
                    fill="#ffffff"
                    stroke={preColor}
                    strokeWidth={2.5}
                  />
                  <text
                    x={c.x}
                    y={c.y - 9}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="800"
                    fill={preColor}
                  >
                    {c.p.preScore}
                  </text>
                </g>
              ))}

              {/* Post-session dots & labels */}
              {postCoords.map((c) => (
                <g key={`post-${c.p.encounterId}`}>
                  <circle
                    cx={c.x}
                    cy={c.y}
                    r={5.5}
                    fill={postColor}
                    stroke="#ffffff"
                    strokeWidth={2}
                  />
                  <text
                    x={c.x}
                    y={c.y + 15}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="800"
                    fill={postColor}
                  >
                    {c.p.postScore}
                  </text>
                </g>
              ))}

              {/* X-Axis Labels (Sesi ke-N + Date) */}
              {pointsWithAnyScore.map((p, idx) => {
                const x = getX(idx, pointsWithAnyScore.length);
                return (
                  <g key={`x-${p.encounterId}`}>
                    <text
                      x={x}
                      y={height - 20}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="800"
                      fill="#1e293b"
                    >
                      Sesi {p.visitNumber}
                    </text>
                    <text
                      x={x}
                      y={height - 8}
                      textAnchor="middle"
                      fontSize="9"
                      fill="#64748b"
                    >
                      {p.dateLabel}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Legend */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-gray-600 border-t border-gray-100">
            <div className="flex items-center gap-4">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full border-2 bg-white"
                  style={{ borderColor: preColor }}
                />
                <span>{summary.metricName} Pra-Sesi (Garis Putus)</span>
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: postColor }}
                />
                <span>{summary.metricName} Pasca-Sesi (Garis Solid)</span>
              </span>
            </div>
            {summary.firstBaselineScore !== null && summary.latestScore !== null && (
              <span className="font-mono text-[11px] font-bold text-gray-700">
                Baseline {summary.firstBaselineScore} → Terakhir {summary.latestScore}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
