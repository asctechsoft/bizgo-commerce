'use client';

import { useId, useState, type PointerEvent } from 'react';
import type { RevenueDay } from '@bizgo/contracts';
import { dm, dmy, money } from '@/lib/revenue';

export const C_REVENUE = '#2f6b46';
export const C_PROFIT = '#a7dc98';
export const DONUT_COLORS = ['#2f6b46', '#a7dc98', '#f2d68c', '#cdbdf0', '#d5dcd6'];

const axisNf = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
/** 25.000.000 -> "25tr", 1.250.000.000 -> "1,25 tỷ": short axis labels. */
export function compactVnd(v: number): string {
  if (v >= 1e9)
    return `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(v / 1e9)} tỷ`;
  if (v >= 1e6) return `${axisNf.format(v / 1e6)}tr`;
  if (v >= 1e3) return `${axisNf.format(v / 1e3)}k`;
  return String(v);
}

/** Smallest "nice" axis step (1/2/5 × 10^n) so that `max` fits in at most 4 steps. */
function niceStep(max: number): number {
  const raw = Math.max(max, 1) / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const base = raw / pow;
  return (base <= 1 ? 1 : base <= 2 ? 2 : base <= 5 ? 5 : 10) * pow;
}

// ───────────────────────────── Revenue / profit over time ─────────────────────────────

const W = 640;
const H = 250;
const PAD = { l: 52, r: 16, t: 14, b: 30 };

function smooth(pts: { x: number; y: number }[]): string {
  return pts.reduce((acc, p, i) => {
    if (i === 0) return `M${p.x},${p.y}`;
    const prev = pts[i - 1]!;
    const mid = (prev.x + p.x) / 2;
    return `${acc} C${mid},${prev.y} ${mid},${p.y} ${p.x},${p.y}`;
  }, '');
}

