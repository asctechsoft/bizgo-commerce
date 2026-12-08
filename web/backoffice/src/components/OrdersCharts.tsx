'use client';

import { useTranslations } from 'next-intl';
import type { AdminOrderTab, AdminOrdersSummary, DashboardSales } from '@bizgo/contracts';
import { Skeleton } from '@bizgo/ui-web';
import { ActionError } from '@/components/ActionError';
import { NoData, Panel, SalesChart } from '@/components/DashboardCharts';
import { TAB_COLOR } from '@/components/OrderBits';

const vnd = new Intl.NumberFormat('vi-VN', {
  style: 'currency',
  currency: 'VND',
  maximumFractionDigits: 0,
});
const pct1 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

/** Revenue of the last N days (same rules as the overview: no test/draft/cancelled/failed/returned orders). */
export function OrdersRevenuePanel({
  sales,
  error,
  days,
  onRetry,
}: {
  sales: DashboardSales | null;
  error: unknown;
  days: number;
  onRetry: () => void;
}) {
  const t = useTranslations('orders');
  const td = useTranslations('dashboard');
  const title = t('revTitle');
  const prev = sales?.previousTotalVnd ?? 0;
  const change = sales && prev > 0 ? ((sales.totalVnd - prev) / prev) * 100 : null;
  return (
    <Panel
      id="orev-title"
      title={title}
      icon="M3 20h18M6 16v-5M11 16V7M16 16v-8M21 16V4"
      className="min-[1200px]:col-span-1"
    >
      {error ? (
        <ActionError error={error} onRetry={onRetry} />
      ) : !sales ? (
        <Skeleton className="h-[260px]" />
      ) : sales.orderCount === 0 ? (
        <NoData title={t('revEmpty', { days })} hint={t('revEmptyHint')} />
      ) : (
        <>
          <p className="m-0 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <strong className="break-words text-[30px] font-extrabold leading-none text-green max-sm:text-[24px]">
              {vnd.format(sales.totalVnd)}
            </strong>
            <span className="text-[13px] text-muted">
              {change === null ? (
                td('noPrevious')
              ) : (
                <>
                  <b className={change >= 0 ? 'text-[#1c7a38]' : 'text-danger'}>
                    {change >= 0 ? '↑ +' : '↓ −'}
                    {pct1.format(Math.abs(change))}%
                  </b>{' '}
                  {td('vsPrevious', { days })}
                </>
              )}
            </span>
          </p>
          <SalesChart sales={sales} label={title} />
        </>
      )}
      <p className="m-0 mt-2 text-xs text-muted">{td('salesNote')}</p>
    </Panel>
  );
}

const SLICE_ORDER: AdminOrderTab[] = [
  'delivered',
  'processing',
  'shipping',
  'pending',
  'cancelled',
  'other',
];

/** Share of orders per stage. Empty state until the first order exists. */
export function OrdersRatioPanel({ summary }: { summary: AdminOrdersSummary | null }) {
  const t = useTranslations('orders');
  const total = summary?.all ?? 0;
  const slices = SLICE_ORDER.map((k) => ({ key: k, count: summary?.[k] ?? 0 })).filter(
    (s) => s.count > 0,
  );
  const R = 44;
  const C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <Panel
      id="orat-title"
      title={t('ratioTitle')}
      icon="M12 3a9 9 0 1 0 9 9h-9V3ZM15 3.5A9 9 0 0 1 20.5 9H15V3.5Z"
      className="flex flex-col"
    >
      {!summary ? (
        <Skeleton className="h-[200px]" />
      ) : total === 0 ? (
        <NoData title={t('ratioEmpty')} hint={t('ratioEmptyHint')} />
      ) : (
        <div className="my-auto grid items-center gap-x-5 gap-y-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,170px),1fr))]">
          <svg
            viewBox="0 0 120 120"
            role="img"
            aria-label={t('ratioTitle')}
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
                    stroke={TAB_COLOR[s.key]}
                    strokeWidth="16"
                    strokeDasharray={`${len} ${C - len}`}
                    strokeDashoffset={-offset}
                  >
                    <title>{`${t(`tab_${s.key}`)}: ${s.count}`}</title>
                  </circle>
                );
                offset += len;
                return el;
              })}
            </g>
            <text x="60" y="58" textAnchor="middle" fontSize="20" fontWeight="800" fill="#16221a">
              {new Intl.NumberFormat('vi-VN').format(total)}
            </text>
            <text x="60" y="73" textAnchor="middle" fontSize="9.5" fill="#6b7a70">
              {t('ratioUnit')}
            </text>
          </svg>
          <ul className="m-0 grid min-w-0 grid-cols-1 list-none gap-2.5 p-0 text-[13px]">
            {slices.map((s) => (
              <li key={s.key} className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden="true"
                  className="h-3 w-3 shrink-0 rounded-full"
                  style={{ background: TAB_COLOR[s.key] }}
                />
                <span className="min-w-0 flex-1 truncate font-semibold" title={t(`tab_${s.key}`)}>
                  {t(`tab_${s.key}`)}
                </span>
                <span className="shrink-0 tabular-nums text-muted">
                  {pct1.format((s.count / total) * 100)}%
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}
