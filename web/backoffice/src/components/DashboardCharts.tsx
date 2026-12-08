'use client';

import { useId } from 'react';
import { useTranslations } from 'next-intl';
import type { AdminCategory, DashboardSales, DashboardTopProduct } from '@bizgo/contracts';
import { Skeleton } from '@bizgo/ui-web';
import { ActionError } from './ActionError';
import { Select } from './Select';

const vnd = new Intl.NumberFormat('vi-VN', {
  style: 'currency',
  currency: 'VND',
  maximumFractionDigits: 0,
});
const pct = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

/** 24.560.000 → "24,6tr", 1.250.000.000 → "1,25 tỷ": short axis labels. */
const axis1 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
const axis2 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
function compactVnd(v: number): string {
  if (v >= 1e9) return `${axis2.format(v / 1e9)} tỷ`;
  if (v >= 1e6) return `${axis1.format(v / 1e6)}tr`;
  if (v >= 1e3) return `${axis1.format(v / 1e3)}k`;
  return String(v);
}

/** Smallest "nice" axis step (1/2/5 × 10^n) so that max fits in at most 4 steps. */
function niceStep(max: number): number {
  const raw = Math.max(max, 1) / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const base = raw / pow;
  return (base <= 1 ? 1 : base <= 2 ? 2 : base <= 5 ? 5 : 10) * pow;
}

export function Panel({
  id,
  title,
  icon,
  right,
  children,
  className = '',
}: {
  id: string;
  title: string;
  icon: string;
  right?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-labelledby={id}
      className={`min-w-0 rounded-card border border-line bg-surface p-4 ${className}`}
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id={id} className="m-0 flex items-center gap-2 text-base font-extrabold">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            width="20"
            height="20"
            fill="none"
            stroke="#176a3a"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d={icon} />
          </svg>
          {title}
        </h2>
        {right}
      </div>
      {children}
    </section>
  );
}

export function NoData({ title, hint }: { title: string; hint: string }) {
  return (
    <div
      role="status"
      className="grid min-h-[180px] place-items-center rounded-control border border-dashed border-line bg-green-soft px-4 py-8 text-center"
    >
      <div>
        <p className="m-0 text-[14px] font-bold text-ink">{title}</p>
        <p className="m-0 mt-1 text-[13px] text-muted">{hint}</p>
      </div>
    </div>
  );
}

// ───────────────────────────── Sales line/area chart ─────────────────────────────

const W = 560;
const H = 230;
const PAD = { l: 46, r: 16, t: 18, b: 30 };