export function RevenueLineChart({
  series,
  showProfit,
  label,
  revenueLabel,
  profitLabel,
}: {
  series: RevenueDay[];
  /** false = nothing costed (or no permission): only the revenue line is drawn. */
  showProfit: boolean;
  label: string;
  revenueLabel: string;
  profitLabel: string;
}) {
  const gid = useId().replace(/:/g, '');
  const [hover, setHover] = useState<number | null>(null);
  const n = series.length;
  const profits = series.map((d) => d.profitVnd ?? 0);
  const max = Math.max(...series.map((d) => d.revenueVnd), ...(showProfit ? profits : [0]), 0);
  const step = niceStep(max);
  const top = step * 4;
  const iw = W - PAD.l - PAD.r;
  const ih = H - PAD.t - PAD.b;
  const x = (i: number) => PAD.l + (n === 1 ? iw / 2 : (i * iw) / (n - 1));
  const y = (v: number) => PAD.t + ih - (v / top) * ih;
  const rev = series.map((d, i) => ({ x: x(i), y: y(d.revenueVnd) }));
  // the profit line only connects days that have a known profit
  const prof = series.flatMap((d, i) =>
    d.profitVnd === null ? [] : [{ x: x(i), y: y(d.profitVnd) }],
  );
  const revLine = smooth(rev);
  const area = `${revLine} L${rev[n - 1]!.x},${PAD.t + ih} L${rev[0]!.x},${PAD.t + ih} Z`;
  const ticks = [0, 1, 2, 3, 4].map((k) => k * step);
  const every = n > 20 ? Math.ceil(n / 8) : n > 10 ? 2 : 1;

  function onMove(e: PointerEvent<SVGSVGElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const i = n === 1 ? 0 : Math.round(((px - PAD.l) / iw) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  }

  const h = hover === null ? null : series[hover]!;
  const tipW = 170;
  const tipX =
    hover === null ? 0 : Math.min(Math.max(x(hover) - tipW / 2, PAD.l), W - PAD.r - tipW);

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={label}
      className="block h-auto w-full touch-pan-y"
      onPointerMove={onMove}
      onPointerLeave={() => setHover(null)}
    >
      <defs>
        <linearGradient id={`rv${gid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={C_REVENUE} stopOpacity="0.22" />
          <stop offset="100%" stopColor={C_REVENUE} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      {ticks.map((v) => (
        <g key={v}>
          <line
            x1={PAD.l}
            x2={W - PAD.r}
            y1={y(v)}
            y2={y(v)}
            stroke="#e3ebe4"
            strokeDasharray="3 4"
          />
          <text x={PAD.l - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#5f6f66">
            {compactVnd(v)}
          </text>
        </g>
      ))}
      {series.map((d, i) =>
        i % every === 0 || i === n - 1 ? (
          <text key={d.date} x={x(i)} y={H - 8} textAnchor="middle" fontSize="11" fill="#5f6f66">
            {dm(d.date)}
          </text>
        ) : null,
      )}
      <path d={area} fill={`url(#rv${gid})`} />
      <path d={revLine} fill="none" stroke={C_REVENUE} strokeWidth="2.4" strokeLinecap="round" />
      {showProfit && prof.length > 1 ? (
        <path
          d={smooth(prof)}
          fill="none"
          stroke={C_PROFIT}
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      ) : null}
      {h && hover !== null ? (
        <g pointerEvents="none">
          <line
            x1={x(hover)}
            x2={x(hover)}
            y1={PAD.t}
            y2={PAD.t + ih}
            stroke="#9fb3a6"
            strokeDasharray="3 3"
          />
          <circle
            cx={x(hover)}
            cy={y(h.revenueVnd)}
            r="4.5"
            fill="rgb(var(--c-surface))"
            stroke={C_REVENUE}
            strokeWidth="2.2"
          />
          {showProfit && h.profitVnd !== null ? (
            <circle
              cx={x(hover)}
              cy={y(h.profitVnd)}
              r="4.5"
              fill="rgb(var(--c-surface))"
              stroke={C_PROFIT}
              strokeWidth="2.2"
            />
          ) : null}
          <g transform={`translate(${tipX},${PAD.t + 4})`}>
            <rect
              width={tipW}
              height={showProfit ? 62 : 46}
              rx="8"
              fill="rgb(var(--c-surface))"
              stroke="#e3ebe4"
            />
            <text x="10" y="17" fontSize="11" fontWeight="700" fill="#1c2c24">
              {dmy(h.date)}
            </text>
            <circle cx="14" cy="31" r="3.5" fill={C_REVENUE} />
            <text x="24" y="35" fontSize="11" fill="#1c2c24">
              {revenueLabel}: {money(h.revenueVnd)}
            </text>
            {showProfit ? (
              <>
                <circle cx="14" cy="49" r="3.5" fill={C_PROFIT} />
                <text x="24" y="53" fontSize="11" fill="#1c2c24">
                  {profitLabel}: {h.profitVnd === null ? '—' : money(h.profitVnd)}
                </text>
              </>
            ) : null}
          </g>
        </g>
      ) : null}
    </svg>
  );
}

// ───────────────────────────── Revenue structure (donut) ─────────────────────────────

export function RevenueDonut({
  items,
  total,
  centerLabel,
  label,
}: {
  items: { name: string; revenueVnd: number }[];
  total: number;
  centerLabel: string;
  label: string;
}) {
  const R = 62;
  const SW = 24;
  const C = 2 * Math.PI * R;
  let acc = 0;
  return (
    <svg
      viewBox="0 0 180 180"
      role="img"
      aria-label={label}
      className="block h-auto w-full max-w-[190px]"
    >
      <circle cx="90" cy="90" r={R} fill="none" stroke="#eef3ee" strokeWidth={SW} />
      {items.map((it, i) => {
        const frac = total > 0 ? it.revenueVnd / total : 0;
        const len = frac * C;
        const seg = (
          <circle
            key={it.name}
            cx="90"
            cy="90"
            r={R}
            fill="none"
            stroke={DONUT_COLORS[i % DONUT_COLORS.length]}
            strokeWidth={SW}
            strokeDasharray={`${Math.max(len - 1.5, 0)} ${C - Math.max(len - 1.5, 0)}`}
            strokeDashoffset={-acc}
            transform="rotate(-90 90 90)"
          />
        );
        acc += len;
        return seg;
      })}
      <text x="90" y="86" textAnchor="middle" fontSize="12" fontWeight="800" fill="#1c2c24">
        {money(total)}
      </text>
      <text x="90" y="103" textAnchor="middle" fontSize="10.5" fill="#5f6f66">
        {centerLabel}
      </text>
    </svg>
  );
}

// ───────────────────────────── Revenue vs cost (two bars) ─────────────────────────────

export function CostBars({
  bars,
  label,
}: {
  bars: { name: string; value: number; color: string }[];
  label: string;
}) {
  const BW = 300;
  const BH = 200;
  const p = { l: 52, r: 8, t: 26, b: 26 };
  const max = Math.max(...bars.map((b) => b.value), 0);
  const step = niceStep(max);
  const top = step * 4;
  const ih = BH - p.t - p.b;
  const y = (v: number) => p.t + ih - (v / top) * ih;
  const slot = (BW - p.l - p.r) / bars.length;
  return (
    <svg viewBox={`0 0 ${BW} ${BH}`} role="img" aria-label={label} className="block h-auto w-full">
      {[0, 1, 2, 3, 4].map((k) => (
        <g key={k}>
          <line
            x1={p.l}
            x2={BW - p.r}
            y1={y(k * step)}
            y2={y(k * step)}
            stroke="#e3ebe4"
            strokeDasharray="3 4"
          />
          <text x={p.l - 6} y={y(k * step) + 4} textAnchor="end" fontSize="10" fill="#5f6f66">
            {compactVnd(k * step)}
          </text>
        </g>
      ))}
      {bars.map((b, i) => {
        const bw = Math.min(70, slot * 0.6);
        const bx = p.l + slot * i + (slot - bw) / 2;
        return (
          <g key={b.name}>
            <rect
              x={bx}
              y={y(b.value)}
              width={bw}
              height={Math.max(p.t + ih - y(b.value), 0)}
              rx="4"
              fill={b.color}
            />
            <text
              x={bx + bw / 2}
              y={y(b.value) - 6}
              textAnchor="middle"
              fontSize="10.5"
              fontWeight="800"
              fill="#1c2c24"
            >
              {money(b.value)}
            </text>
            <text x={bx + bw / 2} y={BH - 8} textAnchor="middle" fontSize="10.5" fill="#5f6f66">
              {b.name}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
