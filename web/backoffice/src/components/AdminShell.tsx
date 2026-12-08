'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type { Permission } from '@bizgo/shared';
import { useLive } from '@/lib/use-live';
import { AvatarMenu } from './AvatarMenu';
import { useBackoffice } from './AuthGate';
import { NavIcon, type NavIconName } from './NavIcons';

interface NavItem {
  key: string;
  icon: NavIconName;
  /** Missing href = the screen is not built yet: shown dimmed with a "Sắp có" tag, never a dead link. */
  href?: string;
  exact?: boolean;
  badge?: 'pendingOrders';
  /** Shown only when the session holds this permission (the API enforces it; this avoids a screen that would answer 403). */
  needs?: Permission;
}
interface NavGroup {
  key: string;
  items: NavItem[];
}

const NAV: NavGroup[] = [
  {
    key: 'overview',
    items: [{ key: 'dashboard', icon: 'dashboard', href: '/admin', exact: true }],
  },
  {
    key: 'sales',
    items: [
      { key: 'products', icon: 'box', href: '/admin/catalog/products', needs: 'catalog:read:all' },
      {
        key: 'categories',
        icon: 'tag',
        href: '/admin/catalog/categories',
        needs: 'catalog:read:all',
      },
      {
        key: 'orders',
        icon: 'cart',
        href: '/admin/orders',
        needs: 'order:read:all',
        badge: 'pendingOrders',
      },
      { key: 'shipping', icon: 'truck', href: '/admin/shipping', needs: 'shipment:manage' },
      { key: 'promotions', icon: 'gift', href: '/admin/promotions', needs: 'discount:approve' },
      {
        key: 'wholesalePricing',
        icon: 'percent',
        href: '/admin/wholesalePricing',
        needs: 'price:read:tier',
      },
      { key: 'channels', icon: 'store', href: '/admin/channels', needs: 'order:read:all' },
    ],
  },
  {
    key: 'customers',
    items: [
      { key: 'customers', icon: 'users', href: '/admin/customers', needs: 'pii:read' },
      { key: 'agents', icon: 'handshake', href: '/admin/agents', needs: 'wholesale:review' },
      { key: 'quotes', icon: 'file', href: '/admin/inquiries', needs: 'quote:approve' },
      { key: 'support', icon: 'headset', href: '/admin/support', needs: 'support:handle' },
    ],
  },
  {
    key: 'finance',
    items: [
      {
        key: 'payments',
        icon: 'wallet',
        href: '/admin/payments',
        needs: 'payment:verify-transfer',
      },
      { key: 'revenue', icon: 'chart', href: '/admin/revenue', needs: 'order:read:all' },
      { key: 'reports', icon: 'bars', href: '/admin/reports', needs: 'order:read:all' },
    ],
  },
  {
    key: 'system',
    items: [
      { key: 'accounts', icon: 'shield', href: '/admin/accounts', needs: 'user:manage' },
      { key: 'settings', icon: 'gear', href: '/admin/settings', needs: 'settings:write' },
    ],
  },
];

/** Orders waiting for staff to confirm. Hidden when the role may not read orders or the call fails. */
function usePendingOrders(): number | null {
  const { api } = useBackoffice();
  const pathname = usePathname();
  const [n, setN] = useState<number | null>(null);
  const [tick, setTick] = useState(0);
  useLive(() => setTick((x) => x + 1));
  useEffect(() => {
    let alive = true;
    api.admin.orders.summary().then(
      (s) => alive && setN(s.pending),
      () => alive && setN(null),
    );
    return () => {
      alive = false;
    };
  }, [api, pathname, tick]);
  return n;
}

