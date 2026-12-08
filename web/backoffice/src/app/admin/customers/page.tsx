'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type {
  CustomerListItem,
  CustomerSummary,
  CustomerTab,
  CustomerType,
  Page,
} from '@bizgo/contracts';
import { Button, EmptyState, ErrorState, Skeleton, cx } from '@bizgo/ui-web';
import { AdminShell } from '@/components/AdminShell';
import { AuthGate, useBackoffice } from '@/components/AuthGate';
import { AgePill, PurchasePill, TypePill } from '@/components/CustomerBits';
import { CustomerDrawer } from '@/components/CustomerDrawer';
import { Avatar, IconCalendar, IconClockO, IconList, IconUser } from '@/components/OrderBits';
import { IconCart, IconEye, IconSearch } from '@/components/ProductBits';
import { errorKey } from '@/lib/api';
import { dateTimeText, numText, vndText } from '@/lib/format';
import { useLive } from '@/lib/use-live';
import { useLiveSearch } from '@/lib/use-live-search';
import { Select } from '@/components/Select';

const PAGE_SIZES = [10, 20, 50] as const;
const TABS: CustomerTab[] = ['all', 'purchased', 'not_purchased', 'new', 'established'];
const TYPES: CustomerType[] = ['RETAIL', 'WHOLESALE'];
const pct = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

const TAB_ICON: Record<CustomerTab, (p: { className?: string }) => ReactNode> = {
  all: IconList,
  purchased: IconCart,
  not_purchased: IconUser,
  new: IconClockO,
  established: IconCalendar,
};

function StatCard({
  icon,
  label,
  value,
  tone,
  children,
}: {
  icon: ReactNode;
  label: string;
  value: number | null;
  tone: 'green' | 'orange';
  children?: ReactNode;
}) {
  const palette = {
    green: { card: 'border-[#cfe9d8] bg-[#f3fbf6]', icon: 'bg-green-mint text-green' },
    orange: { card: 'border-[#f6dcc2] bg-[#fff8f1]', icon: 'bg-[#ffe8d2] text-orange-deep' },
  }[tone];
  return (
    <div
      className={cx(
        'flex min-w-0 flex-col items-start gap-2 rounded-card border p-4 shadow-card',
        palette.card,
      )}
    >
      <span
        className={cx(
          'flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px]',
          palette.icon,
        )}
      >
        {icon}
      </span>
      <p className="m-0 text-[15px] font-semibold text-ink">{label}</p>
      <p className="m-0 text-[32px] font-extrabold leading-none text-ink">
        {value === null ? '—' : numText(value)}
      </p>
      {children}
    </div>
  );
}

