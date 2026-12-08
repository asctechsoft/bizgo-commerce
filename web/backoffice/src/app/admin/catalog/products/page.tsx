'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type { AdminCategory, AdminProduct, AdminProductSummary, Page } from '@bizgo/contracts';
import { Button, EmptyState, ErrorState, Skeleton, cx } from '@bizgo/ui-web';
import { AdminShell } from '@/components/AdminShell';
import { AuthGate } from '@/components/AuthGate';
import { ProductDrawer } from '@/components/ProductDrawer';
import {
  IconBox,
  IconEye,
  IconSearch,
  IconWarn,
  MediaTruthBadge,
  StatusPill,
  Thumb,
  referenceCode,
} from '@/components/ProductBits';
import { useBackoffice } from '@/components/AuthGate';
import { dateTimeText, numText, priceRangeText } from '@/lib/format';
import { errorKey } from '@/lib/api';
import { useLiveSearch } from '@/lib/use-live-search';
import { Select } from '@/components/Select';

const PAGE_SIZES = [10, 20, 50] as const;
const STATUSES = ['DRAFT', 'UNDER_REVIEW', 'ACTIVE', 'PAUSED', 'ARCHIVED'] as const;
const SORTS = ['source_index', 'updated', 'name', '-name', 'newest'] as const;
const SORT_KEY: Record<(typeof SORTS)[number], string> = {
  source_index: 'sortSource',
  updated: 'sortUpdated',
  name: 'sortName',
  '-name': 'sortNameDesc',
  newest: 'sortNewest',
};

