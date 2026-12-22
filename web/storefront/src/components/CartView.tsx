'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button, EmptyState, Loader } from '@bizgo/ui-web';
import { loadCart, removeCartItem, setCartQuantity } from '@/lib/cart-store';
import { formatVnd } from '@/lib/format';
import { useLoad } from '@/lib/use-load';
import { useNotify } from '@/lib/use-notify';
import { ApiErrorBox } from './ApiErrorBox';
import { CART_CHANGED } from './HeaderTools';
import { Thumb } from './OrdersView';

const TH = 'border-b border-line p-3.5';
const TD = 'border-b border-line p-3.5';
const SUM_ROW =
  'flex justify-between gap-5 border-b border-line py-[11px] text-[12px] text-[#657568]';

export function CartView() {
  const t = useTranslations('cart');
  // Signed-in: server cart. Signed-out: the browser-held guest cart, priced by the API (ADR-0032).
  const cart = useLoad(() => loadCart());
  const notify = useNotify();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const reload = cart.reload;

  // a cart edited in another tab (guest) or by a sign-in elsewhere shows up here too
  useEffect(() => {
    const onStorage = () => reload();
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [reload]);

  async function run(id: string, fn: () => Promise<void>, done: 'cartUpdated' | 'cartRemoved') {
    setBusyId(id);
    setActionError(null);
    try {
      await fn();
      cart.setData(await loadCart());
      window.dispatchEvent(new Event(CART_CHANGED));
      notify.ok(done);
    } catch (e) {
      setActionError(e);
      notify.fail(e);
    } finally {
      setBusyId(null);
    }
  }

  if (cart.loading) return <Loader />;
  if (cart.error) return <ApiErrorBox error={cart.error} next="/gio-hang" />;
  const signedIn = cart.data?.signedIn ?? false;
  const items = cart.data?.cart.items ?? [];
  if (items.length === 0) {
    return (
      <div className="mt-5">
        <EmptyState
          title={t('empty')}
          description={t('emptyText')}
          action={
            <Link href="/danh-muc" className="font-bold text-green underline">
              {t('continue')}
            </Link>
          }
        />
      </div>
    );
  }
  const canCheckout = items.every((i) => i.available);
  const priced = items.every((i) => i.unitPriceVnd !== null);
  const goods = priced
    ? items.reduce((sum, i) => sum + (i.unitPriceVnd ?? 0) * i.quantity, 0)
    : null;

  return (
    <div className="mt-5">
      {actionError ? <ApiErrorBox error={actionError} next="/gio-hang" /> : null}
      <div className="grid items-start gap-[25px] md:grid-cols-[minmax(0,1fr)_330px]">
        <div className="overflow-x-auto rounded-[17px] border border-line bg-white">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="bg-[#f9fbf8] text-[11px] text-[#708078]">
                <th scope="col" className={TH}>
                  {t('colProduct')}
                </th>
                <th scope="col" className={TH}>
                  {t('colPrice')}
                </th>
                <th scope="col" className={TH}>
                  {t('colQty')}
                </th>
                <th scope="col" className={TH}>
                  {t('colTotal')}
                </th>
                <th scope="col" className={TH}>
                  <span className="sr-only">{t('remove')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id} className="text-[12px]">
                  <td className={TD}>
                    <div className="flex items-center gap-3">
                      <Thumb src={i.imageUrl} name={i.name} />
                      <div>
                        <b>{i.name}</b>
                        <div className="text-[10px] text-muted">{i.packLabel}</div>
                        {!i.available ? (
                          <div role="alert" className="text-[11px] font-semibold text-danger">
                            {t('unavailable')}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </td>
                  <td className={`${TD} whitespace-nowrap`}>
                    {formatVnd(i.unitPriceVnd) ?? t('priceNotSet')}
                  </td>
                  <td className={TD}>
                    <input
                      type="number"
                      min={1}
                      defaultValue={i.quantity}
                      aria-label={`${t('qty')} ${i.name}`}
                      disabled={busyId === i.id}
                      onBlur={(e) => {
                        const q = Number(e.target.value);
                        if (q !== i.quantity && Number.isInteger(q) && q > 0 && q <= 100_000)
                          void run(i.id, () => setCartQuantity(i, q, signedIn), 'cartUpdated');
                      }}
                      className="min-h-[40px] w-20 rounded-[9px] border border-line px-3 text-[14px]"
                    />
                  </td>
                  <td className={`${TD} whitespace-nowrap font-bold`}>
                    {i.unitPriceVnd === null ? '—' : formatVnd(i.unitPriceVnd * i.quantity)}
                  </td>
                  <td className={TD}>
                    <Button
                      variant="secondary"
                      loading={busyId === i.id}
                      onClick={() => run(i.id, () => removeCartItem(i, signedIn), 'cartRemoved')}
                    >
                      {t('remove')}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <aside
          aria-labelledby="cart-sum"
          className="rounded-[17px] border border-line bg-white p-5"
        >
          <h3 id="cart-sum" className="mt-0 text-[14px]">
            {t('summary')}
          </h3>
          <div className={SUM_ROW}>
            <span>{t('goodsEstimate')}</span>
            <b className="text-ink">{formatVnd(goods) ?? t('undetermined')}</b>
          </div>
          <div className={SUM_ROW}>
            <span>{t('shippingLine')}</span>
            <b className="text-ink">{t('shippingNotCalc')}</b>
          </div>
          <div className="flex justify-between gap-5 py-[11px] text-[17px] font-extrabold">
            <span>{t('estimateTotal')}</span>
            <span>{formatVnd(goods) ?? t('undetermined')}</span>
          </div>
          <p className="text-[12px] leading-[1.9] text-muted">{t('estimateNote')}</p>
          <Link
            href={signedIn ? '/thanh-toan' : `/dang-nhap?next=${encodeURIComponent('/thanh-toan')}`}
            aria-disabled={!canCheckout}
            className={`flex min-h-tap items-center justify-center rounded-control bg-green px-4 text-[12px] font-bold text-white hover:bg-green-deep ${canCheckout ? '' : 'pointer-events-none opacity-60'}`}
          >
            {signedIn ? t('checkout') : t('checkoutGuest')} →
          </Link>
          {signedIn ? null : (
            <p role="note" className="mb-0 mt-3 text-[12px] leading-[1.7] text-muted">
              {t('guestNote')}
            </p>
          )}
          <p className="mb-0 mt-3">
            <Link href="/danh-muc" className="text-[12px] font-semibold text-green">
              ← {t('continue')}
            </Link>
          </p>
        </aside>
      </div>
    </div>
  );
}
