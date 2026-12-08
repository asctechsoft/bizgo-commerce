'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { ADMIN_ORDER_TABS, adminTabStatuses } from '@bizgo/shared';
import type {
  AdminOrderListItem,
  AdminOrderTab,
  AdminOrdersSummary,
  DashboardSales,
  Page,
} from '@bizgo/contracts';
import { Button, EmptyState, ErrorState, Skeleton, cx } from '@bizgo/ui-web';
import { AdminShell } from '@/components/AdminShell';
import { AuthGate, useBackoffice } from '@/components/AuthGate';
import { OrderDrawer } from '@/components/OrderDrawer';
import {
  Avatar,
  IconCalendar,
  IconCheckCircle,
  IconClockO,
  IconGear,
  IconList,
  IconTruck,
  IconXCircle,
  OrderStatusPill,
  PaymentPill,
  TAB_TONE,
} from '@/components/OrderBits';
import { OrdersRatioPanel, OrdersRevenuePanel } from '@/components/OrdersCharts';
import { IconCart, IconEye, IconSearch, Thumb } from '@/components/ProductBits';
import { errorKey } from '@/lib/api';
import { dateTimeText, numText, vndText } from '@/lib/format';
import { useLive } from '@/lib/use-live';
import { useLiveSearch } from '@/lib/use-live-search';
import { Select } from '@/components/Select';

const PAGE_SIZES = [10, 20, 50] as const;
const PAYMENTS = ['COD', 'BANK_TRANSFER', 'PAID', 'UNPAID'] as const;
const REVENUE_DAYS = 7;
const pct = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

const TAB_ICON: Record<AdminOrderTab | 'all', (p: { className?: string }) => ReactNode> = {
  all: IconList,
  pending: IconClockO,
  processing: IconGear,
  shipping: IconTruck,
  delivered: IconCheckCircle,
  cancelled: IconXCircle,
  other: IconList,
};

function StatCard({
  tone,
  icon,
  label,
  value,
  children,
}: {
  tone: AdminOrderTab | 'all';
  icon: ReactNode;
  label: string;
  value: number | null;
  children?: ReactNode;
}) {
  const style = tone === 'all' ? TAB_TONE.delivered : TAB_TONE[tone];
  return (
    <div
      className={cx(
        'flex min-w-0 items-center gap-3 rounded-card border p-4 shadow-card',
        style.card,
      )}
    >
      <span
        className={cx(
          'flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-surface/70',
          style.icon,
        )}
      >
        {icon}
      </span>
      <div className="min-w-0">
        <p className="m-0 text-[14px] font-extrabold text-ink">{label}</p>
        <p className={cx('m-0 text-[30px] font-extrabold leading-tight', style.text)}>
          {value === null ? '—' : numText(value)}
        </p>
        {children}
      </div>
    </div>
  );
}

function pageList(page: number, pages: number): (number | '…')[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const out: (number | '…')[] = [1];
  const from = Math.max(2, page - 1);
  const to = Math.min(pages - 1, page + 1);
  if (from > 2) out.push('…');
  for (let i = from; i <= to; i++) out.push(i);
  if (to < pages - 1) out.push('…');
  out.push(pages);
  return out;
}

function Products({ o }: { o: AdminOrderListItem }) {
  const first = o.preview[0];
  return (
    <span className="inline-flex items-center gap-1.5">
      <Thumb
        media={
          first?.imageUrl
            ? { id: o.id, url: first.imageUrl, isIllustrative: true, verified: false, sortOrder: 0 }
            : undefined
        }
        alt=""
        className="h-11 w-11"
      />
      {o.itemCount > 1 ? (
        <span className="rounded-[8px] bg-green-soft px-2 py-1 text-[12px] font-bold text-muted">
          +{o.itemCount - 1}
        </span>
      ) : null}
    </span>
  );
}