function StatCard({
  tone,
  icon,
  label,
  value,
  hint,
}: {
  tone: 'green' | 'orange' | 'red';
  icon: ReactNode;
  label: string;
  value: number | null;
  hint: string;
}) {
  const tones = {
    green: 'border-[#cfe9d6] bg-gradient-to-br from-[#e6f6ea] to-[#f4fbf6] text-green',
    orange: 'border-[#f6dcc3] bg-gradient-to-br from-[#fff0e0] to-[#fff9f2] text-orange-deep',
    red: 'border-[#f3cfcb] bg-gradient-to-br from-[#fde9e7] to-[#fff6f5] text-danger',
  } as const;
  return (
    <div
      className={cx(
        'flex min-w-0 items-center gap-4 rounded-card border p-4 shadow-card',
        tones[tone],
      )}
    >
      <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-surface/70">
        {icon}
      </span>
      <div className="min-w-0">
        <p className="m-0 text-[15px] font-extrabold text-ink">{label}</p>
        <p className="m-0 text-[32px] font-extrabold leading-tight">
          {value === null ? '—' : numText(value)}
        </p>
        <p className="m-0 text-[12px] text-muted">{hint}</p>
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

function ProductsScreen() {
  const t = useTranslations('products');
  const te = useTranslations();
  const { api } = useBackoffice();
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();

  const status = sp.get('status') ?? '';
  const category = sp.get('category') ?? '';
  const search = sp.get('search') ?? '';
  const sortRaw = sp.get('sort') ?? 'source_index';
  const sort = (SORTS as readonly string[]).includes(sortRaw) ? sortRaw : 'source_index';
  const limitRaw = Number(sp.get('limit'));
  const limit = (PAGE_SIZES as readonly number[]).includes(limitRaw) ? limitRaw : 20;
  const page = Math.max(1, Number(sp.get('page')) || 1);
  const quick = sp.get('quick');

  const [cats, setCats] = useState<AdminCategory[]>([]);
  const [summary, setSummary] = useState<AdminProductSummary | null>(null);
  const [data, setData] = useState<Page<AdminProduct> | null>(null);
  const [error, setError] = useState<{ text: string; requestId?: string } | null>(null);
  const [reload, setReload] = useState(0);
  const {
    text: searchText,
    setText: setSearchText,
    submit: submitSearch,
  } = useLiveSearch(search, (value) => setParam({ search: value }));

  useEffect(() => {
    api.admin.categories().then(setCats, () => undefined);
  }, [api]);

  useEffect(() => {
    api.admin.productSummary().then(setSummary, () => setSummary(null));
  }, [api, reload]);

  useEffect(() => {
    let alive = true;
    setError(null);
    api.admin
      .products({
        status: status || undefined,
        category: category || undefined,
        search: search || undefined,
        sort: sort === 'source_index' ? undefined : sort,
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
  }, [api, status, category, search, sort, page, limit, reload, te]);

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
  const control =
    'min-h-tap w-full rounded-control border border-line bg-surface px-3 text-[14px] focus:border-green';
  const seed = quick ? data?.items.find((p) => p.id === quick) : undefined;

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
      <div className="admin-head mt-2 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="m-0 text-[34px] font-extrabold leading-tight max-sm:text-[26px]">
            {t('title')}
          </h1>
          <p className="mt-1 max-w-2xl text-[14px] text-muted">{t('subtitle')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/admin/catalog/categories"
            className="inline-flex min-h-tap items-center rounded-control border border-green bg-surface px-4 text-[13px] font-bold text-green hover:bg-green-mint"
          >
            {t('manageCategories')}
          </Link>
          <Link
            href="/admin/catalog/products/new"
            className="inline-flex min-h-tap items-center rounded-control bg-green px-4 text-[13px] font-bold text-white hover:bg-green-deep"
          >
            + {t('addProduct')}
          </Link>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
        <StatCard
          tone="green"
          icon={<IconBox className="h-8 w-8" />}
          label={t('statTotal')}
          value={summary?.total ?? null}
          hint={t('statTotalHint')}
        />
        <StatCard
          tone="orange"
          icon={<IconWarn className="h-8 w-8" />}
          label={t('statDraft')}
          value={summary?.draft ?? null}
          hint={t('statDraftHint')}
        />
        <StatCard
          tone="red"
          icon={<IconBox className="h-8 w-8" />}
          label={t('statOut')}
          value={summary?.outOfStock ?? null}
          hint={t('statOutHint')}
        />
      </div>

      <form
        role="search"
        className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 min-[1280px]:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          submitSearch();
        }}
      >
        <div className="sm:col-span-2 min-[1280px]:col-span-1">
          <label htmlFor="f-search" className="mb-1 block text-[12px] font-semibold text-muted">
            {t('search')}
          </label>
          <div className="relative">
            <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" />
            <input
              id="f-search"
              type="search"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder={t('searchPlaceholder')}
              maxLength={100}
              className={cx(control, 'pl-10')}
            />
          </div>
        </div>
        <div>
          <label htmlFor="f-cat" className="mb-1 block text-[12px] font-semibold text-muted">
            {t('category')}
          </label>
          <Select
            id="f-cat"
            icon="tag"
            value={category}
            onChange={(e) => setParam({ category: e.target.value })}
            className={control}
          >
            <option value="">{t('allCategories')}</option>
            {cats.map((c) => (
              <option key={c.id} value={c.slug} data-count={`(${c.productCount})`}>
                {c.displayName}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <label htmlFor="f-status" className="mb-1 block text-[12px] font-semibold text-muted">
            {t('status')}
          </label>
          <Select
            id="f-status"
            value={status}
            onChange={(e) => setParam({ status: e.target.value })}
            className={control}
          >
            <option value="">{t('allStatuses')}</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {te(`status.${s}`)}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <label htmlFor="f-sort" className="mb-1 block text-[12px] font-semibold text-muted">
            {t('sort')}
          </label>
          <Select
            id="f-sort"
            value={sort}
            onChange={(e) =>
              setParam({ sort: e.target.value === 'source_index' ? '' : e.target.value })
            }
            className={control}
          >
            {SORTS.map((s) => (
              <option key={s} value={s}>
                {t(SORT_KEY[s])}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex items-end">
          <Button type="submit" className="w-full">
            {t('search')}
          </Button>
        </div>
      </form>

      <div className="mt-5" aria-live="polite">
        {error ? (
          <ErrorState
            title={te('errors.title')}
            description={error.text}
            {...(error.requestId ? { requestId: error.requestId } : {})}
            action={<Button onClick={() => setReload((n) => n + 1)}>{te('common.retry')}</Button>}
          />
        ) : !data ? (
          <div aria-busy="true" className="space-y-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton key={i} className="h-16" />
            ))}
          </div>
        ) : data.items.length === 0 ? (
          <EmptyState title={t('empty')} />
        ) : (
          <>
            {/* md and up: table */}
            <div className="hidden overflow-x-auto rounded-card border border-line bg-surface shadow-card md:block">
              <table className="w-full min-w-[900px] border-collapse text-left text-[13px]">
                <caption className="sr-only">{t('title')}</caption>
                <thead className="bg-green-soft text-[13px] text-ink">
                  <tr>
                    <th scope="col" className="px-3 py-3">
                      {t('colImage')}
                    </th>
                    <th scope="col" className="px-3 py-3">
                      {t('colCode')}
                    </th>
                    <th scope="col" className="px-3 py-3">
                      {t('colName')}
                    </th>
                    <th scope="col" className="px-3 py-3">
                      {t('colCategory')}
                    </th>
                    <th scope="col" className="px-3 py-3 text-right">
                      {t('colPrice')}
                    </th>
                    <th scope="col" className="px-3 py-3 text-right">
                      {t('colStock')}
                    </th>
                    <th scope="col" className="px-3 py-3">
                      {t('colStatus')}
                    </th>
                    <th scope="col" className="px-3 py-3">
                      {t('colUpdated')}
                    </th>
                    <th scope="col" className="px-3 py-3 text-center">
                      {t('colActions')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((p) => {
                    const price = priceRangeText(p.priceFromVnd, p.priceToVnd);
                    return (
                      <tr
                        key={p.id}
                        className="border-t border-line align-middle hover:bg-green-soft/60"
                      >
                        <td className="px-3 py-2.5">
                          <Thumb media={p.media[0]} alt="" className="h-14 w-14" />
                        </td>
                        <td className="px-3 py-2.5 font-bold text-green">
                          {referenceCode(p.sourceIndex)}
                        </td>
                        <td className="max-w-[240px] px-3 py-2.5">
                          <Link
                            href={`/admin/catalog/products/${p.id}`}
                            className="line-clamp-2 break-words font-semibold hover:text-green hover:underline"
                          >
                            {p.displayName}
                          </Link>
                          <MediaTruthBadge media={p.media[0]} />
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="inline-block rounded-full bg-green-soft px-3 py-1 text-[12px] font-semibold">
                            {p.category.displayName}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">
                          {price ?? <span className="font-normal text-muted">{t('noPrice')}</span>}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          {p.variantCount === 0 ? (
                            <span className="text-muted" title={t('noVariants')}>
                              —
                            </span>
                          ) : (
                            numText(p.availableQty)
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <StatusPill status={p.status} />
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-muted">
                          {dateTimeText(p.updatedAt)}
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => setParam({ quick: p.id }, { keepPage: true })}
                            aria-label={t('quickView', { name: p.displayName })}
                            title={t('quickViewShort')}
                            className="inline-flex h-11 w-11 items-center justify-center rounded-full text-green hover:bg-green-mint"
                          >
                            <IconEye className="h-5 w-5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* below md: cards */}
            <ul className="m-0 grid list-none grid-cols-1 gap-3 p-0 md:hidden">
              {data.items.map((p) => {
                const price = priceRangeText(p.priceFromVnd, p.priceToVnd);
                return (
                  <li
                    key={p.id}
                    className="rounded-card border border-line bg-surface p-3 shadow-card"
                  >
                    <div className="flex gap-3">
                      <Thumb media={p.media[0]} alt="" className="h-20 w-20" />
                      <div className="min-w-0 flex-1">
                        <p className="m-0 text-[12px] font-bold text-green">
                          {referenceCode(p.sourceIndex)}
                        </p>
                        <Link
                          href={`/admin/catalog/products/${p.id}`}
                          className="block break-words text-[15px] font-bold leading-snug hover:text-green"
                        >
                          {p.displayName}
                        </Link>
                        <p className="m-0 mt-0.5 text-[12px] text-muted">
                          {p.category.displayName}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setParam({ quick: p.id }, { keepPage: true })}
                        aria-label={t('quickView', { name: p.displayName })}
                        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-green hover:bg-green-mint"
                      >
                        <IconEye className="h-5 w-5" />
                      </button>
                    </div>
                    <dl className="m-0 mt-3 grid grid-cols-3 gap-2 text-[12px]">
                      <div className="min-w-0">
                        <dt className="text-muted">{t('colPrice')}</dt>
                        <dd className="m-0 break-words font-bold">{price ?? t('noPrice')}</dd>
                      </div>
                      <div>
                        <dt className="text-muted">{t('colStock')}</dt>
                        <dd className="m-0 font-bold">
                          {p.variantCount === 0 ? '—' : numText(p.availableQty)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted">{t('colStatus')}</dt>
                        <dd className="m-0 mt-0.5">
                          <StatusPill status={p.status} />
                        </dd>
                      </div>
                    </dl>
                  </li>
                );
              })}
            </ul>

            <div className="mt-4 flex flex-col items-center gap-3 min-[1200px]:flex-row min-[1200px]:justify-between">
              <label className="flex items-center gap-2 text-[13px] text-muted">
                {t('pageSize')}
                <Select
                  fit
                  value={limit}
                  onChange={(e) =>
                    setParam({ limit: e.target.value === '20' ? '' : e.target.value })
                  }
                  className="min-h-tap rounded-control border border-line bg-surface px-2 text-[13px] text-ink"
                >
                  {PAGE_SIZES.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </Select>
                {t('perPage')}
              </label>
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
                  {pageList(page, pages).map((n, i) =>
                    n === '…' ? (
                      <span key={`e${i}`} aria-hidden="true" className="px-1 text-muted">
                        …
                      </span>
                    ) : (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setParam({ page: String(n) })}
                        aria-current={n === page ? 'page' : undefined}
                        aria-label={te('common.page', { page: n, pages })}
                        className={cx(
                          'h-11 min-w-11 rounded-control border px-3 text-[13px] font-bold',
                          n === page
                            ? 'border-green bg-green text-white'
                            : 'border-line bg-surface hover:bg-green-mint',
                        )}
                      >
                        {n}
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
              <p className="m-0 text-[13px] text-muted">{t('total', { count: data.total })}</p>
            </div>
          </>
        )}
      </div>

      {quick ? (
        <ProductDrawer
          productId={quick}
          seed={seed}
          onClose={() => setParam({ quick: '' }, { keepPage: true })}
        />
      ) : null}
    </AdminShell>
  );
}

export default function ProductsPage() {
  return (
    <AuthGate realm="ADMIN">
      <Suspense>
        <ProductsScreen />
      </Suspense>
    </AuthGate>
  );
}
