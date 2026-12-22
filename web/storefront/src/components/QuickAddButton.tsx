'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { addToCart } from '@/lib/cart-store';
import { flyToCart } from '@/lib/fly-to-cart';
import { useNotify } from '@/lib/use-notify';
import { CART_CHANGED } from './HeaderTools';

function IconCart({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M3 4h2.2l2.1 10.2a1.6 1.6 0 0 0 1.6 1.3h8a1.6 1.6 0 0 0 1.6-1.2L20 8H6.2" />
      <circle cx="9.5" cy="19.5" r="1.4" />
      <circle cx="17" cy="19.5" r="1.4" />
    </svg>
  );
}

/**
 * One-tap add from a catalogue card. Only rendered when the API says there is nothing to choose
 * (`product.quickAdd`: a single priced, in-stock pack). Signed-out visitors keep the item in the
 * browser-held cart (no login until checkout, ADR-0032); the API re-validates price/stock later.
 */
export function QuickAddButton({
  variantId,
  quantity,
  name,
}: {
  variantId: string;
  quantity: number;
  name: string;
}) {
  const t = useTranslations('product');
  const notify = useNotify();
  const [busy, setBusy] = useState(false);

  async function add(from: HTMLElement) {
    setBusy(true);
    try {
      await addToCart(variantId, quantity);
      flyToCart(from);
      window.dispatchEvent(new Event(CART_CHANGED));
    } catch (e) {
      notify.fail(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={(e) => void add(e.currentTarget)}
      disabled={busy}
      aria-busy={busy}
      aria-label={`${t('addToCart')}: ${name}`}
      title={t('addToCart')}
      className="grid min-h-[40px] w-[44px] shrink-0 place-items-center rounded-[11px] bg-green text-white transition hover:bg-green-deep disabled:opacity-60"
    >
      <IconCart className="h-5 w-5" />
    </button>
  );
}
