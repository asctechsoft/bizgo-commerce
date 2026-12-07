'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { browserApi } from '@/lib/api';
import { CART_TARGET_ATTR } from '@/lib/fly-to-cart';

export const CART_CHANGED = 'bizgo:cart-changed';

/** Header cart count + account link. Everything comes from the API (401 = signed out, count hidden). */
export function HeaderTools() {
  const t = useTranslations('header');
  const pathname = usePathname() ?? '/';
  const [count, setCount] = useState<number | null>(null);
  const [name, setName] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () => {
      const api = browserApi();
      api.cart
        .get()
        .then((c) => alive && setCount(c.items.reduce((s, i) => s + i.quantity, 0)))
        .catch(() => alive && setCount(null));
      api.auth
        .session()
        .then((s) => alive && setName(s.user.displayName))
        .catch(() => alive && setName(null));
    };
    load();
    window.addEventListener(CART_CHANGED, load);
    return () => {
      alive = false;
      window.removeEventListener(CART_CHANGED, load);
    };
  }, [pathname]);

  const toolBase =
    'flex min-h-tap items-center gap-[7px] whitespace-nowrap rounded-control px-1.5 text-[12px] hover:text-green';
  const idle = `${toolBase} text-[#334a3c]`;
  const current = `${toolBase} font-bold text-green`;
  const onCart = pathname === '/gio-hang' || pathname.startsWith('/gio-hang/');
  const onAccount = pathname === '/tai-khoan' || pathname.startsWith('/tai-khoan/');
  return (
    <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-4">
      <Link
        href="/gio-hang"
        className={onCart ? current : idle}
        aria-label={t('cart')}
        aria-current={onCart ? 'page' : undefined}
      >
        <span
          aria-hidden="true"
          {...{ [CART_TARGET_ATTR]: '' }}
          className="text-[21px] leading-none"
        >
          🛒
        </span>
        <span className="hidden lg:inline">{t('cart')}</span>
        {count !== null ? (
          <span className="rounded-full bg-orange px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
            <span className="sr-only">{t('cartCount')}: </span>
            {count}
          </span>
        ) : null}
      </Link>
      <Link
        href={name ? '/tai-khoan/don-hang' : '/dang-nhap'}
        className={onAccount ? current : idle}
        aria-label={name ?? t('account')}
        aria-current={onAccount ? 'page' : undefined}
      >
        <span aria-hidden="true" className="text-[21px] leading-none">
          ♙
        </span>
        <span className="hidden max-w-[120px] truncate lg:inline">{name ?? t('account')}</span>
      </Link>
    </div>
  );
}
