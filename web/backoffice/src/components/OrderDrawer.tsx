'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type { AdminOrderDetail } from '@bizgo/contracts';
import { Button, ErrorState, Skeleton } from '@bizgo/ui-web';
import { useBackoffice } from '@/components/AuthGate';
import {
  IconBag,
  IconPhone,
  IconPin,
  IconPrinter,
  IconUser,
  OrderStatusPill,
  PaymentPill,
} from '@/components/OrderBits';
import { InvoicePrint } from '@/components/InvoicePrint';
import { Thumb } from '@/components/ProductBits';
import { SideDrawer } from '@/components/SideDrawer';
import { dateTimeText, vndText } from '@/lib/format';
import { useLive } from '@/lib/use-live';

function Block({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return (
    <section className="border-t border-line py-4 first:border-t-0 first:pt-0">
      <h3 className="m-0 mb-3 flex items-center gap-2 text-[15px] font-extrabold">
        <span className="text-green">{icon}</span>
        {title}
      </h3>
      {children}
    </section>
  );
}

/** Quick view opened from the eye icon of the order list. Read-only; actions live on the detail page. */
export function OrderDrawer({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const t = useTranslations('orders');
  const { api } = useBackoffice();
  const [o, setO] = useState<AdminOrderDetail | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(() => {
    setError(null);
    api.admin.orders.get(orderId).then(setO, setError);
  }, [api, orderId]);
  useEffect(() => {
    setO(null);
    load();
  }, [load]);
  // staff changed this order (or a customer cancelled): refetch without blanking the panel
  useLive(() => api.admin.orders.get(orderId).then(setO, () => undefined));

  async function copy(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard can be blocked; the number is visible anyway */
    }
  }

  const a = (o?.shipAddress ?? {}) as Record<string, string | undefined>;
  const address = [a.detail, a.ward, a.district, a.province].filter(Boolean).join(', ');

  return (
    <SideDrawer
      title={t('drawerTitle')}
      closeLabel={t('close')}
      onClose={onClose}
      footer={
        o ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Link
              href={`/admin/orders/${o.id}`}
              className="inline-flex min-h-tap items-center justify-center gap-2 rounded-control border border-green bg-surface px-4 py-2 text-[13px] font-bold text-green hover:bg-green-mint"
            >
              {t('process')}
            </Link>
            <Button onClick={() => window.print()}>
              <IconPrinter className="h-4 w-4" />
              {t('print')}
            </Button>
          </div>
        ) : null
      }
    >
      {error && !o ? (
        <ErrorState
          title={t('loadFailed')}
          description=""
          action={<Button onClick={load}>{t('retry')}</Button>}
        />
      ) : !o ? (
        <div aria-busy="true" className="space-y-3">
          <Skeleton className="h-20" />
          <Skeleton className="h-32" />
          <Skeleton className="h-40" />
        </div>
      ) : (
        <>
          <InvoicePrint order={o} />
          <div className="flex items-start gap-3 pb-4">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-green-mint text-green">
              <IconBag className="h-7 w-7" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="m-0 flex flex-wrap items-center gap-2 text-[20px] font-extrabold leading-tight">
                <span className="break-all">{o.orderNumber}</span>
                <button
                  type="button"
                  onClick={() => void copy(o.orderNumber)}
                  data-no-print
                  className="min-h-tap rounded-control px-2 text-[12px] font-bold text-green hover:bg-green-mint"
                >
                  {copied ? t('copied') : t('copy')}
                </button>
              </p>
              <p className="m-0 mt-1 text-[13px] text-muted">
                {t('placedAt', { time: dateTimeText(o.createdAt) })}
                {o.isTest ? ` · ${t('test')}` : ''}
              </p>
            </div>
            <OrderStatusPill status={o.status} group={o.group} />
          </div>

          <Block title={t('customerInfo')} icon={<IconUser className="h-5 w-5" />}>
            <ul className="m-0 list-none space-y-2 p-0 text-[14px]">
              <li className="flex items-start gap-2.5">
                <IconUser className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
                <span className="break-words font-semibold">{o.contact?.name ?? '—'}</span>
              </li>
              <li className="flex items-start gap-2.5">
                <IconPhone className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
                <span>{o.contact?.phone ?? '—'}</span>
              </li>
              <li className="flex items-start gap-2.5">
                <IconPin className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
                <span className="break-words">{address || '—'}</span>
              </li>
            </ul>
            {!a.detail ? <p className="m-0 mt-2 text-[12px] text-muted">{t('piiMasked')}</p> : null}
          </Block>

          <Block
            title={t('productList', { n: o.items.length })}
            icon={<IconBag className="h-5 w-5" />}
          >
            <ul className="m-0 list-none space-y-3 p-0">
              {o.items.map((i) => (
                <li key={i.id} className="flex items-start gap-3">
                  <Thumb
                    media={
                      i.imageUrl
                        ? {
                            id: i.id,
                            url: i.imageUrl,
                            isIllustrative: true,
                            verified: false,
                            sortOrder: 0,
                          }
                        : undefined
                    }
                    alt=""
                    className="h-14 w-14"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="m-0 break-words text-[14px] font-semibold leading-snug">
                      {i.name}
                    </p>
                    <p className="m-0 mt-0.5 text-[12px] text-muted">
                      {i.packLabel} · ×{i.quantity}
                    </p>
                  </div>
                  <span className="shrink-0 text-[14px] font-bold">{vndText(i.lineTotalVnd)}</span>
                </li>
              ))}
            </ul>
          </Block>

          <Block title={t('payment')} icon={<IconBag className="h-5 w-5" />}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[14px]">
              <span>{t(`payMethod.${o.payment.method}`)}</span>
              <PaymentPill method={o.payment.method} status={o.payment.status} />
            </div>
          </Block>

          <dl className="m-0 space-y-2 border-t border-line pt-4 text-[14px]">
            <div className="flex justify-between gap-3">
              <dt className="text-muted">{t('subtotal')}</dt>
              <dd className="m-0 font-semibold">{vndText(o.subtotalVnd)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">{t('shippingFeeTitle')}</dt>
              <dd className="m-0 font-semibold">
                {o.shippingNote === 'MANUAL_QUOTE' ? t('shipTbd') : vndText(o.shippingFeeVnd ?? 0)}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">{t('discount')}</dt>
              <dd className="m-0 font-semibold">
                {o.discountVnd > 0 ? `−${vndText(o.discountVnd)}` : vndText(0)}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-3 border-t border-line pt-3">
              <dt className="text-[16px] font-extrabold">{t('grandTotal')}</dt>
              <dd className="m-0 text-[22px] font-extrabold text-green">{vndText(o.totalVnd)}</dd>
            </div>
          </dl>
        </>
      )}
    </SideDrawer>
  );
}
