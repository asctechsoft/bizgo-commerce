'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { Permission } from '@bizgo/shared';
import type {
  AdminCategory,
  AdminOrderSummary,
  DashboardSales,
  DashboardTopProduct,
} from '@bizgo/contracts';
import { Badge, EmptyState, ErrorState, Skeleton } from '@bizgo/ui-web';
import { ActionError } from '@/components/ActionError';
import { AdminShell } from '@/components/AdminShell';
import { AuthGate, useBackoffice } from '@/components/AuthGate';
import { MixPanel, SalesPanel, TopProductsPanel } from '@/components/DashboardCharts';
import { errorKey } from '@/lib/api';
import { useLive } from '@/lib/use-live';

const vnd = new Intl.NumberFormat('vi-VN', {
  style: 'currency',
  currency: 'VND',
  maximumFractionDigits: 0,
});

/** Best-seller window; the sales window is user-selectable. */
const TOP_DAYS = 30;

interface Stats {
  draft: number;
  active: number;
  categories: number;
}

/** Stat card artwork lives in /public/dashboard (cropped from the approved UI mock). */
const CARD_BG = {
  draft: '/dashboard/card-draft.webp',
  active: '/dashboard/card-active.webp',
  groups: '/dashboard/card-groups.webp',
  orders: '/dashboard/card-orders.webp',
} as const;

const TEXT_TONE = {
  draft: 'text-green',
  active: 'text-green',
  groups: 'text-orange-deep',
  orders: 'text-[#2f4fd0]',
} as const;

function StatCard({
  bg,
  label,
  value,
  href,
}: {
  bg: keyof typeof CARD_BG;
  label: string;
  value: number | null | undefined;
  href?: string;
}) {
  const body = (
    <>
      <span
        className="absolute left-[26%] top-[15%] block max-w-[70%] truncate text-[clamp(11px,5.2cqw,14px)] font-bold text-ink"
        title={label}
      >
        {label}
      </span>
      <span
        className={`absolute left-[26%] top-[40%] block text-[clamp(24px,14cqw,38px)] font-extrabold leading-none ${TEXT_TONE[bg]}`}
      >
        {value === undefined ? (
          <Skeleton className="h-8 w-14" />
        ) : value === null ? (
          <span aria-label="—">–</span>
        ) : (
          value.toLocaleString('vi-VN')
        )}
      </span>
    </>
  );
  const cls =
    'relative block aspect-[2.68/1] overflow-hidden rounded-[18px] bg-[length:100%_100%] bg-no-repeat shadow-[0_8px_22px_#0f2d1c14] [container-type:inline-size]';
  const style = { backgroundImage: `url(${CARD_BG[bg]})` };
  return href ? (
    <Link
      href={href}
      style={style}
      className={`${cls} transition-transform hover:-translate-y-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-green`}
    >
      {body}
    </Link>
  ) : (
    <div style={style} className={cls}>
      {body}
    </div>
  );
}

const QUICK = [
  {
    key: 'products',
    needs: 'catalog:read:all',
    href: '/admin/catalog/products',
    icon: 'M21 8 12 3 3 8v8l9 5 9-5V8ZM3 8l9 5 9-5M12 13v8',
  },
  {
    key: 'orders',
    needs: 'order:read:all',
    href: '/admin/orders',
    icon: 'M6 3h12v18l-3-2-3 2-3-2-3 2V3ZM9 8h6M9 12h6',
  },
  {
    key: 'inventory',
    needs: 'inventory:read',
    href: '/admin/inventory',
    icon: 'M3 10 12 4l9 6v10H3V10ZM8 20v-6h8v6',
  },
  {
    key: 'support',
    needs: 'support:handle',
    href: '/admin/support',
    icon: 'M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v5H5a1 1 0 0 1-1-1v-4ZM20 14h-3v5h2a1 1 0 0 0 1-1v-4Z',
  },
  {
    key: 'inquiries',
    needs: 'quote:approve',
    href: '/admin/inquiries',
    icon: 'M3 6h18v12H3V6ZM3 7l9 6 9-6',
  },
  {
    key: 'content',
    needs: 'content:write',
    href: '/admin/content',
    icon: 'M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3V4ZM5 17a3 3 0 0 1 3-3h10',
  },
] as const satisfies readonly { key: string; needs: Permission; href: string; icon: string }[];

