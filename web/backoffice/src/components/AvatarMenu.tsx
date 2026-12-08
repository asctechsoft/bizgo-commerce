'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useBackoffice } from './AuthGate';
import { useTheme } from '@/lib/use-theme';

/** Up to two initials: first letter of the first and the last word of the display name. */
function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  const first = words[0]?.[0] ?? '';
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? '') : '';
  return (first + last).toLocaleUpperCase('vi');
}

/**
 * Account menu in the top-right corner: avatar button that opens a popup right below it with the signed-in
 * user and the personal actions (change password, sign out). Closes on outside click, Escape, or navigation.
 */
export function AvatarMenu() {
  const t = useTranslations();
  const pathname = usePathname();
  const { session, logout } = useBackoffice();
  const [open, setOpen] = useState(false);
  const [theme, pickTheme] = useTheme();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent | TouchEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('touchstart', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('touchstart', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const name = session.user.displayName;
  const item =
    'flex min-h-tap w-full items-center gap-3 rounded-control px-3 text-left text-[14px] font-semibold text-ink hover:bg-green-mint';

  return (
    <div ref={root} className="relative" data-no-print>
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('nav.userMenu')}
        title={name}
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 rounded-full p-0.5 pr-2 hover:bg-green-mint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      >
        <span className="grid h-11 w-11 place-items-center rounded-full bg-green text-[15px] font-extrabold text-white">
          {initialsOf(name)}
        </span>
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={`h-4 w-4 text-ink transition ${open ? 'rotate-180' : ''}`}
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open ? (
        <div
          role="menu"
          aria-label={t('nav.userMenu')}
          className="absolute right-0 top-[calc(100%+8px)] z-40 w-[260px] rounded-card border border-line bg-surface p-2 shadow-card"
        >
          <div className="px-3 pb-2 pt-2">
            <p className="m-0 truncate text-[14px] font-extrabold">{name}</p>
            <p className="m-0 mt-0.5 truncate text-[12px] text-muted">
              {session.user.roles.join(' · ')}
            </p>
          </div>
          <div className="my-1 h-px bg-line" aria-hidden="true" />
          <div role="group" aria-label={t('nav.theme')} className="px-3 pb-2">
            <p className="m-0 mb-1.5 text-[12px] font-semibold text-muted">{t('nav.theme')}</p>
            <div className="grid grid-cols-3 gap-1 rounded-control bg-green-soft p-1">
              {(['light', 'dark', 'system'] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={theme === c}
                  onClick={() => pickTheme(c)}
                  className={`min-h-[34px] rounded-[8px] text-[12px] font-bold ${theme === c ? 'bg-surface text-green shadow-card' : 'text-muted hover:text-ink'}`}
                >
                  {t(`nav.theme_${c}`)}
                </button>
              ))}
            </div>
          </div>
          <div className="my-1 h-px bg-line" aria-hidden="true" />
          <Link
            role="menuitem"
            href="/admin/account"
            aria-current={pathname === '/admin/account' ? 'page' : undefined}
            className={item}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              className="text-green"
            >
              <rect x="5" y="11" width="14" height="9" rx="2" />
              <path d="M8 11V8a4 4 0 0 1 8 0v3" />
            </svg>
            {t('nav.account')}
          </Link>
          <button
            role="menuitem"
            type="button"
            onClick={() => {
              setOpen(false);
              void logout();
            }}
            className={item}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              className="text-danger"
            >
              <path d="M9 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3" />
              <path d="M16 8l4 4-4 4M20 12H9" />
            </svg>
            {t('common.logout')}
          </button>
        </div>
      ) : null}
    </div>
  );
}
