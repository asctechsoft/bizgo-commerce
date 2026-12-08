'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { AvatarMenu } from './AvatarMenu';
import { useBackoffice } from './AuthGate';
import { NavIcon, type NavIconName } from './NavIcons';

/** Closes a popup on outside click or Escape; returns the ref to put on its wrapper. */
function usePopup(open: boolean, close: () => void) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent | TouchEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('touchstart', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('touchstart', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close]);
  return root;
}

const svg = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  focusable: false,
};

const ICON_BTN =
  'relative grid h-10 w-10 shrink-0 place-items-center rounded-full text-ink hover:bg-green-mint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus';

/** Searches one list at a time; each target only appears when the role may open that screen. */
function HeaderSearch() {
  const t = useTranslations('nav');
  const router = useRouter();
  const { session } = useBackoffice();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const root = usePopup(open, () => setOpen(false));
  const targets = [
    { key: 'products', href: '/admin/catalog/products', needs: 'catalog:read:all' },
    { key: 'orders', href: '/admin/orders', needs: 'order:read:all' },
    { key: 'customers', href: '/admin/customers', needs: 'pii:read' },
  ].filter((x) => session.permissions.includes(x.needs as never));
  const term = q.trim();

  function go(href: string) {
    setOpen(false);
    router.push(`${href}?search=${encodeURIComponent(term)}`);
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    const first = targets[0];
    if (term && first) go(first.href);
  }

  if (targets.length === 0) return <div className="flex-1" />;
  return (
    <div ref={root} className="relative hidden min-w-0 max-w-[560px] flex-1 md:ml-auto md:block">
      <form role="search" onSubmit={submit}>
        <label htmlFor="hdr-search" className="sr-only">
          {t('search')}
        </label>
        <svg
          {...svg}
          className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ink"
        >
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <input
          id="hdr-search"
          type="search"
          value={q}
          maxLength={100}
          autoComplete="off"
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          placeholder={t('searchPlaceholder')}
          className="min-h-[44px] w-full rounded-full border border-line bg-surface pl-12 pr-4 text-[14px] shadow-card focus:border-green focus:outline-none"
        />
      </form>
      {open && term ? (
        <ul
          role="listbox"
          aria-label={t('search')}
          className="absolute left-0 right-0 top-[calc(100%+8px)] z-40 m-0 list-none rounded-card border border-line bg-surface p-2 shadow-card"
        >
          {targets.map((x) => (
            <li key={x.key}>
              <button
                type="button"
                role="option"
                aria-selected="false"
                onClick={() => go(x.href)}
                className="flex min-h-tap w-full items-center gap-3 rounded-control px-3 text-left text-[14px] font-semibold hover:bg-green-mint"
              >
                <span className="min-w-0 flex-1 truncate">
                  {t(`searchIn_${x.key}`, { q: term })}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Real notifications only: today that is the number of orders waiting for confirmation. */
function HeaderBell({ pending }: { pending: number | null }) {
  const t = useTranslations('nav');
  const [open, setOpen] = useState(false);
  const root = usePopup(open, () => setOpen(false));
  const has = !!pending && pending > 0;
  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={
          has ? `${t('notifications')}: ${t('pendingBadge', { n: pending })}` : t('notifications')
        }
        onClick={() => setOpen((v) => !v)}
        className={ICON_BTN}
      >
        <svg {...svg} className="h-6 w-6">
          <path d="M6 9a6 6 0 1 1 12 0c0 5 2 6 2 6H4s2-1 2-6ZM10 19a2 2 0 0 0 4 0" />
        </svg>
        {has ? (
          <span
            aria-hidden="true"
            className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full bg-danger ring-2 ring-surface"
          />
        ) : null}
      </button>
      {open ? (
        <div className="absolute right-0 top-[calc(100%+8px)] z-40 w-[280px] rounded-card border border-line bg-surface p-2 shadow-card">
          <p className="m-0 px-3 pb-1 pt-2 text-[14px] font-extrabold">{t('notifications')}</p>
          {has ? (
            <Link
              href="/admin/orders?tab=pending"
              onClick={() => setOpen(false)}
              className="flex min-h-tap items-center rounded-control px-3 text-[14px] font-semibold hover:bg-green-mint"
            >
              {t('pendingBadge', { n: pending })}
            </Link>
          ) : (
            <p className="m-0 px-3 pb-2 text-[13px] text-muted">{t('noNotifications')}</p>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** There is no help centre yet: say so instead of linking to nothing. */
function HeaderHelp() {
  const t = useTranslations('nav');
  const [open, setOpen] = useState(false);
  const root = usePopup(open, () => setOpen(false));
  return (
    <div ref={root} className="relative hidden sm:block">
      <button
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={t('help')}
        onClick={() => setOpen((v) => !v)}
        className={ICON_BTN}
      >
        <svg {...svg} className="h-6 w-6">
          <circle cx="12" cy="12" r="9" />
          <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17h.01" />
        </svg>
      </button>
      {open ? (
        <div className="absolute right-0 top-[calc(100%+8px)] z-40 w-[280px] rounded-card border border-line bg-surface p-3 shadow-card">
          <p className="m-0 text-[14px] font-extrabold">{t('help')}</p>
          <p className="m-0 mt-1 text-[13px] text-muted">{t('helpText')}</p>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Top bar of every back-office screen: menu toggle, the name of the section being viewed (the same label as in
 * the left menu), search, notifications, help and the account menu.
 */
export function AdminHeader({
  title,
  icon,
  collapsed,
  onToggleNav,
  pending,
}: {
  title: string;
  icon: NavIconName;
  collapsed: boolean;
  onToggleNav: () => void;
  pending: number | null;
}): ReactNode {
  const t = useTranslations('nav');
  return (
    <header
      data-no-print
      className="sticky top-0 z-30 flex min-h-[72px] items-center gap-3 border-b border-line bg-surface px-4 py-2 shadow-card sm:px-6"
    >
      <button
        type="button"
        onClick={onToggleNav}
        aria-label={t('toggleMenu')}
        aria-expanded={!collapsed}
        className="hidden h-11 w-11 shrink-0 place-items-center rounded-control bg-green-soft text-ink transition duration-200 hover:bg-green-mint active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus md:grid"
      >
        {/* Three bars: the top and bottom ones shorten while the menu is folded, and slide back when it opens. */}
        <svg {...svg} className="h-6 w-6">
          <path
            d="M4 7h16"
            className={`origin-[4px_7px] transition-transform duration-300 ease-in-out ${collapsed ? 'scale-x-[0.55]' : ''}`}
          />
          <path d="M4 12h16" />
          <path
            d="M4 17h16"
            className={`origin-[4px_17px] transition-transform duration-300 ease-in-out ${collapsed ? 'scale-x-[0.55]' : ''}`}
          />
        </svg>
      </button>
      <span aria-hidden="true" className="hidden h-8 w-px bg-line md:block" />
      <p className="m-0 flex min-w-0 items-center gap-2.5 text-[22px] font-extrabold leading-tight max-sm:text-[18px]">
        <NavIcon name={icon} className="h-6 w-6 shrink-0 text-ink" />
        <span className="truncate">{title}</span>
      </p>
      <HeaderSearch />
      <div className="ml-auto flex shrink-0 items-center gap-1 md:ml-0">
        <HeaderBell pending={pending} />
        <HeaderHelp />
        <AvatarMenu />
      </div>
    </header>
  );
}
