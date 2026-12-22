'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ApiError, NetworkError, type Address, type CheckoutQuote } from '@bizgo/contracts';
import { Button, EmptyState, Loader, TextInput } from '@bizgo/ui-web';
import { browserApi } from '@/lib/api';
import { mergeGuestCart } from '@/lib/cart-store';
import { isUnauthenticated } from '@/lib/errors';
import { formatVnd, newIdempotencyKey } from '@/lib/format';
import { useLoad } from '@/lib/use-load';
import { useNotify } from '@/lib/use-notify';
import { AddressForm } from './AddressForm';
import { ApiErrorBox } from './ApiErrorBox';
import { ShippingInfo } from './ShippingInfo';

export function CheckoutView() {
  const t = useTranslations('checkout');
  const router = useRouter();
  const notify = useNotify();
  // Checkout is the first step that needs an account (ADR-0032). Guest lines (e.g. after signing in from
  // another tab) are folded into the server cart first, because the quote is computed from it.
  const addresses = useLoad(async () => {
    await mergeGuestCart();
    return browserApi().addresses.list();
  });
  const needsLogin = isUnauthenticated(addresses.error);
  useEffect(() => {
    if (needsLogin) router.replace(`/dang-nhap?next=${encodeURIComponent('/thanh-toan')}`);
  }, [needsLogin, router]);
  const [addressId, setAddressId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [quote, setQuote] = useState<CheckoutQuote | null>(null);
  const [quoteError, setQuoteError] = useState<unknown>(null);
  const [quoting, setQuoting] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [placeError, setPlaceError] = useState<unknown>(null);
  const [stale, setStale] = useState(false);
  const [promoInput, setPromoInput] = useState('');
  // the code the customer applied; the server decides whether it is valid and how much it takes off
  const [promo, setPromo] = useState<string | null>(null);
  // One key per user attempt: reused on network retry, regenerated once the quote changes or a definitive answer arrives.
  const idemKey = useRef<string | null>(null);

  useEffect(() => {
    if (addressId || !addresses.data?.length) return;
    setAddressId((addresses.data.find((a) => a.isDefault) ?? addresses.data[0])!.id);
  }, [addresses.data, addressId]);

  const refreshQuote = useCallback(async (id: string, code: string | null) => {
    setQuoting(true);
    setQuoteError(null);
    try {
      setQuote(
        await browserApi().checkout.quote({ addressId: id, ...(code ? { promoCode: code } : {}) }),
      );
      idemKey.current = null;
    } catch (e) {
      setQuote(null);
      setQuoteError(e);
    } finally {
      setQuoting(false);
    }
  }, []);

  useEffect(() => {
    if (addressId) void refreshQuote(addressId, promo);
  }, [addressId, promo, refreshQuote]);

  async function place() {
    if (!quote || !addressId) return;
    setPlacing(true);
    setPlaceError(null);
    setStale(false);
    idemKey.current ??= newIdempotencyKey();
    try {
      const order = await browserApi().checkout.placeOrder(
        {
          checkoutQuoteId: quote.quoteId,
          acceptedQuoteVersion: quote.version,
          paymentMethod: 'COD',
        },
        idemKey.current,
      );
      // Success is shown ONLY because the API answered 2xx with a persisted order.
      notify.ok('orderPlaced');
      router.push(`/dat-hang-thanh-cong?order=${encodeURIComponent(order.id)}`);
    } catch (e) {
      if (e instanceof NetworkError) {
        // outcome unknown: keep the same key so a retry cannot create a second order
      } else {
        idemKey.current = null;
        if (e instanceof ApiError && ['PRICE_CHANGED', 'QUOTE_EXPIRED'].includes(e.code)) {
          setStale(true);
          void refreshQuote(addressId, promo);
        }
      }
      setPlaceError(e);
      notify.fail(e);
      setPlacing(false);
    }
  }

  if (addresses.loading || needsLogin) return <Loader />;
  if (addresses.error) return <ApiErrorBox error={addresses.error} next="/thanh-toan" />;
  const list: Address[] = addresses.data ?? [];

  return (
    <div className="mt-5 grid items-start gap-[26px] md:grid-cols-[1fr_350px]">
      <section aria-labelledby="addr-h" className="rounded-[15px] border border-line p-5">
        <h2 id="addr-h" className="mb-[17px] mt-0 text-[14px] font-bold">
          {t('step1')}
        </h2>
        {list.length === 0 && !adding ? (
          <EmptyState
            title={t('noAddress')}
            action={<Button onClick={() => setAdding(true)}>{t('addAddress')}</Button>}
          />
        ) : null}
        <div role="radiogroup" aria-labelledby="addr-h" className="grid gap-2">
          {list.map((a) => (
            <label
              key={a.id}
              className={`flex cursor-pointer gap-3 rounded-card border p-3 text-[13px] ${a.id === addressId ? 'border-green bg-green-mint' : 'border-line bg-white'}`}
            >
              <input
                type="radio"
                name="address"
                checked={a.id === addressId}
                onChange={() => setAddressId(a.id)}
              />
              <span>
                <strong>{a.receiverName}</strong> · {a.phone}
                <br />
                {a.detail}, {a.ward}, {a.district}, {a.province}
                {a.latitude === null ? (
                  <span className="ml-2 inline-block rounded-full bg-[#fff6ec] px-2 py-0.5 text-[11px] font-bold text-orange-deep">
                    {t('addressNoPin')}
                  </span>
                ) : null}
              </span>
            </label>
          ))}
        </div>
        {list.length > 0 && !adding ? (
          <Button variant="secondary" className="mt-3" onClick={() => setAdding(true)}>
            {t('addAddress')}
          </Button>
        ) : null}
        {adding ? (
          <div className="mt-3">
            <AddressForm
              onSaved={(a) => {
                addresses.setData([...list, a]);
                setAddressId(a.id);
                setAdding(false);
              }}
            />
          </div>
        ) : null}
      </section>

      <aside
        aria-labelledby="sum-h"
        className="h-fit rounded-[17px] border border-line bg-white p-5"
      >
        <h2 id="sum-h" className="mt-0 text-[14px] font-bold">
          {t('summary')}
        </h2>
        <div aria-live="polite">
          {stale ? (
            <p role="alert" className="text-[13px] font-semibold text-danger">
              {t('priceChanged')}
            </p>
          ) : null}
          {quoting ? <p className="text-[13px] text-muted">{t('quoteLoading')}</p> : null}
          {quoteError ? <ApiErrorBox error={quoteError} next="/thanh-toan" /> : null}
          {!addressId && !quoting ? (
            <p className="text-[13px] text-muted">{t('noAddress')}</p>
          ) : null}
        </div>
        {quote ? (
          <>
            {quote.lines.length === 0 ? (
              <p className="text-[13px]">
                {t('emptyCart')}{' '}
                <Link href="/danh-muc" className="font-bold text-green underline">
                  →
                </Link>
              </p>
            ) : null}
            <ul className="m-0 list-none p-0 text-[13px]">
              {quote.lines.map((l) => (
                <li
                  key={l.variantId}
                  className="flex justify-between gap-2 border-b border-line py-2"
                >
                  <span>
                    {l.name} ({l.packLabel}) × {l.quantity}
                  </span>
                  <span>{formatVnd(l.lineTotalVnd) ?? '—'}</span>
                </li>
              ))}
            </ul>
            <dl className="mb-0 mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 whitespace-nowrap text-[13px]">
              <dt>{t('subtotal')}</dt>
              <dd className="m-0 text-right">
                {formatVnd(quote.subtotalVnd) ?? t('totalUndetermined')}
              </dd>
              {quote.discountVnd > 0 ? (
                <>
                  <dt>{t('discount', { code: quote.promoCode ?? '' })}</dt>
                  <dd className="m-0 text-right text-green">−{formatVnd(quote.discountVnd)}</dd>
                </>
              ) : null}
              <dt>{t('shipping')}</dt>
              <dd className="m-0 text-right">
                {quote.shippingNote === 'MANUAL_QUOTE'
                  ? t('shippingManual')
                  : (formatVnd(quote.shippingFeeVnd) ?? t('totalUndetermined'))}
              </dd>
              <dt className="font-extrabold">{t('total')}</dt>
              <dd className="m-0 text-right font-extrabold text-orange-deep">
                {formatVnd(quote.totalVnd) ?? t('totalUndetermined')}
              </dd>
            </dl>
            <ShippingInfo
              distanceM={quote.shippingDistanceM}
              billedKm={quote.shippingBilledKm}
              source={quote.shippingDistanceSource}
              estimated={quote.shippingEstimated}
              reason={quote.shippingReason}
              manual={quote.shippingNote === 'MANUAL_QUOTE'}
            />
            <form
              className="mt-3"
              onSubmit={(e) => {
                e.preventDefault();
                setPromo(promoInput.trim() ? promoInput.trim().toUpperCase() : null);
              }}
            >
              <label htmlFor="promo" className="mb-1.5 block text-[13px] font-semibold">
                {t('promoLabel')}
              </label>
              <div className="flex items-stretch gap-2">
                <TextInput
                  id="promo"
                  className="min-w-0 flex-1"
                  value={promoInput}
                  maxLength={40}
                  autoComplete="off"
                  onChange={(e) => setPromoInput(e.target.value)}
                />
                <Button type="submit" variant="secondary" className="shrink-0">
                  {t('promoApply')}
                </Button>
                {promo ? (
                  <Button
                    type="button"
                    variant="ghost"
                    className="shrink-0"
                    onClick={() => {
                      setPromo(null);
                      setPromoInput('');
                    }}
                  >
                    {t('promoRemove')}
                  </Button>
                ) : null}
              </div>
            </form>
            {quote.blockers.length > 0 ? (
              <div role="alert" className="mt-3 rounded-control bg-[#fdf2f1] p-3 text-[13px]">
                <strong>{t('blocked')}</strong>
                <ul className="mb-0 mt-1 pl-5">
                  {quote.blockers.map((b, i) => (
                    <li key={`${b.code}-${i}`}>{b.message}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            <h3 className="mb-1 mt-4 text-[14px] font-bold">{t('step2')}</h3>
            <p className="m-0 text-[13px] font-semibold">{t('cod')}</p>
            <p className="mt-1 text-xs text-muted">{t('codNote')}</p>
            {placeError ? (
              <div className="mt-3">
                <ApiErrorBox error={placeError} next="/thanh-toan" />
              </div>
            ) : null}
            <Button
              variant="orange"
              className="mt-4 w-full"
              loading={placing}
              disabled={!quote.canPlaceOrder || quote.lines.length === 0}
              onClick={place}
            >
              {placing ? t('placing') : t('place')}
            </Button>
          </>
        ) : null}
      </aside>
    </div>
  );
}