function OrdersScreen() {
  const t = useTranslations('orders');
  const te = useTranslations();
  const { api } = useBackoffice();
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();

  const tabRaw = sp.get('tab') ?? '';
  const tab = (ADMIN_ORDER_TABS as readonly string[]).includes(tabRaw)
    ? (tabRaw as AdminOrderTab)
    : '';
  const status = sp.get('status') ?? '';
  const payment = (PAYMENTS as readonly string[]).includes(sp.get('payment') ?? '')
    ? (sp.get('payment') as string)
    : '';
  const from = sp.get('from') ?? '';
  const to = sp.get('to') ?? '';
  const search = sp.get('search') ?? '';
  const limitRaw = Number(sp.get('limit'));
  const limit = (PAGE_SIZES as readonly number[]).includes(limitRaw) ? limitRaw : 20;
  const page = Math.max(1, Number(sp.get('page')) || 1);
  const quick = sp.get('quick');

  const [summary, setSummary] = useState<AdminOrdersSummary | null>(null);
  const [sales, setSales] = useState<DashboardSales | null>(null);
  const [salesErr, setSalesErr] = useState<unknown>(null);
  const [data, setData] = useState<Page<AdminOrderListItem> | null>(null);
  const [error, setError] = useState<{ text: string; requestId?: string } | null>(null);
  const [n, setN] = useState(0);
  const {
    text: searchText,
    setText: setSearchText,
    submit: submitSearch,
  } = useLiveSearch(search, (value) => setParam({ search: value }));
  useLive(() => setN((x) => x + 1));

  useEffect(() => {
    api.admin.orders.summary().then(setSummary, () => setSummary(null));
    api.admin.dashboard.sales(REVENUE_DAYS).then((s) => {
      setSales(s);
      setSalesErr(null);
    }, setSalesErr);
  }, [api, n]);

  useEffect(() => {
    let alive = true;
    setError(null);
    api.admin.orders
      .list({
        ...(tab ? { tab } : {}),
        ...(status ? { status } : {}),
        ...(payment ? { payment: payment as (typeof PAYMENTS)[number] } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
        ...(search ? { search } : {}),
        page,
        limit,
      })
      .then((r) => alive && setData(r))
      .catch((e) => {
        if (!alive) return;
        const k = errorKey(e);
        setError({
          text: te(k.status === 403 ? 'errors.forbidden' : k.key),
          ...(k.requestId ? { requestId: k.requestId } : {}),
        });
      });
    return () => {
      alive = false;
    };
  }, [api, tab, status, payment, from, to, search, page, limit, n, te]);

  function setParam(next: Record<string, string>, opts: { keepPage?: boolean } = {}) {
    const q = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(next)) {
      if (v) q.set(k, v);
      else q.delete(k);
    }
    if (!opts.keepPage && !('page' in next)) q.delete('page');
    const qs = q.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / limit)) : 1;
  const filtered = !!(status || payment || from || to || search);
  const statusOptions = (
    tab ? adminTabStatuses(tab) : ADMIN_ORDER_TABS.flatMap((x) => adminTabStatuses(x))
  ).filter((s) => s !== 'DRAFT');
  const control =
    'min-h-tap w-full rounded-control border border-line bg-surface px-3 text-[14px] focus:border-green';
  const growth =
    summary && summary.created.previous > 0
      ? ((summary.created.current - summary.created.previous) / summary.created.previous) * 100
      : null;

  const tabs: { id: AdminOrderTab | 'all'; count: number | null }[] = [
    { id: 'all', count: summary?.all ?? null },
    ...ADMIN_ORDER_TABS.filter((x) => x !== 'other' || (summary?.other ?? 0) > 0).map((x) => ({
      id: x,
      count: summary ? summary[x] : null,
    })),
  ];

  return (
    <AdminShell>
      <nav aria-label={t('breadcrumb')} className="text-[13px] text-muted">
        <ol className="m-0 flex list-none items-center gap-2 p-0">
          <li>
            <Link href="/admin" className="hover:text-green">
              {t('breadcrumbHome')}
            </Link>
          </li>
          <li aria-hidden="true">›</li>
          <li aria-current="page" className="font-semibold text-ink">
            {t('title')}
          </li>
        </ol>
      </nav>
      <h1 className="m-0 mt-2 text-[34px] font-extrabold leading-tight max-sm:text-[26px]">
        {t('title')}
      </h1>
      <p className="mt-1 max-w-2xl text-[14px] text-muted">{t('subtitle')}</p>

      <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 min-[1280px]:grid-cols-5">
        <StatCard
          tone="all"
          icon={<IconCart className="h-8 w-8" />}
          label={t('cardTotal')}
          value={summary?.all ?? null}
        >
          {growth !== null ? (
            <p
              className={cx(
                'm-0 text-[12px] font-bold',
                growth >= 0 ? 'text-[#1c7a38]' : 'text-danger',
              )}
            >
              {growth >= 0 ? '↑ +' : '↓ −'}
              {pct.format(Math.abs(growth))}%{' '}
              <span className="font-normal text-muted">
                {te('dashboard.vsPrevious', { days: summary?.created.days ?? 7 })}
              </span>
            </p>
          ) : (
            <p className="m-0 text-[12px] text-muted">{summary ? t('cardNoPrevious') : ' '}</p>
          )}
        </StatCard>
        <StatCard
          tone="processing"
          icon={<IconGear className="h-8 w-8" />}
          label={t('cardProcessing')}
          value={summary?.processing ?? null}
        />
        <StatCard
          tone="shipping"
          icon={<IconTruck className="h-8 w-8" />}
          label={t('cardShipping')}
          value={summary?.shipping ?? null}
        />
        <StatCard
          tone="delivered"
          icon={<IconCheckCircle className="h-8 w-8" />}
          label={t('cardDelivered')}
          value={summary?.delivered ?? null}
        />
        <StatCard
          tone="cancelled"
          icon={<IconXCircle className="h-8 w-8" />}
          label={t('cardCancelled')}
          value={summary?.cancelled ?? null}
        />
      </div>

      <div className="mt-4 grid grid-cols-1 items-stretch gap-4 min-[1200px]:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <OrdersRevenuePanel
          sales={sales}
          error={salesErr}
          days={REVENUE_DAYS}
          onRetry={() => setN((x) => x + 1)}
        />
        <OrdersRatioPanel summary={summary} />
      </div>

      <div
        role="tablist"
        aria-label={t('tabsLabel')}
        className="mt-5 flex gap-2 overflow-x-auto pb-1"
      >
        {tabs.map((x) => {
          const active = (tab || 'all') === x.id;
          const Icon = TAB_ICON[x.id];
          return (
            <button
              key={x.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setParam({ tab: x.id === 'all' ? '' : x.id, status: '' })}
              className={cx(
                'inline-flex min-h-tap shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-4 text-[14px] font-bold',
                active
                  ? 'border-green bg-green text-white'
                  : 'border-line bg-surface text-ink hover:bg-green-soft',
              )}
            >
              <Icon className="h-5 w-5" />
              {t(`tab_${x.id}`)}
              {x.count !== null ? (
                <span className={active ? 'text-white/85' : 'text-muted'}>
                  ({numText(x.count)})
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      <form
        role="search"
        className="mt-3 grid grid-cols-1 gap-3 rounded-card border border-line bg-surface p-3 sm:grid-cols-2 min-[1280px]:grid-cols-[repeat(2,minmax(0,1fr))_repeat(2,minmax(0,1fr))_minmax(0,1.4fr)_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          submitSearch();
        }}
      >
        {(
          [
            ['from', t('filterFrom'), from],
            ['to', t('filterTo'), to],
          ] as const
        ).map(([key, label, val]) => (
          <div key={key} className="min-w-0">
            <label
              htmlFor={`f-${key}`}
              className="mb-1 flex items-center gap-1.5 text-[12px] font-semibold text-muted"
            >
              <IconCalendar className="h-4 w-4" />
              {label}
            </label>
            <input
              id={`f-${key}`}
              type="date"
              value={val}
              max={key === 'from' && to ? to : undefined}
              min={key === 'to' && from ? from : undefined}
              onChange={(e) => setParam({ [key]: e.target.value })}
              className={control}
            />
          </div>
        ))}
        <div className="min-w-0">
          <label htmlFor="f-status" className="mb-1 block text-[12px] font-semibold text-muted">
            {t('colStatus')}
          </label>
          <Select
            id="f-status"
            value={status}
            onChange={(e) => setParam({ status: e.target.value })}
            className={control}
          >
            <option value="">{t('allStatuses')}</option>
            {statusOptions.map((s) => (
              <option key={s} value={s}>
                {t(`statusLabels.${s}`)}
              </option>
            ))}
          </Select>
        </div>
        <div className="min-w-0">
          <label htmlFor="f-pay" className="mb-1 block text-[12px] font-semibold text-muted">
            {t('colPayment')}
          </label>
          <Select
            id="f-pay"
            value={payment}
            onChange={(e) => setParam({ payment: e.target.value })}
            className={control}
          >
            <option value="">{t('allPayments')}</option>
            {PAYMENTS.map((p) => (
              <option key={p} value={p}>
                {t(`pay_${p}`)}
              </option>
            ))}
          </Select>
        </div>
        <div className="min-w-0 sm:col-span-2 min-[1280px]:col-span-1">
          <label htmlFor="f-search" className="mb-1 block text-[12px] font-semibold text-muted">
            {t('search')}
          </label>
          <div className="relative">
            <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" />
            <input
              id="f-search"
              type="search"
              value={searchText}
              maxLength={100}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder={t('searchPlaceholder')}
              className={cx(control, 'pl-10')}
            />
          </div>
        </div>
        <div className="flex items-end gap-2 sm:col-span-2 min-[1280px]:col-span-1">
          <Button type="submit" className="flex-1">
            {t('searchBtn')}
          </Button>
          {filtered ? (
            <button
              type="button"
              onClick={() => setParam({ status: '', payment: '', from: '', to: '', search: '' })}
              className="min-h-tap shrink-0 rounded-control px-3 text-[13px] font-bold text-green underline"
            >
              {t('resetFilters')}
            </button>
          ) : null}
        </div>
      </form>

      <div className="mt-4" aria-live="polite">
        {error ? (
          <ErrorState
            title={te('errors.title')}
            description={error.text}
            {...(error.requestId ? { requestId: error.requestId } : {})}
            action={<Button onClick={() => setN((x) => x + 1)}>{te('common.retry')}</Button>}
          />
        ) : !data ? (
          <div aria-busy="true" className="space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-16" />
            ))}
          </div>
        ) : data.items.length === 0 ? (
          <EmptyState
            title={filtered ? t('emptyFiltered') : tab ? t(`empty_${tab}`) : t('empty')}
            {...(filtered ? { description: t('emptyFilteredHint') } : {})}
          />
        ) : (
          <>
            <div className="hidden overflow-x-auto rounded-card border border-line bg-surface shadow-card md:block">
              <table className="w-full min-w-[960px] border-collapse text-left text-[13px]">
                <caption className="sr-only">{t('title')}</caption>
                <thead className="bg-green-soft text-ink">
                  <tr>
                    <th scope="col" className="px-3 py-3">
                      {t('colCode')}
                    </th>
                    <th scope="col" className="px-3 py-3">
                      {t('colCustomer')}
                    </th>
                    <th scope="col" className="px-3 py-3">
                      {t('colProducts')}
                    </th>
                    <th scope="col" className="px-3 py-3 text-right">
                      {t('colTotal')}
                    </th>
                    <th scope="col" className="px-3 py-3">
                      {t('colPayment')}
                    </th>
                    <th scope="col" className="px-3 py-3">
                      {t('colStatus')}
                    </th>
                    <th scope="col" className="px-3 py-3">
                      {t('colTime')}
                    </th>
                    <th scope="col" className="px-3 py-3 text-center">
                      {t('colActions')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((o) => (
                    <tr
                      key={o.id}
                      className="border-t border-line align-middle hover:bg-green-soft/60"
                    >
                      <td className="px-3 py-2.5">
                        <Link
                          href={`/admin/orders/${o.id}`}
                          className="font-bold text-green underline"
                        >
                          {o.orderNumber}
                        </Link>
                        {o.isTest ? (
                          <span className="ml-1.5 rounded-md bg-[#fff1e6] px-1.5 py-0.5 text-[11px] font-bold text-orange-deep">
                            {t('test')}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="flex items-center gap-2.5">
                          <Avatar name={o.contact.name} />
                          <span className="min-w-0">
                            <span
                              className="block max-w-[170px] truncate font-semibold"
                              title={o.contact.name ?? ''}
                            >
                              {o.contact.name ?? '—'}
                            </span>
                            <span className="block text-[12px] text-muted">
                              {o.contact.phone ?? '—'}
                            </span>
                          </span>
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <Products o={o} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">
                        {vndText(o.totalVnd)}
                      </td>
                      <td className="px-3 py-2.5">
                        <PaymentPill method={o.paymentMethod} status={o.paymentStatus} />
                      </td>
                      <td className="px-3 py-2.5">
                        <OrderStatusPill status={o.status} group={o.group} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-muted">
                        {dateTimeText(o.createdAt)}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <button
                          type="button"
                          onClick={() => setParam({ quick: o.id }, { keepPage: true })}
                          aria-label={t('quickView', { code: o.orderNumber })}
                          title={t('quickViewShort')}
                          className="inline-flex h-11 w-11 items-center justify-center rounded-full text-green hover:bg-green-mint"
                        >
                          <IconEye className="h-5 w-5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="m-0 grid list-none grid-cols-1 gap-3 p-0 md:hidden">
              {data.items.map((o) => (
                <li
                  key={o.id}
                  className="rounded-card border border-line bg-surface p-3 shadow-card"
                >
                  <div className="flex items-start gap-3">
                    <Avatar name={o.contact.name} />
                    <div className="min-w-0 flex-1">
                      <Link
                        href={`/admin/orders/${o.id}`}
                        className="font-bold text-green underline"
                      >
                        {o.orderNumber}
                      </Link>
                      <p className="m-0 mt-0.5 break-words text-[14px] font-semibold">
                        {o.contact.name ?? '—'}
                      </p>
                      <p className="m-0 text-[12px] text-muted">
                        {o.contact.phone ?? '—'} · {dateTimeText(o.createdAt)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setParam({ quick: o.id }, { keepPage: true })}
                      aria-label={t('quickView', { code: o.orderNumber })}
                      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-green hover:bg-green-mint"
                    >
                      <IconEye className="h-5 w-5" />
                    </button>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Products o={o} />
                    <strong className="ml-auto text-[15px]">{vndText(o.totalVnd)}</strong>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <PaymentPill method={o.paymentMethod} status={o.paymentStatus} />
                    <OrderStatusPill status={o.status} group={o.group} />
                  </div>
                </li>
              ))}
            </ul>

            <div className="mt-4 flex flex-col items-center gap-3 min-[1200px]:flex-row min-[1200px]:justify-between">
              <p className="m-0 text-[13px] text-muted">
                {t('showing', {
                  from: (page - 1) * limit + 1,
                  to: Math.min(page * limit, data.total),
                  total: numText(data.total),
                })}
              </p>
              {pages > 1 ? (
                <nav
                  aria-label={t('pagination')}
                  className="flex flex-wrap items-center justify-center gap-1"
                >
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setParam({ page: String(page - 1) })}
                    aria-label={te('common.previous')}
                    className="h-11 w-11 rounded-control border border-line bg-surface text-[16px] disabled:opacity-40"
                  >
                    ‹
                  </button>
                  {pageList(page, pages).map((p, i) =>
                    p === '…' ? (
                      <span key={`e${i}`} aria-hidden="true" className="px-1 text-muted">
                        …
                      </span>
                    ) : (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setParam({ page: String(p) })}
                        aria-current={p === page ? 'page' : undefined}
                        aria-label={te('common.page', { page: p, pages })}
                        className={cx(
                          'h-11 min-w-11 rounded-control border px-3 text-[13px] font-bold',
                          p === page
                            ? 'border-green bg-green text-white'
                            : 'border-line bg-surface hover:bg-green-mint',
                        )}
                      >
                        {p}
                      </button>
                    ),
                  )}
                  <button
                    type="button"
                    disabled={page >= pages}
                    onClick={() => setParam({ page: String(page + 1) })}
                    aria-label={te('common.next')}
                    className="h-11 w-11 rounded-control border border-line bg-surface text-[16px] disabled:opacity-40"
                  >
                    ›
                  </button>
                </nav>
              ) : null}
              <label className="flex items-center gap-2 text-[13px] text-muted">
                <Select
                  fit
                  value={limit}
                  onChange={(e) =>
                    setParam({ limit: e.target.value === '20' ? '' : e.target.value })
                  }
                  aria-label={t('pageSize')}
                  className="min-h-tap rounded-control border border-line bg-surface px-2 text-[13px] text-ink"
                >
                  {PAGE_SIZES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </Select>
                {t('perPage')}
              </label>
            </div>
          </>
        )}
      </div>

      {quick ? (
        <OrderDrawer orderId={quick} onClose={() => setParam({ quick: '' }, { keepPage: true })} />
      ) : null}
    </AdminShell>
  );
}

export default function OrdersPage() {
  return (
    <AuthGate realm="ADMIN">
      <Suspense>
        <OrdersScreen />
      </Suspense>
    </AuthGate>
  );
}