export function AdminShell({ children }: { children: ReactNode }) {
  const t = useTranslations();
  const pathname = usePathname();
  const { session } = useBackoffice();
  const pending = usePendingOrders();

  const visible = (i: NavItem) => !i.needs || session.permissions.includes(i.needs);
  const isActive = (i: NavItem) =>
    !!i.href && (i.exact ? pathname === i.href : pathname.startsWith(i.href));
  const badgeOf = (i: NavItem) => (i.badge === 'pendingOrders' && pending ? pending : null);

  return (
    <div className="min-h-screen md:grid md:grid-cols-[256px_1fr]">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:bg-surface focus:p-2"
      >
        {t('common.skip')}
      </a>
      <aside className="border-b border-line bg-green-deep text-white md:sticky md:top-0 md:flex md:h-screen md:flex-col md:border-b-0 md:border-r">
        <div className="flex items-center justify-between gap-3 px-4 py-3 md:block md:py-5">
          <p className="m-0 text-[15px] font-extrabold">{t('brand.admin')}</p>
          <p className="m-0 hidden text-xs text-[#bfe3c9] md:mt-1 md:block">
            {session.user.displayName}
          </p>
        </div>

        {/* phones/tablets: one scrolling row with the screens that exist */}
        <nav aria-label={t('nav.aria')} className="flex gap-1 overflow-x-auto px-2 pb-2 md:hidden">
          {NAV.flatMap((g) => g.items)
            .filter((i) => i.href && visible(i))
            .map((i) => {
              const active = isActive(i);
              const badge = badgeOf(i);
              return (
                <Link
                  key={i.key}
                  href={i.href as string}
                  aria-current={active ? 'page' : undefined}
                  className={`flex min-h-tap items-center gap-2 whitespace-nowrap rounded-control px-3 text-[13px] font-semibold ${active ? 'bg-green-mint text-green' : 'text-white hover:bg-[#1b6b3c]'}`}
                >
                  {t(`nav.${i.key}`)}
                  {badge ? (
                    <span className="rounded-full bg-[#fbd5d1] px-1.5 text-[11px] font-bold text-danger">
                      {badge}
                    </span>
                  ) : null}
                </Link>
              );
            })}
        </nav>

        {/* desktop: grouped menu */}
        <nav
          aria-label={t('nav.aria')}
          className="nav-scroll hidden min-h-0 flex-1 overflow-y-auto px-3 pb-3 md:block"
        >
          {NAV.map((g) => ({ ...g, items: g.items.filter(visible) }))
            .filter((g) => g.items.length > 0)
            .map((g, gi) => (
              <div
                key={g.key}
                className={gi === 0 ? 'pt-1' : 'mt-3 border-t border-[#ffffff26] pt-3'}
              >
                <p
                  id={`nav-g-${g.key}`}
                  className="m-0 mb-1 px-3 text-[11px] font-extrabold uppercase tracking-[0.6px] text-[#9fcfae]"
                >
                  {t(`nav.group_${g.key}`)}
                </p>
                <ul aria-labelledby={`nav-g-${g.key}`} className="m-0 list-none p-0">
                  {g.items.map((i) => {
                    const active = isActive(i);
                    const badge = badgeOf(i);
                    const body = (
                      <>
                        <NavIcon name={i.icon} className="h-5 w-5 shrink-0" />
                        <span className="min-w-0 flex-1 truncate">{t(`nav.${i.key}`)}</span>
                        {badge ? (
                          <span
                            aria-label={t('nav.pendingBadge', { n: badge })}
                            className="rounded-full bg-[#fbd5d1] px-2 py-0.5 text-[12px] font-extrabold text-danger"
                          >
                            {badge}
                          </span>
                        ) : null}
                        {!i.href ? <span className="sr-only">({t('nav.comingSoon')})</span> : null}
                      </>
                    );
                    return (
                      <li key={i.key}>
                        {i.href ? (
                          <Link
                            href={i.href}
                            aria-current={active ? 'page' : undefined}
                            className={`flex min-h-tap items-center gap-3 rounded-control px-3 text-[14px] font-semibold ${active ? 'bg-green-mint text-green' : 'text-white hover:bg-[#1b6b3c]'}`}
                          >
                            {body}
                          </Link>
                        ) : (
                          <span
                            aria-disabled="true"
                            title={t('nav.comingSoon')}
                            className="flex min-h-tap cursor-not-allowed items-center gap-3 rounded-control px-3 text-[14px] font-semibold text-[#8fbf9f]"
                          >
                            {body}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
        </nav>
      </aside>
      <div id="content" className="relative min-w-0 p-4 sm:p-6">
        {/* Sits on the page-title row (same top padding as the content), out of the normal flow. */}
        <div className="absolute right-4 top-4 z-30 sm:right-6 sm:top-6">
          <AvatarMenu />
        </div>
        {children}
      </div>
    </div>
  );
}