function Dashboard() {
  const t = useTranslations();
  const { api, session } = useBackoffice();
  const has = (p: Permission) => session.permissions.includes(p);
  const canCatalog = has('catalog:read:all');
  const canOrders = has('order:read:all');
  const canSales = canCatalog && canOrders;
  const quick = QUICK.filter((q) => has(q.needs));
  const [stats, setStats] = useState<Stats | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, setPending] = useState<number | null | undefined>(undefined);
  const [recent, setRecent] = useState<AdminOrderSummary[] | null>(null);
  const [ordersErr, setOrdersErr] = useState<unknown>(null);
  const [days, setDays] = useState(7);
  const [sales, setSales] = useState<DashboardSales | null>(null);
  const [salesErr, setSalesErr] = useState<unknown>(null);
  const [top, setTop] = useState<DashboardTopProduct[] | null>(null);
  const [topErr, setTopErr] = useState<unknown>(null);
  const [categories, setCategories] = useState<AdminCategory[] | null>(null);
  const [n, setN] = useState(0);
  useLive(() => setN((x) => x + 1));

  useEffect(() => {
    let alive = true;
    (async () => {
      // Only ask for what this role may read: the API would answer 403 and the card would show an error.
      const [draft, active, cats, pend, last, sal, tp] = await Promise.allSettled([
        canCatalog ? api.admin.products({ status: 'DRAFT', limit: 1 }) : Promise.resolve(null),
        canCatalog ? api.admin.products({ status: 'ACTIVE', limit: 1 }) : Promise.resolve(null),
        canCatalog ? api.admin.categories() : Promise.resolve(null),
        canOrders
          ? api.admin.orders.list({ status: 'PENDING_CONFIRMATION', limit: 1 })
          : Promise.resolve(null),
        canOrders ? api.admin.orders.list({ limit: 5 }) : Promise.resolve(null),
        canSales ? api.admin.dashboard.sales(days) : Promise.resolve(null),
        canSales ? api.admin.dashboard.topProducts(TOP_DAYS, 5) : Promise.resolve(null),
      ]);
      if (!alive) return;
      if (
        draft.status === 'fulfilled' &&
        active.status === 'fulfilled' &&
        cats.status === 'fulfilled'
      ) {
        setErr(null);
        setStats({
          draft: draft.value?.total ?? 0,
          active: active.value?.total ?? 0,
          categories: cats.value?.length ?? 0,
        });
      } else {
        const failed = [draft, active, cats].find((r) => r.status === 'rejected');
        setErr(t(errorKey(failed && 'reason' in failed ? failed.reason : null).key));
      }
      setCategories(cats.status === 'fulfilled' ? (cats.value ?? []) : []);
      if (sal.status === 'fulfilled') {
        setSalesErr(null);
        setSales(sal.value);
      } else {
        setSalesErr(sal.reason);
      }
      if (tp.status === 'fulfilled') {
        setTopErr(null);
        setTop(tp.value);
      } else {
        setTopErr(tp.reason);
      }
      setPending(pend.status === 'fulfilled' ? (pend.value?.total ?? null) : null);
      if (last.status === 'fulfilled') {
        setOrdersErr(null);
        setRecent(last.value?.items ?? []);
      } else {
        setRecent([]);
        setOrdersErr(last.reason);
      }
    })();
    return () => {
      alive = false;
    };
  }, [api, t, n, days, canCatalog, canOrders, canSales]);

  return (
    <AdminShell>
      <h1 className="m-0 text-2xl font-extrabold">{t('dashboard.title')}</h1>

      <section
        aria-label={t('dashboard.title')}
        className="relative mt-4 overflow-hidden rounded-[22px] border border-[#d6efde] bg-green-mint bg-[url('/dashboard/hero.webp')] bg-[length:auto_100%] bg-right bg-no-repeat"
      >
        <div className="max-w-[64%] px-5 py-6 sm:max-w-[58%] sm:px-8 sm:py-9">
          <h2 className="m-0 text-[22px] font-extrabold leading-tight text-ink sm:text-[30px]">
            {t('dashboard.heroTitle', { name: session.user.displayName })}{' '}
            <span aria-hidden="true">👋</span>
          </h2>
          <p className="mb-0 mt-2 text-[13px] leading-relaxed text-ink sm:text-[15px]">
            {t('dashboard.heroLine1')}
            <br className="hidden sm:inline" /> {t('dashboard.heroLine2')}
          </p>
          <p className="m-0 mt-2 text-xs text-muted">
            {t('dashboard.roles', { roles: session.user.roles.join(', ') })}
          </p>
        </div>
      </section>

      {!canCatalog && !canOrders ? null : err ? (
        <div className="mt-6">
          <ErrorState title={t('errors.title')} description={err} />
        </div>
      ) : (
        <div className="mt-5 grid gap-3 sm:grid-cols-2 min-[1280px]:grid-cols-4">
          {canCatalog ? (
            <>
              <StatCard
                bg="draft"
                label={t('dashboard.draftProducts')}
                value={stats?.draft}
                href="/admin/catalog/products"
              />
              <StatCard
                bg="active"
                label={t('dashboard.activeProducts')}
                value={stats?.active}
                href="/admin/catalog/products"
              />
              <StatCard bg="groups" label={t('dashboard.categories')} value={stats?.categories} />
            </>
          ) : null}
          {canOrders ? (
            <StatCard
              bg="orders"
              label={t('dashboard.pendingOrders')}
              value={pending}
              href="/admin/orders"
            />
          ) : null}
        </div>
      )}

      <div className="mt-4 grid items-start gap-4 md:grid-cols-2 min-[1280px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,0.85fr)]">
        {canSales ? (
          <SalesPanel
            sales={sales}
            error={salesErr}
            days={days}
            onDays={(d) => {
              setSales(null);
              setDays(d);
            }}
            onRetry={() => setN((x) => x + 1)}
          />
        ) : null}
        {canCatalog ? <MixPanel categories={categories} /> : null}
        {quick.length > 0 ? (
          <section
            aria-labelledby="quick-actions"
            className="min-w-0 rounded-card border border-line bg-surface p-4"
          >
            <h2 id="quick-actions" className="m-0 mb-3 text-base font-extrabold">
              {t('dashboard.quickActions')}
            </h2>
            <ul className="m-0 grid list-none grid-cols-2 gap-2.5 p-0">
              {quick.map((q) => (
                <li key={q.key}>
                  <Link
                    href={q.href}
                    className="flex min-h-[92px] flex-col items-center justify-center gap-2 rounded-[14px] border border-[#d6efde] bg-green-mint px-2 py-3 text-center text-[13px] font-bold text-ink transition-colors hover:bg-[#dcf2e3] focus-visible:outline focus-visible:outline-2 focus-visible:outline-green"
                  >
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      width="26"
                      height="26"
                      fill="none"
                      stroke="#176a3a"
                      strokeWidth="1.9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d={q.icon} />
                    </svg>
                    {t(`nav.${q.key}`)}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        {canOrders ? (
          <section
            aria-labelledby="recent-orders"
            className="min-w-0 rounded-card border border-line bg-surface p-4"
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 id="recent-orders" className="m-0 text-base font-extrabold">
                {t('dashboard.recentOrders')}
              </h2>
              <Link
                href="/admin/orders"
                className="text-[13px] font-bold text-green hover:underline"
              >
                {t('dashboard.viewAll')} →
              </Link>
            </div>
            {ordersErr ? (
              <ActionError error={ordersErr} onRetry={() => setN((x) => x + 1)} />
            ) : recent === null ? (
              <Skeleton className="h-40" />
            ) : recent.length === 0 ? (
              <EmptyState title={t('orders.empty')} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] border-collapse text-left text-[13px]">
                  <caption className="sr-only">{t('dashboard.recentOrders')}</caption>
                  <thead className="bg-green-soft text-muted">
                    <tr>
                      {['colNumber', 'colStatus', 'colTotal', 'colDate'].map((c) => (
                        <th key={c} scope="col" className="px-3 py-2.5 font-semibold">
                          {t(`orders.${c}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {recent.map((o) => (
                      <tr key={o.id} className="border-t border-line">
                        <td className="px-3 py-2.5 font-semibold">
                          <Link
                            href={`/admin/orders/${o.id}`}
                            className="text-green hover:underline"
                          >
                            {o.orderNumber}
                          </Link>{' '}
                          {o.isTest ? <Badge tone="orange">{t('orders.test')}</Badge> : null}
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge tone="green">{t(`orders.statusLabels.${o.status}`)}</Badge>
                        </td>
                        <td className="px-3 py-2.5 font-semibold">{vnd.format(o.totalVnd)}</td>
                        <td className="px-3 py-2.5 text-muted">
                          {new Date(o.createdAt).toLocaleString('vi-VN')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ) : null}
        {canSales ? (
          <TopProductsPanel
            items={top}
            error={topErr}
            days={TOP_DAYS}
            onRetry={() => setN((x) => x + 1)}
          />
        ) : null}
      </div>
    </AdminShell>
  );
}

export default function AdminPage() {
  return (
    <AuthGate realm="ADMIN">
      <Dashboard />
    </AuthGate>
  );
}
