'use client';

import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslations } from 'next-intl';
import type { AdminOrderDetail } from '@bizgo/contracts';
import { InvoiceSheet } from '@/components/InvoiceSheet';
import { buildInvoice } from '@/lib/invoice';
import { useShopProfile } from '@/lib/use-shop-profile';

/** Invoice model + payment labels, shared by the preview page and the print portal. */
export function useInvoice(order: AdminOrderDetail) {
  const t = useTranslations('orders');
  const shop = useShopProfile();
  const inv = useMemo(() => buildInvoice(order, shop), [order, shop]);
  const payLabel = t(`payMethod.${inv.payment.method}`);
  const payStatusLabel =
    inv.payment.status === 'PAID'
      ? t('payStatus.PAID')
      : inv.payment.method === 'COD'
        ? t('invoice.codPending')
        : t(`payStatus.${inv.payment.status}`);
  return { inv, payLabel, payStatusLabel };
}

/**
 * Print-only A4 invoice for one order. Rendered through a portal directly under <body> so it is
 * independent of the app shell / drawer layout; globals.css hides everything else when printing
 * and hides this block on screen. Screen UI just calls `window.print()`.
 *
 * The shop profile (Settings → Hồ sơ cửa hàng) is OWNER-only; for other staff the fetch is refused
 * and the header shows the logo only. No seller/legal data is invented.
 */
export function InvoicePrint({ order }: { order: AdminOrderDetail }) {
  const { inv, payLabel, payStatusLabel } = useInvoice(order);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  return createPortal(
    <div data-invoice-root>
      <InvoiceSheet inv={inv} payLabel={payLabel} payStatusLabel={payStatusLabel} />
    </div>,
    document.body,
  );
}