/** Share of registered customers who have placed at least one real order. */
function ConversionCard({ summary }: { summary: CustomerSummary | null }) {
  const t = useTranslations('customers');
  const R = 44;
  const C = 2 * Math.PI * R;
  const total = summary?.total ?? 0;
  const rate = summary && total > 0 ? summary.purchased / total : 0;
  return (
    <section
      aria-labelledby="conv-title"
      className="min-w-0 rounded-card border border-line bg-surface p-4 shadow-card"
    >
      <h2 id="conv-title" className="m-0 text-[15px] font-extrabold">
        {t('conversionTitle')}
      </h2>
      {!summary ? (
        <Skeleton className="mt-3 h-[120px]" />
      ) : total === 0 ? (
        <p className="m-0 mt-3 text-[13px] text-muted">{t('conversionEmpty')}</p>
      ) : (
        <div className="mt-3 flex items-center gap-4">
          <svg
            viewBox="0 0 120 120"
            role="img"
            aria-label={t('conversionTitle')}
            className="h-[110px] w-[110px] shrink-0"
          >
            <g transform="rotate(-90 60 60)">
              <circle cx="60" cy="60" r={R} fill="none" stroke="#eef3ef" strokeWidth="16" />
              <circle
                cx="60"
                cy="60"
                r={R}
                fill="none"
                stroke="#1c7a38"
                strokeWidth="16"
                strokeDasharray={`${rate * C} ${C - rate * C}`}
              />
            </g>
            <text x="60" y="66" textAnchor="middle" fontSize="20" fontWeight="800" fill="#16221a">
              {pct.format(rate * 100)}%
            </text>
          </svg>
          <ul className="m-0 grid min-w-0 list-none gap-2 p-0 text-[13px]">
            <li className="flex items-center gap-2">
              <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full bg-[#1c7a38]" />
              <span>
                {t('conversionBought', {
                  count: numText(summary.purchased),
                  pct: pct.format(rate * 100),
                })}
              </span>
            </li>
            <li className="flex items-center gap-2">
              <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full bg-[#eef3ef]" />
              <span>
                {t('conversionNot', {
                  count: numText(summary.notPurchased),
                  pct: pct.format((1 - rate) * 100),
                })}
              </span>
            </li>
          </ul>
        </div>
      )}
      <p className="m-0 mt-3 text-[12px] text-muted">{t('conversionNote')}</p>
    </section>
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

function CustomersScreen() {
  const t = useTranslations('customers');
  const te = useTranslations();
  const { api } = useBackoffice();
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();

  const tabRaw = sp.get('tab') ?? '';
  const tab =
    (TABS as string[]).includes(tabRaw) && tabRaw !== 'all' ? (tabRaw as CustomerTab) : '';
  const type = (TYPES as string[]).includes(sp.get('type') ?? '')
    ? (sp.get('type') as CustomerType)
    : '';
  const search = sp.get('search') ?? '';
  const limitRaw = Number(sp.get('limit'));
  const limit = (PAGE_SIZES as readonly number[]).includes(limitRaw) ? limitRaw : 20;
  const page = Math.max(1, Number(sp.get('page')) || 1);
  const quick = sp.get('quick');

  const [summary, setSummary] = useState<CustomerSummary | null>(null);
  const [data, setData] = useState<Page<CustomerListItem> | null>(null);
  const [error, setError] = useState<{ text: string; requestId?: string } | null>(null);
  const [n, setN] = useState(0);
  const {
    text: searchText,
    setText: setSearchText,
    submit: submitSearch,
  } = useLiveSearch(search, (value) => setParam({ search: value }));
  useLive(() => setN((x) => x + 1));

  useEffect(() => {
    api.admin.customers.summary().then(setSummary, () => setSummary(null));
  }, [api, n]);

  useEffect(() => {
    let alive = true;
    setError(null);
    api.admin.customers
      .list({
        ...(tab ? { tab } : {}),
        ...(type ? { type } : {}),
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
  }, [api, tab, type, search, page, limit, n, te]);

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
  const filtered = !!(type || search);
  const control =
    'min-h-tap w-full rounded-control border border-line bg-surface px-3 text-[14px] focus:border-green';
  const growth =
    summary && summary.newCustomersPrevious > 0
      ? ((summary.newCustomers - summary.newCustomersPrevious) / summary.newCustomersPrevious) * 100
      : null;
  const counts: Record<CustomerTab, number | null> = {
    all: summary?.total ?? null,
    purchased: summary?.purchased ?? null,
    not_purchased: summary?.notPurchased ?? null,
    new: summary?.newCustomers ?? null,
    established: summary?.established ?? null,
  };
  const days = summary?.newDays ?? 30;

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

      <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 min-[1280px]:grid-cols-[repeat(4,minmax(0,1fr))_minmax(0,1.3fr)]">
        <StatCard
          tone="green"
          icon={<IconUser className="h-6 w-6" />}
          label={t('cardTotal')}
          value={summary?.total ?? null}
        />
        <StatCard
          tone="green"
          icon={<IconCart className="h-6 w-6" />}
          label={t('cardPurchased')}
          value={summary?.purchased ?? null}
        />
        <StatCard
          tone="orange"
          icon={<IconUser className="h-6 w-6" />}
          label={t('cardNotPurchased')}
          value={summary?.notPurchased ?? null}
        />
        <StatCard
          tone="green"
          icon={<IconClockO className="h-6 w-6" />}
          label={t('cardNew', { days })}
          value={summary?.newCustomers ?? null}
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
              <span className="font-normal text-muted">{t('vsPrevious', { days })}</span>
            </p>
          ) : (
            <p className="m-0 text-[12px] text-muted">{summary ? t('noPrevious') : ' '}</p>
          )}
        </StatCard>
        <div className="sm:col-span-2 min-[1280px]:col-span-1">
          <ConversionCard summary={summary} />
        </div>
      </div>

      <div
        role="tablist"
        aria-label={t('tabsLabel')}
        className="mt-5 flex gap-2 overflow-x-auto pb-1"
      >
        {TABS.map((id) => {
          const active = (tab || 'all') === id;
          const Icon = TAB_ICON[id];
          const count = counts[id];
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setParam({ tab: id === 'all' ? '' : id })}
              className={cx(
                'inline-flex min-h-tap shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-4 text-[14px] font-bold',
                active
                  ? 'border-green bg-green text-white'
                  : 'border-line bg-surface text-ink hover:bg-green-soft',
              )}
            >
              <Icon className="h-5 w-5" />
              {t(`tab_${id}`, { days })}
              {count !== null ? (
                <span className={active ? 'text-white/85' : 'text-muted'}>({numText(count)})</span>
              ) : null}
            </button>
          );
        })}
      </div>

      <form
        role="search"
        className="mt-3 grid grid-cols-1 gap-3 rounded-card border border-line bg-surface p-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          submitSearch();
        }}
      >
        <div className="min-w-0">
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
        <div className="min-w-0">
          <label htmlFor="f-type" className="mb-1 block text-[12px] font-semibold text-muted">
            {t('colType')}
          </label>
          <Select
            id="f-type"
            value={type}
            onChange={(e) => setParam({ type: e.target.value })}
            className={control}
          >
            <option value="">{t('allTypes')}</option>
            {TYPES.map((x) => (
              <option key={x} value={x}>
                {x === 'WHOLESALE' ? t('typeWholesale') : t('typeRetail')}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex items-end gap-2">
          <Button type="submit" className="flex-1">
            {t('searchBtn')}
          </Button>
          {filtered ? (
            <button
              type="button"
              onClick={() => setParam({ type: '', search: '' })}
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
            title={filtered || tab ? t('emptyFiltered') : t('empty')}
            description={filtered || tab ? t('emptyFilteredHint') : t('emptyHint')}
          />
        ) : (
          <>
            <div className="hidden overflow-x-auto rounded-card border border-line bg-surface shadow-card md:block">
              <table className="w-full min-w-[960px] border-collapse text-left text-[13px]">
                <caption className="sr-only">{t('title')}</caption>
                <thead className="bg-green-soft text-ink">
                  <tr>
                    <th scope="col" className="px-3 py-3">
                      {t('colCustomer')}
                    </th>
                    <th scope="col" className="px-3 py-3">
                      {t('colContact')}
                    </th>
                    <th scope="col" className="px-3 py-3">
                      {t('colType')}
                    </th>
                    <th scope="col" className="px-3 py-3">
                      {t('colPurchase')}
                    </th>
                    <th scope="col" className="px-3 py-3 text-right">
                      {t('colOrders')}
                    </th>
                    <th scope="col" className="px-3 py-3 text-right">
                      {t('colSpent')}
                    </th>
                    <th scope="col" className="px-3 py-3">
                      {t('colRegistered')}
                    </th>
                    <th scope="col" className="px-3 py-3 text-center">
                      {t('colActions')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((c) => (
                    <tr
                      key={c.id}
                      className="border-t border-line align-middle hover:bg-green-soft/60"
                    >
                      <td className="px-3 py-2.5">
                        <span className="flex items-center gap-2.5">
                          <Avatar name={c.displayName} />
                          <span className="min-w-0">
                            <span
                              className="block max-w-[200px] truncate font-semibold"
                              title={c.displayName}
                            >
                              {c.displayName}
                            </span>
                            {c.status === 'SUSPENDED' ? (
                              <span className="text-[11px] font-bold text-danger">
                                {t('suspended')}
                              </span>
                            ) : null}
                          </span>
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="block max-w-[220px] truncate" title={c.email ?? ''}>
                          {c.email ?? '—'}
                        </span>
                        <span className="block text-[12px] text-muted">{c.phone ?? '—'}</span>
                      </td>
                      <td className="px-3 py-2.5">
                        <TypePill type={c.customerType} />
                      </td>
                      <td className="px-3 py-2.5">
                        <PurchasePill purchased={c.purchased} />
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {numText(c.orderCount)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums">
                        {vndText(c.totalSpentVnd)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <span className="block text-muted">{dateTimeText(c.registeredAt)}</span>
                        <AgePill isNew={c.isNew} />
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <button
                          type="button"
                          onClick={() => setParam({ quick: c.id }, { keepPage: true })}
                          aria-label={t('view', { name: c.displayName })}
                          title={t('viewShort')}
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
              {data.items.map((c) => (
                <li
                  key={c.id}
                  className="rounded-card border border-line bg-surface p-3 shadow-card"
                >
                  <div className="flex items-start gap-3">
                    <Avatar name={c.displayName} />
                    <div className="min-w-0 flex-1">
                      <p className="m-0 break-words text-[15px] font-bold">{c.displayName}</p>
                      <p className="m-0 break-all text-[12px] text-muted">{c.email ?? '—'}</p>
                      <p className="m-0 text-[12px] text-muted">{c.phone ?? '—'}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setParam({ quick: c.id }, { keepPage: true })}
                      aria-label={t('view', { name: c.displayName })}
                      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-green hover:bg-green-mint"
                    >
                      <IconEye className="h-5 w-5" />
                    </button>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <PurchasePill purchased={c.purchased} />
                    <TypePill type={c.customerType} />
                    <AgePill isNew={c.isNew} />
                  </div>
                  <p className="m-0 mt-2 flex justify-between gap-2 text-[13px]">
                    <span className="text-muted">
                      {t('ordersCount', { count: numText(c.orderCount) })}
                    </span>
                    <strong>{vndText(c.totalSpentVnd)}</strong>
                  </p>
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
        <CustomerDrawer
          customerId={quick}
          onClose={() => setParam({ quick: '' }, { keepPage: true })}
        />
      ) : null}
    </AdminShell>
  );
}

export default function CustomersPage() {
  return (
    <AuthGate realm="ADMIN">
      <Suspense>
        <CustomersScreen />
      </Suspense>
    </AuthGate>
  );
}
