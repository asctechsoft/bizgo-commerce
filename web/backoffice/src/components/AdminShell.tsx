'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type { Permission } from '@bizgo/shared';
import { useLive } from '@/lib/use-live';
import { AdminHeader } from './AdminHeader';
import { useBackoffice } from './AuthGate';
import { NavIcon, type NavIconName } from './NavIcons';
import { COLLAPSE_KEY } from './ShellSkeleton';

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
    // Set up what is sold: items, categories, prices, offers.
    key: 'catalog',
    items: [
      { key: 'products', icon: 'box', href: '/admin/catalog/products', needs: 'catalog:read:all' },
      {
        key: 'categories',
        icon: 'tag',
        href: '/admin/catalog/categories',
        needs: 'catalog:read:all',
      },
      {
        key: 'wholesalePricing',
        icon: 'percent',
        href: '/admin/wholesalePricing',
        needs: 'price:read:tier',
      },
      { key: 'promotions', icon: 'gift', href: '/admin/promotions', needs: 'discount:approve' },
    ],
  },
  {
    // Order flow: where orders come from, confirm/pack, hand over, after-sales.
    key: 'sales',
    items: [
      { key: 'channels', icon: 'store', href: '/admin/channels', needs: 'order:read:all' },
      {
        key: 'orders',
        icon: 'cart',
        href: '/admin/orders',
        needs: 'order:read:all',
        badge: 'pendingOrders',
      },
      { key: 'shipping', icon: 'truck', href: '/admin/shipping', needs: 'shipment:manage' },
      {
        key: 'factories',
        icon: 'factory',
        href: '/admin/factories',
        needs: 'order:assign-factory',
      },
      { key: 'support', icon: 'headset', href: '/admin/support', needs: 'support:handle' },
    ],
  },
  {
    key: 'customers',
    items: [
      { key: 'customers', icon: 'users', href: '/admin/customers', needs: 'pii:read' },
      { key: 'agents', icon: 'handshake', href: '/admin/agents', needs: 'wholesale:review' },
      { key: 'quotes', icon: 'file', href: '/admin/inquiries', needs: 'quote:approve' },
    ],
  },
  {
    key: 'finance',
    items: [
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
  const [collapsed, setCollapsed] = useState(false);

  // Remembered per browser; read after mount so server and client markup match.
  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(COLLAPSE_KEY) === '1');
    } catch {
      /* storage blocked: stay expanded */
    }
  }, []);
  function toggleNav() {
    setCollapsed((v) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, v ? '0' : '1');
      } catch {
        /* ignore */
      }
      return !v;
    });
  }

  const visible = (i: NavItem) => !i.needs || session.permissions.includes(i.needs);
  const isActive = (i: NavItem) =>
    !!i.href && (i.exact ? pathname === i.href : pathname.startsWith(i.href));
  const badgeOf = (i: NavItem) => (i.badge === 'pendingOrders' && pending ? pending : null);

  // The header names the screen being viewed with the same label as the left menu (longest href wins).
  const current = NAV.flatMap((g) => g.items)
    .filter(isActive)
    .sort((a, b) => (b.href?.length ?? 0) - (a.href?.length ?? 0))[0];
  const title =
    !current || current.key === 'dashboard' ? t('nav.group_overview') : t(`nav.${current.key}`);
  const icon: NavIconName = current?.icon ?? 'dashboard';

  return (
    <div
      className={`min-h-screen md:grid md:transition-[grid-template-columns] md:duration-300 md:ease-in-out ${collapsed ? 'md:grid-cols-[76px_1fr]' : 'md:grid-cols-[256px_1fr]'}`}
    >
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:bg-surface focus:p-2"
      >
        {t('common.skip')}
      </a>
      <aside
        data-no-print
        className="border-b border-line bg-green-deep text-white md:sticky md:top-0 md:flex md:h-screen md:flex-col md:overflow-hidden md:border-b-0 md:border-r"
      >
        {/* Logo and role label centred in the sidebar; the logo cross-fades into the icon when collapsed. */}
        <div className="flex flex-col items-center justify-center px-4 pb-2.5 pt-4 text-center md:mb-3 md:border-b md:border-[#ffffff26]">
          <span
            className={`relative block h-11 w-[128px] transition-[width] duration-300 ease-in-out ${collapsed ? 'md:w-11' : ''}`}
          >
            <Image
              src="/brand/logo-light.png"
              alt={t('brand.name')}
              width={800}
              height={276}
              priority
              className={`absolute inset-0 h-full w-full object-contain transition-opacity duration-300 ${collapsed ? 'md:opacity-0' : ''}`}
            />
            <Image
              src="/brand/icon-light.png"
              alt=""
              aria-hidden="true"
              width={192}
              height={192}
              className={`absolute inset-0 h-full w-full object-contain opacity-0 transition-opacity duration-300 ${collapsed ? 'md:opacity-100' : ''}`}
            />
          </span>
          <p
            className={`m-0 mt-1.5 max-h-5 overflow-hidden whitespace-nowrap text-[11px] font-bold uppercase tracking-[0.8px] text-[#bfe3c9] transition-[max-height,opacity,margin] duration-300 ease-in-out ${collapsed ? 'md:mt-0 md:max-h-0 md:opacity-0' : ''}`}
          >
            {t('nav.brandSub')}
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
                  className={`m-0 overflow-hidden whitespace-nowrap px-3 text-[11px] font-extrabold uppercase tracking-[0.6px] text-[#9fcfae] transition-[max-height,opacity,margin] duration-300 ease-in-out ${collapsed ? 'mb-0 max-h-0 opacity-0' : 'mb-1 max-h-5 opacity-100'}`}
                >
                  {t(`nav.group_${g.key}`)}
                </p>
                <ul aria-labelledby={`nav-g-${g.key}`} className="m-0 list-none p-0">
                  {g.items.map((i) => {
                    const active = isActive(i);
                    const badge = badgeOf(i);
                    const label = t(`nav.${i.key}`);
                    // Icon stays put; only the label folds away. Collapsed rail is 52px wide: 16px + 20px icon centres it.
                    const layout = `transition-[padding,background-color] duration-300 ease-in-out ${collapsed ? 'pl-4 pr-3' : 'px-3'}`;
                    const body = (
                      <>
                        <NavIcon name={i.icon} className="h-5 w-5 shrink-0" />
                        <span
                          className={`min-w-0 overflow-hidden truncate whitespace-nowrap transition-[max-width,opacity,margin] duration-300 ease-in-out ${collapsed ? 'ml-0 max-w-0 opacity-0' : 'ml-3 max-w-[180px] flex-1 opacity-100'}`}
                        >
                          {label}
                        </span>
                        {badge ? (
                          <span
                            aria-label={t('nav.pendingBadge', { n: badge })}
                            className={
                              collapsed
                                ? 'absolute right-2 top-2 h-2.5 w-2.5 rounded-full bg-danger ring-2 ring-green-deep'
                                : 'rounded-full bg-[#fbd5d1] px-2 py-0.5 text-[12px] font-extrabold text-danger'
                            }
                          >
                            {collapsed ? null : badge}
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
                            title={collapsed ? label : undefined}
                            aria-current={active ? 'page' : undefined}
                            className={`relative flex min-h-tap items-center rounded-control text-[14px] font-semibold ${layout} ${active ? 'bg-green-mint text-green' : 'text-white hover:bg-[#1b6b3c]'}`}
                          >
                            {body}
                          </Link>
                        ) : (
                          <span
                            aria-disabled="true"
                            title={t('nav.comingSoon')}
                            className={`relative flex min-h-tap cursor-not-allowed items-center rounded-control text-[14px] font-semibold text-[#8fbf9f] ${layout}`}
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
      <div id="content" className="min-w-0">
        <AdminHeader
          title={title}
          icon={icon}
          collapsed={collapsed}
          onToggleNav={toggleNav}
          pending={pending}
        />
        <div className="p-4 sm:p-6">{children}</div>
      </div>
    </div>
  );
}
