'use client';

import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { RevenueChannel, RevenueReport } from '@bizgo/contracts';
import { Button, EmptyState, Field, Skeleton } from '@bizgo/ui-web';
import { ActionError } from '@/components/ActionError';
import { AdminShell } from '@/components/AdminShell';
import { AuthGate, useBackoffice } from '@/components/AuthGate';
import {
  bucketSeries,
  currentPeriod,
  isFuture,
  queryRange,
  sectionsToCsv,
  shiftPeriod,
  type Period,
  type PeriodKind,
} from '@/lib/report-period';
import { deltaPct, dmy, money } from '@/lib/revenue';
import { Select } from '@/components/Select';

const KINDS: PeriodKind[] = ['month', 'quarter', 'year'];
const pct = new Intl.NumberFormat('vi-VN', { signDisplay: 'exceptZero', maximumFractionDigits: 1 });
const nf = new Intl.NumberFormat('vi-VN');

export default function ReportsPage() {
  return (
    <AuthGate realm="ADMIN">
      <Reports />
    </AuthGate>
  );
}

function Reports() {
  const t = useTranslations('reports');
  const { api } = useBackoffice();
  const [period, setPeriod] = useState<Period>(() => currentPeriod('month'));
  const [channel, setChannel] = useState<'' | RevenueChannel>('');
  const [data, setData] = useState<RevenueReport | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [n, setN] = useState(0);

  const range = useMemo(() => queryRange(period), [period]);

  useEffect(() => {
    let alive = true;
    setData(null);
    setError(null);
    api.admin.revenue
      .report({ from: range.from, to: range.to, ...(channel ? { channel } : {}) })
      .then(
        (r) => alive && setData(r),
        (e) => alive && setError(e),
      );
    return () => {
      alive = false;
    };
  }, [api, range, channel, n]);

  const label =
    period.kind === 'month'
      ? t('labelMonth', { m: period.index, y: period.year })
      : period.kind === 'quarter'
        ? t('labelQuarter', { q: period.index, y: period.year })
        : t('labelYear', { y: period.year });
  const rows = useMemo(
    () => (data ? bucketSeries(data.series, period.kind) : []),
    [data, period.kind],
  );
  const rowLabel = (key: string) =>
    period.kind === 'month'
      ? dmy(key)
      : t('labelMonth', { m: Number(key.slice(5)), y: key.slice(0, 4) });
  const canNext = !isFuture(shiftPeriod(period, 1));

  function exportCsv() {
    if (!data) return;
    const profit = data.profitVisible;
    const head = [
      t('colPeriod'),
      t('colOrders'),
      t('colRevenue'),
      ...(profit ? [t('colCost'), t('colProfit')] : []),
    ];
    const sections = [
      [
        [t('csvTitle'), label],
        [t('csvRange'), `${data.from} → ${data.to}`],
        [t('csvChannel'), channel ? t(`channel_${channel}`) : t('channel_all')],
        [t('csvNote')],
      ],
      [
        head,
        ...rows.map((r) => [
          r.key,
          r.orders,
          r.revenueVnd,
          ...(profit ? [r.costVnd, r.profitVnd] : []),
        ]),
        [
          t('total'),
          data.current.orders,
          data.current.revenueVnd,
          ...(profit ? [data.deductions.costOfGoodsVnd, data.current.grossProfitVnd] : []),
        ],
      ],
      [[t('byCategory'), t('colRevenue')], ...data.byCategory.map((c) => [c.name, c.revenueVnd])],
      [
        [t('topProducts'), t('colRevenue'), ...(profit ? [t('colProfit')] : [])],
        ...data.topProducts.map((p) => [p.name, p.revenueVnd, ...(profit ? [p.profitVnd] : [])]),
      ],
    ];
    const blob = new Blob([sectionsToCsv(sections)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `bao-cao-ban-hang_${period.kind}_${data.from}_${data.to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const cur = data?.current;
  const delta = data && cur ? deltaPct(cur.revenueVnd, data.previous.revenueVnd) : null;
  const th = 'px-4 py-3 font-semibold';

  return (
    <AdminShell>
      <div className="admin-head flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="m-0 text-2xl font-extrabold">{t('title')}</h1>
          <p className="m-0 mt-1 text-[13px] text-muted">{t('subtitle')}</p>
        </div>
        <Button
          variant="secondary"
          disabled={!data || data.current.orders === 0}
          onClick={exportCsv}
        >
          {t('export')}
        </Button>
      </div>

      <p
        role="note"
        className="m-0 mt-4 rounded-control border border-[#f6dcc3] bg-[#fff1e6] px-3 py-2 text-[12px] text-orange-deep"
      >
        {t('notTax')}
      </p>

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div
          role="group"
          aria-label={t('kindAria')}
          className="flex gap-1 rounded-control bg-green-soft p-1"
        >
          {KINDS.map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={period.kind === k}
              onClick={() => setPeriod(currentPeriod(k))}
              className={`min-h-[36px] rounded-[8px] px-4 text-[13px] font-bold ${period.kind === k ? 'bg-surface text-green shadow-card' : 'text-muted hover:text-ink'}`}
            >
              {t(`kind_${k}`)}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label={t('prev')}
            onClick={() => setPeriod(shiftPeriod(period, -1))}
            className="grid h-10 w-10 place-items-center rounded-control border border-line bg-surface hover:bg-green-soft"
          >
            ‹
          </button>
          <p
            className="m-0 min-w-[130px] text-center text-[15px] font-extrabold"
            aria-live="polite"
          >
            {label}
          </p>
          <button
            type="button"
            aria-label={t('next')}
            disabled={!canNext}
            onClick={() => setPeriod(shiftPeriod(period, 1))}
            className="grid h-10 w-10 place-items-center rounded-control border border-line bg-surface hover:bg-green-soft disabled:opacity-40"
          >
            ›
          </button>
        </div>
        <div className="w-[190px]">
          <Field id="rp-channel" label={t('channel')}>
            {(a) => (
              <Select
                {...a}
                value={channel}
                onChange={(e) => setChannel(e.target.value as '' | RevenueChannel)}
              >
                <option value="">{t('channel_all')}</option>
                <option value="RETAIL">{t('channel_RETAIL')}</option>
                <option value="WHOLESALE">{t('channel_WHOLESALE')}</option>
              </Select>
            )}
          </Field>
        </div>
      </div>

      {error ? (
        <div className="mt-4">
          <ActionError error={error} onRetry={() => setN((x) => x + 1)} />
        </div>
      ) : !data ? (
        <Skeleton className="mt-4 h-64" />
      ) : data.current.orders === 0 ? (
        <div className="mt-4">
          <EmptyState title={t('empty')} />
        </div>
      ) : (
        <>
          <ul className="m-0 mt-4 grid list-none grid-cols-2 gap-3 p-0 min-[1100px]:grid-cols-4">
            <li className="rounded-card border border-line bg-surface p-4">
              <p className="m-0 text-[13px] text-muted">{t('kpiRevenue')}</p>
              <p className="m-0 mt-1 text-xl font-extrabold">{money(data.current.revenueVnd)}</p>
              <p className="m-0 mt-0.5 text-[12px] text-muted">
                {delta === null ? t('noPrevious') : t('vsPrevious', { p: pct.format(delta) })}
              </p>
            </li>
            <li className="rounded-card border border-line bg-surface p-4">
              <p className="m-0 text-[13px] text-muted">{t('kpiOrders')}</p>
              <p className="m-0 mt-1 text-xl font-extrabold">{nf.format(data.current.orders)}</p>
            </li>
            <li className="rounded-card border border-line bg-surface p-4">
              <p className="m-0 text-[13px] text-muted">{t('kpiAvg')}</p>
              <p className="m-0 mt-1 text-xl font-extrabold">{money(data.current.avgOrderVnd)}</p>
            </li>
            <li className="rounded-card border border-line bg-surface p-4">
              <p className="m-0 text-[13px] text-muted">
                {data.profitVisible ? t('kpiProfit') : t('kpiReturns')}
              </p>
              <p className="m-0 mt-1 text-xl font-extrabold">
                {data.profitVisible
                  ? data.current.grossProfitVnd === null
                    ? '—'
                    : money(data.current.grossProfitVnd)
                  : money(data.deductions.returnsVnd)}
              </p>
              {data.profitVisible && data.current.grossProfitVnd === null ? (
                <p className="m-0 mt-0.5 text-[12px] text-muted">{t('noCost')}</p>
              ) : null}
            </li>
          </ul>

          <section className="mt-4" aria-labelledby="rp-by">
            <h2 id="rp-by" className="m-0 mb-2 text-base font-extrabold">
              {period.kind === 'month' ? t('byDay') : t('byMonth')}
            </h2>
            <div className="max-h-[420px] overflow-auto rounded-card border border-line bg-surface">
              <table className="w-full min-w-[520px] border-collapse text-left text-[13px]">
                <caption className="sr-only">{t('byMonth')}</caption>
                <thead className="sticky top-0 bg-green-soft text-muted">
                  <tr>
                    <th scope="col" className={th}>
                      {t('colPeriod')}
                    </th>
                    <th scope="col" className={`${th} text-right`}>
                      {t('colOrders')}
                    </th>
                    <th scope="col" className={`${th} text-right`}>
                      {t('colRevenue')}
                    </th>
                    {data.profitVisible ? (
                      <>
                        <th scope="col" className={`${th} text-right`}>
                          {t('colCost')}
                        </th>
                        <th scope="col" className={`${th} text-right`}>
                          {t('colProfit')}
                        </th>
                      </>
                    ) : null}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.key} className="border-t border-line">
                      <td className="px-4 py-2.5">{rowLabel(r.key)}</td>
                      <td className="px-4 py-2.5 text-right">{nf.format(r.orders)}</td>
                      <td className="px-4 py-2.5 text-right font-semibold">
                        {money(r.revenueVnd)}
                      </td>
                      {data.profitVisible ? (
                        <>
                          <td className="px-4 py-2.5 text-right">
                            {r.costVnd === null ? '—' : money(r.costVnd)}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            {r.profitVnd === null ? '—' : money(r.profitVnd)}
                          </td>
                        </>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t-2 border-line bg-green-soft font-extrabold">
                  <tr>
                    <td className="px-4 py-3">{t('total')}</td>
                    <td className="px-4 py-3 text-right">{nf.format(data.current.orders)}</td>
                    <td className="px-4 py-3 text-right">{money(data.current.revenueVnd)}</td>
                    {data.profitVisible ? (
                      <>
                        <td className="px-4 py-3 text-right">
                          {data.deductions.costOfGoodsVnd === null
                            ? '—'
                            : money(data.deductions.costOfGoodsVnd)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {data.current.grossProfitVnd === null
                            ? '—'
                            : money(data.current.grossProfitVnd)}
                        </td>
                      </>
                    ) : null}
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>

          <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
            <section aria-labelledby="rp-cat">
              <h2 id="rp-cat" className="m-0 mb-2 text-base font-extrabold">
                {t('byCategory')}
              </h2>
              <div className="overflow-x-auto rounded-card border border-line bg-surface">
                <table className="w-full border-collapse text-left text-[13px]">
                  <tbody>
                    {data.byCategory.length === 0 ? (
                      <tr>
                        <td className="px-4 py-3 text-muted">{t('none')}</td>
                      </tr>
                    ) : (
                      data.byCategory.map((c) => (
                        <tr key={c.categoryId} className="border-t border-line first:border-t-0">
                          <td className="px-4 py-2.5">{c.name}</td>
                          <td className="px-4 py-2.5 text-right font-semibold">
                            {money(c.revenueVnd)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
            <section aria-labelledby="rp-top">
              <h2 id="rp-top" className="m-0 mb-2 text-base font-extrabold">
                {t('topProducts')}
              </h2>
              <div className="overflow-x-auto rounded-card border border-line bg-surface">
                <table className="w-full border-collapse text-left text-[13px]">
                  <tbody>
                    {data.topProducts.length === 0 ? (
                      <tr>
                        <td className="px-4 py-3 text-muted">{t('none')}</td>
                      </tr>
                    ) : (
                      data.topProducts.map((p) => (
                        <tr key={p.productId} className="border-t border-line first:border-t-0">
                          <td className="px-4 py-2.5">{p.name}</td>
                          <td className="px-4 py-2.5 text-right font-semibold">
                            {money(p.revenueVnd)}
                          </td>
                          {data.profitVisible ? (
                            <td className="px-4 py-2.5 text-right text-muted">
                              {p.profitVnd === null ? '—' : money(p.profitVnd)}
                            </td>
                          ) : null}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </>
      )}
    </AdminShell>
  );
}
