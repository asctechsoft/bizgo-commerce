'use client';

import Link from 'next/link';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type { RevenueChannel, RevenueReport } from '@bizgo/contracts';
import { Button, Skeleton, cx } from '@bizgo/ui-web';
import { ActionError } from '@/components/ActionError';
import { AdminShell } from '@/components/AdminShell';
import { AuthGate, useBackoffice } from '@/components/AuthGate';
import { NavIcon, type NavIconName } from '@/components/NavIcons';
import {
  C_PROFIT,
  C_REVENUE,
  CostBars,
  DONUT_COLORS,
  RevenueDonut,
  RevenueLineChart,
} from '@/components/RevenueCharts';
import {
  deltaPct,
  dmy,
  foldCategories,
  matchPreset,
  money,
  presetRange,
  rangeError,
  toCsv,
  type DateRange,
  type RangePreset,
} from '@/lib/revenue';
import { Select } from '@/components/Select';

const PRESETS: RangePreset[] = ['7d', '30d', 'quarter'];
const PAGE_SIZE = 5;
const num = new Intl.NumberFormat('vi-VN');
const pctNf = new Intl.NumberFormat('vi-VN', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const signed = new Intl.NumberFormat('vi-VN', {
  signDisplay: 'exceptZero',
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

export default function RevenuePage() {
  return (
    <AuthGate realm="ADMIN">
      <RevenueView />
    </AuthGate>
  );
}

function RevenueView() {
  const t = useTranslations('revenue');
  const { api } = useBackoffice();
  const [range, setRange] = useState<DateRange>(() => presetRange('30d'));
  const [channel, setChannel] = useState<'' | RevenueChannel>('');
  const [data, setData] = useState<RevenueReport | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const [pageNo, setPageNo] = useState(1);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    api.admin.revenue
      .report({ from: range.from, to: range.to, ...(channel ? { channel } : {}) })
      .then(
        (r) => {
          if (!alive) return;
          setData(r);
          setPageNo(1);
        },
        (e: unknown) => alive && setError(e),
      )
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [api, range, channel, tick]);

  function exportCsv() {
    if (!data) return;
    const csv = toCsv(data.series, {
      date: t('daily.date'),
      revenue: t('daily.revenue'),
      cost: t('daily.cost'),
      profit: t('daily.profit'),
      margin: `${t('daily.margin')} (%)`,
      orders: t('daily.orders'),
    });
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `doanh-thu_${data.from}_${data.to}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const active = matchPreset(range);

  return (
    <AdminShell>
      <h1 className="m-0 text-[28px] font-extrabold leading-tight max-sm:text-[24px]">
        {t('title')}
      </h1>
      <p className="mb-4 mt-1 text-[14px] text-muted">{t('subtitle')}</p>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <RangePicker range={range} onApply={setRange} />
        <div className="flex gap-2" role="group" aria-label={t('range.label')}>
          {PRESETS.map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={active === p}
              onClick={() => setRange(presetRange(p))}
              className={cx(
                'min-h-tap rounded-control border px-4 text-[13px] font-bold transition',
                active === p
                  ? 'border-green bg-green text-white'
                  : 'border-line bg-surface text-ink hover:bg-green-mint',
              )}
            >
              {t(`presets.${p}`)}
            </button>
          ))}
        </div>
        <span aria-hidden="true" className="mx-1 hidden h-6 w-px bg-line md:block" />
        <label className="relative">
          <span className="sr-only">{t('channel.label')}</span>
          <Select
            value={channel}
            onChange={(e) => setChannel(e.target.value as '' | RevenueChannel)}
            className="min-h-tap min-w-[200px] appearance-none rounded-control border border-line bg-surface py-2 pl-3 pr-9 text-[13px] font-semibold text-ink"
          >
            <option value="">{t('channel.all')}</option>
            <option value="RETAIL">{t('channel.RETAIL')}</option>
            <option value="WHOLESALE">{t('channel.WHOLESALE')}</option>
          </Select>
          <Chevron />
        </label>
        <div className="ml-auto">
          <Button variant="secondary" onClick={exportCsv} disabled={!data || loading}>
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 4v10M8 10l4 4 4-4M5 19h14" />
            </svg>
            {t('export')}
          </Button>
        </div>
      </div>

      {error ? (
        <ActionError error={error} onRetry={() => setTick((x) => x + 1)} />
      ) : !data ? (
        <Loading />
      ) : (
        <div className={cx('transition-opacity', loading && 'opacity-60')} aria-busy={loading}>
          <Kpis data={data} />
          <ProfitNotice data={data} />
          {data.current.orders === 0 ? (
            <EmptyReport />
          ) : (
            <Report data={data} pageNo={pageNo} onPage={setPageNo} />
          )}
        </div>
      )}
    </AdminShell>
  );
}

// ───────────────────────────── toolbar ─────────────────────────────

function Chevron() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 20 20"
      fill="none"
      stroke="#556"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2"
    >
      <path d="M5 8l5 5 5-5" />
    </svg>
  );
}

function RangePicker({ range, onApply }: { range: DateRange; onApply: (r: DateRange) => void }) {
  const t = useTranslations('revenue.range');
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(range);
  const root = useRef<HTMLDivElement>(null);
  const err = rangeError(draft);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setDraft(range);
          setOpen((v) => !v);
        }}
        className="inline-flex min-h-tap items-center gap-2 rounded-control border border-line bg-surface px-3 text-[13px] font-bold text-ink hover:bg-green-mint"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="4" y="5" width="16" height="15" rx="2" />
          <path d="M8 3v4M16 3v4M4 10h16" />
        </svg>
        <span>
          {dmy(range.from)} – {dmy(range.to)}
        </span>
        <svg
          width="14"
          height="14"
          viewBox="0 0 20 20"
          fill="none"
          stroke="#556"
          strokeWidth="2"
          aria-hidden="true"
        >
          <path d="M5 8l5 5 5-5" />
        </svg>
      </button>
      {open ? (
        <div
          role="dialog"
          aria-label={t('label')}
          className="absolute left-0 top-[calc(100%+8px)] z-30 w-[280px] rounded-card border border-line bg-surface p-4 shadow-card"
        >
          <label className="mb-3 block text-[13px] font-bold">
            {t('from')}
            <input
              type="date"
              value={draft.from}
              max={draft.to || undefined}
              onChange={(e) => setDraft({ ...draft, from: e.target.value })}
              className="mt-1 min-h-tap w-full rounded-control border border-line px-3 text-[14px] font-normal"
            />
          </label>
          <label className="mb-3 block text-[13px] font-bold">
            {t('to')}
            <input
              type="date"
              value={draft.to}
              min={draft.from || undefined}
              onChange={(e) => setDraft({ ...draft, to: e.target.value })}
              className="mt-1 min-h-tap w-full rounded-control border border-line px-3 text-[14px] font-normal"
            />
          </label>
          {err ? (
            <p role="alert" className="mb-3 mt-0 text-[12px] font-semibold text-danger">
              {t(err)}
            </p>
          ) : null}
          <Button
            className="w-full"
            disabled={err !== null}
            onClick={() => {
              onApply(draft);
              setOpen(false);
            }}
          >
            {t('apply')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

// ───────────────────────────── KPI cards ─────────────────────────────

const KPI_TONE = {
  green: 'bg-[#e4f5e8] text-green',
  blue: 'bg-[#e4effc] text-[#2f6fb5]',
  amber: 'bg-[#fdf0d6] text-[#c58a12]',
  violet: 'bg-[#eee8fb] text-[#7a5bc4]',
  mint: 'bg-[#e4f5e8] text-green',
} as const;

function KpiCard({
  icon,
  tone,
  label,
  value,
  note,
  noteTone = 'muted',
}: {
  icon: NavIconName;
  tone: keyof typeof KPI_TONE;
  label: string;
  value: string;
  note: ReactNode;
  noteTone?: 'muted' | 'up' | 'down';
}) {
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-card border border-line bg-surface p-3.5 shadow-card">
      <span
        className={cx('grid h-11 w-11 shrink-0 place-items-center rounded-control', KPI_TONE[tone])}
      >
        <NavIcon name={icon} className="h-5 w-5" />
      </span>
      <div className="min-w-0">
        <p className="m-0 truncate text-[12px] font-semibold text-muted">{label}</p>
        <p className="m-0 truncate text-[20px] font-extrabold leading-tight">{value}</p>
        <p
          className={cx(
            'm-0 mt-0.5 text-[11.5px] font-semibold',
            noteTone === 'up' && 'text-green',
            noteTone === 'down' && 'text-danger',
            noteTone === 'muted' && 'text-muted',
          )}
        >
          {note}
        </p>
      </div>
    </div>
  );
}

function Kpis({ data }: { data: RevenueReport }) {
  const t = useTranslations('revenue');
  const c = data.current;
  const p = data.previous;
  const vs = t('vsPrev', { n: data.days });

  /** "▲ +12,8% so với 30 ngày trước", or a muted reason when there is nothing to compare. */
  function change(
    cur: number,
    prev: number,
    empty: string,
  ): { text: ReactNode; tone: 'muted' | 'up' | 'down' } {
    if (c.orders === 0) return { text: <>— {t('noData')}</>, tone: 'muted' };
    const d = deltaPct(cur, prev);
    if (d === null) return { text: <>— {empty}</>, tone: 'muted' };
    return {
      text: (
        <>
          {d >= 0 ? '▲' : '▼'} {signed.format(d)}% {vs}
        </>
      ),
      tone: d >= 0 ? 'up' : 'down',
    };
  }

  const rev = change(c.revenueVnd, p.revenueVnd, t('noPrev'));
  const ord = change(c.orders, p.orders, t('noPrev'));
  const avg = change(c.avgOrderVnd, p.avgOrderVnd, t('noPrev'));
  const hasProfit = c.grossProfitVnd !== null;
  const profit =
    hasProfit && p.grossProfitVnd !== null
      ? change(c.grossProfitVnd!, p.grossProfitVnd, t('noPrev'))
      : {
          text: <>— {c.orders === 0 ? t('noData') : data.profitVisible ? t('noCost') : '—'}</>,
          tone: 'muted' as const,
        };
  const marginDelta =
    c.marginPct !== null && p.marginPct !== null
      ? Math.round((c.marginPct - p.marginPct) * 10) / 10
      : null;

  return (
    <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
      <KpiCard
        icon="chart"
        tone="green"
        label={t('kpi.revenue')}
        value={money(c.revenueVnd)}
        note={rev.text}
        noteTone={rev.tone}
      />
      <KpiCard
        icon="bars"
        tone="blue"
        label={t('kpi.profit')}
        value={hasProfit ? money(c.grossProfitVnd!) : '—'}
        note={profit.text}
        noteTone={profit.tone}
      />
      <KpiCard
        icon="cart"
        tone="amber"
        label={t('kpi.orders')}
        value={num.format(c.orders)}
        note={c.orders === 0 ? <>— {t('noOrders')}</> : ord.text}
        noteTone={c.orders === 0 ? 'muted' : ord.tone}
      />
      <KpiCard
        icon="tag"
        tone="violet"
        label={t('kpi.avg')}
        value={money(c.avgOrderVnd)}
        note={c.orders === 0 ? <>— {t('noOrders')}</> : avg.text}
        noteTone={c.orders === 0 ? 'muted' : avg.tone}
      />
      <KpiCard
        icon="percent"
        tone="mint"
        label={t('kpi.margin')}
        value={c.marginPct === null ? '—' : `${pctNf.format(c.marginPct)}%`}
        note={
          c.orders === 0 ? (
            <>— {t('noData')}</>
          ) : marginDelta !== null ? (
            <>
              {marginDelta >= 0 ? '▲' : '▼'} {signed.format(marginDelta)} {t('points')}
            </>
          ) : (
            <>— {data.profitVisible ? t('noCost') : '—'}</>
          )
        }
        noteTone={marginDelta === null ? 'muted' : marginDelta >= 0 ? 'up' : 'down'}
      />
    </div>
  );
}

/** Says plainly why profit may be missing or partial: no permission, or some orders lack a supplier cost. */
function ProfitNotice({ data }: { data: RevenueReport }) {
  const t = useTranslations('revenue');
  const c = data.current;
  let text: string | null = null;
  if (!data.profitVisible) text = t('noPermission');
  else if (c.orders > 0 && c.costedOrders < c.orders && c.costedOrders > 0)
    text = t('partialCost', { costed: c.costedOrders, total: c.orders });
  else if (c.orders > 0 && c.costedOrders === 0) text = t('noCost');
  if (!text) return null;
  return (
    <p
      role="status"
      className="mb-4 mt-0 rounded-control border border-[#f3dfb0] bg-[#fff8e6] px-3 py-2 text-[13px] text-[#7a5a0a]"
    >
      {text}
    </p>
  );
}

// ───────────────────────────── states ─────────────────────────────

function Loading() {
  return (
    <div aria-busy="true">
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-[92px]" />
        ))}
      </div>
      <Skeleton className="h-72" />
    </div>
  );
}

function EmptyReport() {
  const t = useTranslations('revenue.empty');
  const steps: { icon: NavIconName; title: string; text: string }[] = [
    { icon: 'box', title: t('step1Title'), text: t('step1Text') },
    { icon: 'cart', title: t('step2Title'), text: t('step2Text') },
    { icon: 'chart', title: t('step3Title'), text: t('step3Text') },
  ];
  return (
    <section aria-labelledby="rev-empty" className="px-2 pb-6 pt-4 text-center">
      <img
        src="/revenue/empty-state.webp"
        alt=""
        width={420}
        height={420}
        className="mx-auto h-auto w-full max-w-[330px] mix-blend-multiply"
      />
      <h2 id="rev-empty" className="m-0 mt-1 text-[26px] font-extrabold max-sm:text-[22px]">
        {t('title')}
      </h2>
      <p className="mx-auto mb-5 mt-1.5 max-w-[560px] text-[14px] text-muted">{t('text')}</p>
      <div className="flex flex-wrap justify-center gap-3">
        <Link
          href="/admin/catalog/products/new"
          className="inline-flex min-h-tap items-center gap-2 rounded-control border border-green bg-green px-5 text-[14px] font-bold text-white hover:bg-green-deep"
        >
          <span aria-hidden="true">＋</span> {t('addProduct')}
        </Link>
        <Link
          href="/admin/orders"
          className="inline-flex min-h-tap items-center gap-2 rounded-control border border-line bg-surface px-5 text-[14px] font-bold text-ink hover:bg-green-mint"
        >
          <NavIcon name="cart" className="h-4 w-4" /> {t('viewOrders')}
        </Link>
      </div>
      <ol className="m-0 mx-auto mt-10 grid max-w-[980px] list-none gap-3 p-0 text-left md:grid-cols-3">
        {steps.map((s, i) => (
          <li
            key={s.title}
            className="relative flex items-center gap-3 rounded-card border border-line bg-surface p-4 shadow-card"
          >
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-control bg-green-mint text-green">
              <NavIcon name={s.icon} className="h-5 w-5" />
            </span>
            <span className="min-w-0">
              <span className="block text-[14px] font-extrabold">{s.title}</span>
              <span className="block text-[12.5px] text-muted">{s.text}</span>
            </span>
            {i < steps.length - 1 ? (
              <span
                aria-hidden="true"
                className="absolute -right-3 top-1/2 hidden -translate-y-1/2 text-muted md:block"
              >
                ›
              </span>
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  );
}

// ───────────────────────────── report with data ─────────────────────────────

function Panel({
  title,
  children,
  right,
  className,
}: {
  title: string;
  children: ReactNode;
  right?: ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className={cx(
        'min-w-0 rounded-card border border-line bg-surface p-4 shadow-card',
        className,
      )}
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id={id} className="m-0 text-[16px] font-extrabold">
          {title}
        </h2>
        {right}
      </div>
      {children}
    </section>
  );
}

function Legend({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] text-muted">
      <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ background: color }} />
      {children}
    </span>
  );
}

function Report({
  data,
  pageNo,
  onPage,
}: {
  data: RevenueReport;
  pageNo: number;
  onPage: (n: number) => void;
}) {
  const t = useTranslations('revenue');
  const showProfit = data.profitVisible && data.series.some((d) => d.profitVnd !== null);
  const groups = foldCategories(data.byCategory, 4, t('charts.other'));
  const groupTotal = groups.reduce((s, g) => s + g.revenueVnd, 0);
  const d = data.deductions;
  const totalDeduction = (d.costOfGoodsVnd ?? 0) + d.discountVnd + d.returnsVnd;

  return (
    <div className="grid gap-4">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel
          title={t('charts.overTime')}
          right={
            <span className="flex gap-3">
              <Legend color={C_REVENUE}>{t('charts.revenue')}</Legend>
              {showProfit ? <Legend color={C_PROFIT}>{t('charts.profit')}</Legend> : null}
            </span>
          }
        >
          <RevenueLineChart
            series={data.series}
            showProfit={showProfit}
            label={t('charts.overTimeAria')}
            revenueLabel={t('charts.revenue')}
            profitLabel={t('charts.profit')}
          />
        </Panel>

        <Panel title={t('charts.structure')}>
          <div className="flex flex-wrap items-center justify-center gap-4 sm:flex-nowrap">
            <RevenueDonut
              items={groups}
              total={groupTotal}
              centerLabel={t('charts.total')}
              label={t('charts.structureAria')}
            />
            <ul className="m-0 w-full min-w-0 list-none p-0 text-[12.5px]">
              {groups.map((g, i) => (
                <li
                  key={g.name}
                  className="flex items-center gap-2 border-b border-line py-1.5 last:border-b-0"
                >
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ background: DONUT_COLORS[i % DONUT_COLORS.length] }}
                  />
                  <span className="min-w-0 flex-1 truncate">{g.name}</span>
                  <span className="shrink-0 font-bold">
                    {groupTotal > 0 ? pctNf.format((g.revenueVnd / groupTotal) * 100) : '0,0'}%
                  </span>
                  <span className="hidden w-[104px] shrink-0 text-right text-muted xl:block">
                    {money(g.revenueVnd)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <p className="mb-0 mt-2 text-[11.5px] text-muted">{t('charts.structureNote')}</p>
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title={data.profitVisible ? t('top.title') : t('top.titleRevenue')}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] border-collapse text-[13px]">
              <thead>
                <tr className="text-left text-[11.5px] text-muted">
                  <th className="w-8 py-2 font-semibold">#</th>
                  <th className="py-2 font-semibold">{t('top.product')}</th>
                  <th className="py-2 text-right font-semibold">{t('top.revenue')}</th>
                  {data.profitVisible ? (
                    <>
                      <th className="py-2 text-right font-semibold">{t('top.profit')}</th>
                      <th className="py-2 text-right font-semibold">{t('top.margin')}</th>
                    </>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {data.topProducts.map((p, i) => (
                  <tr key={p.productId} className="border-t border-line">
                    <td className="py-2">
                      <span className="grid h-6 w-6 place-items-center rounded-full bg-green-mint text-[12px] font-extrabold text-green">
                        {i + 1}
                      </span>
                    </td>
                    <td className="max-w-[220px] truncate py-2 font-semibold">{p.name}</td>
                    <td className="py-2 text-right">{money(p.revenueVnd)}</td>
                    {data.profitVisible ? (
                      <>
                        <td className="py-2 text-right">
                          {p.profitVnd === null ? '—' : money(p.profitVnd)}
                        </td>
                        <td className="py-2 text-right">
                          {p.marginPct === null ? (
                            '—'
                          ) : (
                            <span className="rounded-full bg-green-mint px-2 py-0.5 text-[12px] font-bold text-green">
                              {pctNf.format(p.marginPct)}%
                            </span>
                          )}
                        </td>
                      </>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel title={t('costs.title')}>
          <div className="grid items-center gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <CostBars
              label={t('costs.aria')}
              bars={[
                { name: t('costs.revenue'), value: data.current.revenueVnd, color: C_REVENUE },
                ...(totalDeduction > 0
                  ? [{ name: t('costs.total'), value: totalDeduction, color: C_PROFIT }]
                  : []),
              ]}
            />
            <div className="rounded-control border border-line bg-surface text-[13px]">
              <DeductionRow
                label={t('costs.cogs')}
                value={d.costOfGoodsVnd}
                unknown={t('costs.unknown')}
              />
              <DeductionRow
                label={t('costs.discount')}
                value={d.discountVnd}
                unknown={t('costs.unknown')}
              />
              <DeductionRow
                label={t('costs.returns', { n: d.returnedOrders })}
                value={d.returnsVnd}
                unknown={t('costs.unknown')}
              />
              <div className="flex items-center justify-between gap-3 rounded-b-control bg-green-mint px-3 py-2.5 font-extrabold text-green">
                <span>{t('costs.sum')}</span>
                <span>{money(totalDeduction)}</span>
              </div>
            </div>
          </div>
          <p className="mb-0 mt-3 text-[11.5px] text-muted">{t('costs.note')}</p>
        </Panel>
      </div>

      <DailyTable data={data} pageNo={pageNo} onPage={onPage} />
    </div>
  );
}

function DeductionRow({
  label,
  value,
  unknown,
}: {
  label: string;
  value: number | null;
  unknown: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line px-3 py-2.5">
      <span className="min-w-0 truncate">{label}</span>
      <span className={cx('shrink-0 font-semibold', value === null && 'text-muted')}>
        {value === null ? unknown : money(value)}
      </span>
    </div>
  );
}

function DailyTable({
  data,
  pageNo,
  onPage,
}: {
  data: RevenueReport;
  pageNo: number;
  onPage: (n: number) => void;
}) {
  const t = useTranslations('revenue.daily');
  // newest day first
  const rows = useMemo(() => [...data.series].reverse(), [data.series]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const cur = Math.min(pageNo, pages);
  const start = (cur - 1) * PAGE_SIZE;
  const slice = rows.slice(start, start + PAGE_SIZE);
  const windowStart = Math.max(1, Math.min(cur - 2, pages - 4));
  const numbers = Array.from({ length: Math.min(5, pages) }, (_, i) => windowStart + i);

  return (
    <Panel title={t('title')}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-[13px]">
          <thead>
            <tr className="bg-green-soft text-left text-[12px] text-muted">
              <th className="rounded-l-control px-3 py-2 font-semibold">{t('date')}</th>
              <th className="px-3 py-2 text-right font-semibold">{t('revenue')}</th>
              {data.profitVisible ? (
                <>
                  <th className="px-3 py-2 text-right font-semibold">{t('cost')}</th>
                  <th className="px-3 py-2 text-right font-semibold">{t('profit')}</th>
                  <th className="px-3 py-2 text-right font-semibold">{t('margin')}</th>
                </>
              ) : null}
              <th className="rounded-r-control px-3 py-2 text-right font-semibold">
                {t('orders')}
              </th>
            </tr>
          </thead>
          <tbody>
            {slice.map((d) => (
              <tr key={d.date} className="border-b border-line last:border-b-0">
                <td className="px-3 py-2.5 font-semibold">{dmy(d.date)}</td>
                <td className="px-3 py-2.5 text-right">{money(d.revenueVnd)}</td>
                {data.profitVisible ? (
                  <>
                    <td className="px-3 py-2.5 text-right">
                      {d.costVnd === null ? '—' : money(d.costVnd)}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      {d.profitVnd === null ? '—' : money(d.profitVnd)}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      {d.marginPct === null ? '—' : `${pctNf.format(d.marginPct)}%`}
                    </td>
                  </>
                ) : null}
                <td className="px-3 py-2.5 text-right">{num.format(d.orders)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 text-[12.5px] text-muted">
          {t('showing', { from: start + 1, to: start + slice.length, total: rows.length })}
        </p>
        {pages > 1 ? (
          <nav aria-label={t('title')} className="flex items-center gap-1.5">
            <PageBtn label={t('prev')} disabled={cur === 1} onClick={() => onPage(cur - 1)}>
              ‹
            </PageBtn>
            {numbers.map((n) => (
              <PageBtn
                key={n}
                label={t('page', { n })}
                current={n === cur}
                onClick={() => onPage(n)}
              >
                {n}
              </PageBtn>
            ))}
            <PageBtn label={t('next')} disabled={cur === pages} onClick={() => onPage(cur + 1)}>
              ›
            </PageBtn>
          </nav>
        ) : null}
      </div>
    </Panel>
  );
}

function PageBtn({
  children,
  label,
  current,
  disabled,
  onClick,
}: {
  children: ReactNode;
  label: string;
  current?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-current={current ? 'page' : undefined}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        'grid h-9 min-w-9 place-items-center rounded-control border px-2 text-[13px] font-bold transition disabled:cursor-not-allowed disabled:opacity-40',
        current
          ? 'border-green bg-green text-white'
          : 'border-line bg-surface text-ink hover:bg-green-mint',
      )}
    >
      {children}
    </button>
  );
}