export function SalesChart({ sales, label }: { sales: DashboardSales; label: string }) {
  const t = useTranslations('dashboard');
  const gid = useId().replace(/:/g, '');
  const n = sales.days.length;
  const max = Math.max(...sales.days.map((d) => d.totalVnd), 0);
  const step = niceStep(max);
  const top = Math.max(step * 4, step);
  const iw = W - PAD.l - PAD.r;
  const ih = H - PAD.t - PAD.b;
  const x = (i: number) => PAD.l + (n === 1 ? iw / 2 : (i * iw) / (n - 1));
  const y = (v: number) => PAD.t + ih - (v / top) * ih;
  const pts = sales.days.map((d, i) => ({ x: x(i), y: y(d.totalVnd), d }));
  const line = pts.reduce((acc, p, i) => {
    if (i === 0) return `M${p.x},${p.y}`;
    const prev = pts[i - 1]!;
    const mid = (prev.x + p.x) / 2;
    return `${acc} C${mid},${prev.y} ${mid},${p.y} ${p.x},${p.y}`;
  }, '');
  const area = `${line} L${pts[n - 1]!.x},${PAD.t + ih} L${pts[0]!.x},${PAD.t + ih} Z`;
  const ticks = [0, 1, 2, 3, 4].map((k) => k * (top / 4));
  const every = n > 14 ? 5 : n > 8 ? 2 : 1;
  const last = pts[n - 1]!;
  const showBubble = last.d.totalVnd > 0;
  const bubbleText = vnd.format(last.d.totalVnd);
  const bubbleW = bubbleText.length * 6.6 + 16;
  const bx = Math.min(Math.max(last.x - bubbleW / 2, PAD.l), W - PAD.r - bubbleW);

  return (
    <>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={label}
        className="block h-auto w-full"
        preserveAspectRatio="xMidYMid meet"
      >
        <defs>
          <linearGradient id={`g${gid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2fa24f" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#2fa24f" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke="#e6ece7" strokeWidth="1" />
            <text x={PAD.l - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#6b7a70">
              {compactVnd(v)}
            </text>
          </g>
        ))}
        <path d={area} fill={`url(#g${gid})`} />
        <path d={line} fill="none" stroke="#1b9a45" strokeWidth="2.5" strokeLinecap="round" />
        {pts.map((p) => (
          <circle
            key={p.d.date}
            cx={p.x}
            cy={p.y}
            r="3.5"
            fill="rgb(var(--c-surface))"
            stroke="#1b9a45"
            strokeWidth="2"
          >
            <title>{`${p.d.date}: ${vnd.format(p.d.totalVnd)} (${t('ordersCount', { n: p.d.orders })})`}</title>
          </circle>
        ))}
        {pts.map((p, i) =>
          i % every === 0 || i === n - 1 ? (
            <text key={p.d.date} x={p.x} y={H - 8} textAnchor="middle" fontSize="11" fill="#6b7a70">
              {`${p.d.date.slice(8, 10)}/${p.d.date.slice(5, 7)}`}
            </text>
          ) : null,
        )}
        {showBubble ? (
          <g>
            <rect
              x={bx}
              y={Math.max(last.y - 34, 2)}
              width={bubbleW}
              height="22"
              rx="6"
              fill="#176a3a"
            />
            <text
              x={bx + bubbleW / 2}
              y={Math.max(last.y - 34, 2) + 15}
              textAnchor="middle"
              fontSize="11.5"
              fontWeight="700"
              fill="rgb(var(--c-surface))"
            >
              {bubbleText}
            </text>
          </g>
        ) : null}
      </svg>
      <table className="sr-only">
        <caption>{label}</caption>
        <thead>
          <tr>
            <th scope="col">{t('colDay')}</th>
            <th scope="col">{t('colOrders')}</th>
            <th scope="col">{t('colRevenue')}</th>
          </tr>
        </thead>
        <tbody>
          {sales.days.map((d) => (
            <tr key={d.date}>
              <td>{d.date}</td>
              <td>{d.orders}</td>
              <td>{vnd.format(d.totalVnd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

export function SalesPanel({
  sales,
  error,
  days,
  onDays,
  onRetry,
}: {
  sales: DashboardSales | null;
  error: unknown;
  days: number;
  onDays: (d: number) => void;
  onRetry: () => void;
}) {
  const t = useTranslations('dashboard');
  const title = t('salesTitle', { days });
  const prev = sales?.previousTotalVnd ?? 0;
  const change = sales && prev > 0 ? ((sales.totalVnd - prev) / prev) * 100 : null;
  return (
    <Panel
      id="sales-title"
      title={title}
      icon="M3 20h18M6 16v-5M11 16V7M16 16v-8M21 16V4"
      className="md:col-span-2 min-[1280px]:col-span-1"
      right={
        <>
          <label htmlFor="sales-range" className="sr-only">
            {t('rangeLabel')}
          </label>
          <Select
            id="sales-range"
            value={days}
            onChange={(e) => onDays(Number(e.target.value))}
            className="min-h-[36px] rounded-full border border-line bg-surface px-3 text-[13px] font-semibold"
          >
            {[7, 14, 30].map((d) => (
              <option key={d} value={d}>
                {t('rangeOption', { days: d })}
              </option>
            ))}
          </Select>
        </>
      }
    >
      {error ? (
        <ActionError error={error} onRetry={onRetry} />
      ) : !sales ? (
        <Skeleton className="h-[260px]" />
      ) : sales.orderCount === 0 ? (
        <NoData title={t('salesEmpty', { days })} hint={t('salesEmptyHint')} />
      ) : (
        <>
          <p className="m-0 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <strong className="text-[28px] font-extrabold leading-none text-green">
              {vnd.format(sales.totalVnd)}
            </strong>
            <span className="text-[13px] text-muted">
              {change === null ? (
                <span>{t('noPrevious')}</span>
              ) : (
                <>
                  <b className={change >= 0 ? 'text-[#1c7a38]' : 'text-danger'}>
                    {change >= 0 ? '↑ +' : '↓ −'}
                    {pct.format(Math.abs(change))}%
                  </b>{' '}
                  {t('vsPrevious', { days })}
                </>
              )}
            </span>
          </p>
          <SalesChart sales={sales} label={title} />
        </>
      )}
      <p className="m-0 mt-2 text-xs text-muted">{t('salesNote')}</p>
    </Panel>
  );
}

// ───────────────────────────── Category mix donut ─────────────────────────────

const MIX_COLORS = ['#1b9a45', '#4f86f7', '#f6a12c', '#9b59d6'];
const OTHER_COLOR = '#c4ccc6';

export function MixPanel({ categories }: { categories: AdminCategory[] | null }) {
  const t = useTranslations('dashboard');
  const total = categories?.reduce((s, c) => s + c.productCount, 0) ?? 0;
  const sorted = [...(categories ?? [])]
    .filter((c) => c.productCount > 0)
    .sort((a, b) => b.productCount - a.productCount);
  const head = sorted.length > 5 ? sorted.slice(0, 4) : sorted.slice(0, 5);
  const restCount = sorted.slice(head.length).reduce((s, c) => s + c.productCount, 0);
  const slices = [
    ...head.map((c, i) => ({
      key: c.id,
      name: c.displayName,
      count: c.productCount,
      color: MIX_COLORS[i] ?? OTHER_COLOR,
    })),
    ...(restCount > 0
      ? [{ key: 'other', name: t('mixOther'), count: restCount, color: OTHER_COLOR }]
      : []),
  ];
  const R = 44;
  const C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <Panel
      id="mix-title"
      title={t('mixTitle')}
      icon="M12 3a9 9 0 1 0 9 9h-9V3ZM15 3.5A9 9 0 0 1 20.5 9H15V3.5Z"
    >
      {!categories ? (
        <Skeleton className="h-[200px]" />
      ) : total === 0 ? (
        <NoData title={t('mixEmpty')} hint={t('mixEmptyHint')} />
      ) : (
        <div className="grid items-center gap-x-5 gap-y-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,170px),1fr))]">
          <svg
            viewBox="0 0 120 120"
            role="img"
            aria-label={t('mixTitle')}
            className="h-[150px] w-[150px] justify-self-center"
          >
            <g transform="rotate(-90 60 60)">
              <circle cx="60" cy="60" r={R} fill="none" stroke="#eef3ef" strokeWidth="16" />
              {slices.map((s) => {
                const len = (s.count / total) * C;
                const el = (
                  <circle
                    key={s.key}
                    cx="60"
                    cy="60"
                    r={R}
                    fill="none"
                    stroke={s.color}
                    strokeWidth="16"
                    strokeDasharray={`${len} ${C - len}`}
                    strokeDashoffset={-offset}
                  >
                    <title>{`${s.name}: ${s.count}`}</title>
                  </circle>
                );
                offset += len;
                return el;
              })}
            </g>
            <text x="60" y="58" textAnchor="middle" fontSize="22" fontWeight="800" fill="#16221a">
              {total}
            </text>
            <text x="60" y="73" textAnchor="middle" fontSize="9.5" fill="#6b7a70">
              {t('mixCenter')}
            </text>
          </svg>
          <ul className="m-0 grid min-w-0 grid-cols-1 list-none gap-2.5 p-0 text-[13px]">
            {slices.map((s) => (
              <li key={s.key} className="flex min-w-0 items-start gap-2">
                <span
                  aria-hidden="true"
                  className="mt-[3px] h-3 w-3 shrink-0 rounded-[3px]"
                  style={{ background: s.color }}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold" title={s.name}>
                    {s.name}
                  </span>
                  <span className="block text-xs text-muted">
                    {t('mixCount', { n: s.count, pct: Math.round((s.count / total) * 100) })}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}

// ───────────────────────────── Best sellers ─────────────────────────────

const RANK_BG = ['#f6a12c', '#f8c58c', '#f6a12c'];

export function TopProductsPanel({
  items,
  error,
  days,
  onRetry,
}: {
  items: DashboardTopProduct[] | null;
  error: unknown;
  days: number;
  onRetry: () => void;
}) {
  const t = useTranslations('dashboard');
  return (
    <Panel
      id="top-title"
      title={t('topTitle')}
      icon="M12 3c1 3-2 4-2 7a3 3 0 0 0 6 0c0-1-.5-2-1-3 3 1 5 4 5 8a8 8 0 0 1-16 0c0-5 4-7 8-12Z"
      right={<span className="text-xs text-muted">{t('topRange', { days })}</span>}
    >
      {error ? (
        <ActionError error={error} onRetry={onRetry} />
      ) : !items ? (
        <Skeleton className="h-[200px]" />
      ) : items.length === 0 ? (
        <NoData title={t('topEmpty', { days })} hint={t('topEmptyHint')} />
      ) : (
        <ol className="m-0 grid min-w-0 grid-cols-1 list-none gap-1 p-0">
          {items.map((p, i) => (
            <li
              key={p.productId}
              className="flex items-center gap-3 border-t border-line py-2.5 first:border-t-0"
            >
              <span
                aria-hidden="true"
                className="grid h-7 w-7 shrink-0 place-items-center rounded-[8px] text-[13px] font-extrabold text-white"
                style={{ background: RANK_BG[i] ?? '#f8c58c' }}
              >
                {i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-bold" title={p.name}>
                  {p.name}
                </span>
                <span className="block text-xs text-muted">
                  {t('topSold', { qty: p.quantity })}
                </span>
              </span>
              <span className="shrink-0 text-[14px] font-extrabold text-green">
                {vnd.format(p.revenueVnd)}
              </span>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}
