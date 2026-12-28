'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import type {
  AdminFulfillmentJob,
  AdminOrderAction,
  AdminOrderDetail,
  Carrier,
  OrderStatus,
} from '@bizgo/contracts';
import { Badge, Button, Field, Skeleton, TextInput } from '@bizgo/ui-web';
import { ActionError } from '@/components/ActionError';
import { AdminShell } from '@/components/AdminShell';
import { AuthGate, useBackoffice } from '@/components/AuthGate';
import { InvoicePrint } from '@/components/InvoicePrint';
import { OPEN_JOB } from '@/components/FactoryBits';
import { OrderFulfillmentPanel } from '@/components/OrderFulfillmentPanel';
import {
  IconBag,
  IconClockO,
  IconGear,
  IconPhone,
  IconPin,
  IconPrinter,
  IconTruck,
  IconUser,
  OrderStatusPill,
  PaymentPill,
} from '@/components/OrderBits';
import { Card, Thumb } from '@/components/ProductBits';
import { newKey } from '@/lib/api';
import { dateTimeText as dt, vndText as vnd } from '@/lib/format';
import { useLive } from '@/lib/use-live';
import { useNotify } from '@/lib/use-notify';
import { Select } from '@/components/Select';

/** Thumb wants a media object; order lines only carry the primary image url. */
const mediaOf = (i: { id: string; imageUrl: string | null }) =>
  i.imageUrl
    ? { id: i.id, url: i.imageUrl, isIllustrative: true, verified: false, sortOrder: 0 }
    : undefined;

/** Which staff buttons make sense per status. The server stays the authority (transition table). */
const FLOW: { action: AdminOrderAction; from: OrderStatus[]; primary?: boolean }[] = [
  { action: 'confirm', from: ['PENDING_CONFIRMATION'], primary: true },
  { action: 'pack', from: ['CONFIRMED'], primary: true },
  { action: 'ready', from: ['PACKING'], primary: true },
  { action: 'deliver', from: ['SHIPPED'], primary: true },
  { action: 'complete', from: ['DELIVERED'], primary: true },
  { action: 'resume', from: ['ON_HOLD'], primary: true },
  { action: 'reject-cancel', from: ['CANCEL_REQUESTED'] },
  { action: 'hold', from: ['PENDING_CONFIRMATION', 'CONFIRMED'] },
];
const CANCELLABLE: OrderStatus[] = [
  'PENDING_CONFIRMATION',
  'CONFIRMED',
  'ON_HOLD',
  'PACKING',
  'READY_TO_SHIP',
  'CANCEL_REQUESTED',
];

/** Toast per action name; anything else (confirm, pack, ...) is a plain status update. */
const DONE_TOAST: Record<string, string> = {
  ship: 'orderShipped',
  fee: 'orderFeeSet',
  cod: 'orderCodCollected',
  cancel: 'orderCancelled',
};

function Detail() {
  const t = useTranslations('orders');
  const { id } = useParams<{ id: string }>();
  const { api } = useBackoffice();
  const notify = useNotify();
  const [o, setO] = useState<AdminOrderDetail | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [flash, setFlash] = useState(false);
  const [adjustFee, setAdjustFee] = useState(false);
  const [cancelReason, setCancelReason] = useState('OUT_OF_STOCK');
  const [carriers, setCarriers] = useState<Carrier[] | null>(null);
  const [jobs, setJobs] = useState<AdminFulfillmentJob[]>([]);
  const key = useRef<{ id: string; key: string } | null>(null);
  const retry = useRef<(() => Promise<void>) | null>(null);

  const load = useCallback(async () => {
    try {
      setO(await api.admin.orders.get(id));
      // factory jobs are a side panel: a failure here must not hide the order itself
      setJobs(await api.admin.fulfillment.forOrder(id).catch(() => []));
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, [api, id]);
  useEffect(() => {
    void load();
  }, [load]);
  // carriers are only needed for the hand-over form
  const readyToShip = o?.status === 'READY_TO_SHIP';
  useEffect(() => {
    if (!readyToShip) return;
    api.admin.carriers
      .list({ activeOnly: true })
      .then(setCarriers)
      .catch(() => setCarriers([]));
  }, [api, readyToShip]);
  const live = useLive(() => {
    void load();
    setFlash(true);
    window.setTimeout(() => setFlash(false), 2500);
  });

  /** One idempotency key per logical action; kept only while the same action is retried. */
  const run = useCallback(
    async (name: string, fn: (k: string) => Promise<unknown>) => {
      const attempt = async () => {
        setBusy(name);
        setActionError(null);
        setDone(false);
        if (key.current?.id !== name) key.current = { id: name, key: newKey() };
        try {
          await fn(key.current.key);
          key.current = null;
          setDone(true);
          notify.ok(DONE_TOAST[name] ?? 'orderUpdated');
          await load();
        } catch (e) {
          setActionError(e);
          notify.fail(e);
        } finally {
          setBusy(null);
        }
      };
      retry.current = attempt;
      await attempt();
    },
    [load, notify],
  );

  function ship(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const trackingCode = String(f.get('trackingCode') ?? '').trim();
    const picked = String(f.get('carrierId') ?? '').trim();
    const carrier = String(f.get('carrier') ?? '').trim();
    void run('ship', (k) =>
      api.admin.orders.act(
        id,
        'ship',
        k,
        picked ? { carrierId: picked, trackingCode } : { carrier, trackingCode },
      ),
    );
  }
  function fee(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const raw = String(new FormData(e.currentTarget).get('fee') ?? '').trim();
    if (!/^\d+$/.test(raw)) {
      setActionError(new Error('invalid'));
      notify.invalid();
      return;
    }
    void run('fee', () => api.admin.orders.setShippingFee(id, Number(raw)));
  }

  const a = (o?.shipAddress ?? {}) as Record<string, string | undefined>;
  const st = o?.status;
  const canFee = st === 'PENDING_CONFIRMATION' || st === 'CONFIRMED' || st === 'ON_HOLD';
  const canCod =
    !!o &&
    o.paymentMethod === 'COD' &&
    (st === 'DELIVERED' || st === 'COMPLETED') &&
    o.payment.status === 'PENDING';
  // while a factory job is active the factory does the packing steps (ADR-0034): hide the staff buttons
  const factoryHasIt = jobs.some((j) => OPEN_JOB.includes(j.status));
  const flow = FLOW.filter((x) => !(factoryHasIt && (x.action === 'pack' || x.action === 'ready')));
  const hasFlow = !!o && (flow.some((x) => x.from.includes(o.status)) || canCod);
  const hasForms =
    !!o && (o.status === 'READY_TO_SHIP' || canFee || CANCELLABLE.includes(o.status));
  const [copied, setCopied] = useState(false);
  async function copy(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard can be blocked; the number is visible anyway */
    }
  }

  return (
    <AdminShell>
      <nav aria-label={t('breadcrumb')} className="text-[13px] text-muted" data-no-print>
        <ol className="m-0 flex flex-wrap items-center gap-2 p-0">
          <li className="list-none">
            <Link href="/admin" className="hover:text-green">
              {t('breadcrumbHome')}
            </Link>
          </li>
          <li aria-hidden="true" className="list-none">
            ›
          </li>
          <li className="list-none">
            <Link href="/admin/orders" className="hover:text-green">
              {t('title')}
            </Link>
          </li>
          <li aria-hidden="true" className="list-none">
            ›
          </li>
          <li aria-current="page" className="list-none font-semibold text-ink">
            {o?.orderNumber ?? t('detailTitle')}
          </li>
        </ol>
      </nav>
      {error ? (
        <div className="mt-3">
          <ActionError error={error} onRetry={() => void load()} />
        </div>
      ) : !o ? (
        <Skeleton className="mt-4 h-64" />
      ) : (
        <div className="mt-2 text-[13px]">
          <InvoicePrint order={o} />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className="m-0 flex flex-wrap items-center gap-2 text-[28px] font-extrabold leading-tight max-sm:text-[22px]">
              <span className="break-all">{o.orderNumber}</span>
              <button
                type="button"
                onClick={() => void copy(o.orderNumber)}
                data-no-print
                className="min-h-tap rounded-control px-2 text-[12px] font-bold text-green hover:bg-green-mint"
              >
                {copied ? t('copied') : t('copy')}
              </button>
            </h1>
            <OrderStatusPill status={o.status} group={o.group} />
            <PaymentPill method={o.payment.method} status={o.payment.status} />
            {o.isTest ? <Badge tone="orange">{t('test')}</Badge> : null}
            <span className="ml-auto flex items-center gap-3" data-no-print>
              <span
                className="inline-flex items-center gap-1.5 text-[11px] text-muted"
                role="status"
              >
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 rounded-full ${live ? 'animate-pulse bg-green' : 'bg-[#b9c4bd]'}`}
                />
                {live ? t('live') : t('liveOff')}
              </span>
              <Link
                href={`/admin/orders/${o.id}/invoice`}
                className="inline-flex min-h-tap items-center justify-center rounded-control border border-green bg-surface px-4 py-2 text-[13px] font-bold text-green hover:bg-green-mint"
              >
                {t('invoice.view')}
              </Link>
              <Button variant="secondary" onClick={() => window.print()}>
                <IconPrinter className="h-4 w-4" />
                {t('print')}
              </Button>
            </span>
          </div>
          <p className="m-0 mt-1 text-[13px] text-muted">
            {t('placedAt', { time: dt(o.createdAt) })}
          </p>
          <div aria-live="polite" className="min-h-[20px]" data-no-print>
            {flash ? <p className="m-0 font-semibold text-green">{t('updated')}</p> : null}
          </div>

          {o.status === 'CANCEL_REQUESTED' ? (
            <p
              role="note"
              className="mb-3 mt-1 rounded-control bg-[#fff4e5] p-3 font-semibold"
              data-no-print
            >
              {t('cancelRequestedNote')}
            </p>
          ) : null}

          <div className="mt-2 grid grid-cols-1 items-start gap-4 min-[1200px]:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <div className="grid min-w-0 grid-cols-1 gap-4">
              <Card
                id="od-items"
                title={t('productList', { n: o.items.length })}
                icon={<IconBag className="h-5 w-5" />}
              >
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full min-w-[520px] border-collapse text-left">
                    <caption className="sr-only">{t('productList', { n: o.items.length })}</caption>
                    <thead className="bg-green-soft text-muted">
                      <tr>
                        <th scope="col" className="rounded-l-control px-3 py-2">
                          {t('colProduct')}
                        </th>
                        <th scope="col" className="px-3 py-2 text-right">
                          {t('unitPrice')}
                        </th>
                        <th scope="col" className="px-3 py-2 text-right">
                          {t('qty')}
                        </th>
                        <th scope="col" className="rounded-r-control px-3 py-2 text-right">
                          {t('lineTotal')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {o.items.map((i) => (
                        <tr key={i.id} className="border-t border-line align-middle">
                          <td className="px-3 py-2.5">
                            <span className="flex items-center gap-3">
                              <Thumb media={mediaOf(i)} alt="" className="h-14 w-14" />
                              <span className="min-w-0">
                                <span className="block break-words font-semibold">{i.name}</span>
                                <span className="block text-[12px] text-muted">
                                  {i.packLabel} · {i.sku}
                                </span>
                              </span>
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right">
                            {vnd(i.unitPriceVnd)}
                          </td>
                          <td className="px-3 py-2.5 text-right">{i.quantity}</td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right font-bold">
                            {vnd(i.lineTotalVnd)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <ul className="m-0 list-none space-y-3 p-0 md:hidden">
                  {o.items.map((i) => (
                    <li key={i.id} className="flex items-start gap-3">
                      <Thumb media={mediaOf(i)} alt="" className="h-14 w-14" />
                      <div className="min-w-0 flex-1">
                        <p className="m-0 break-words font-semibold">{i.name}</p>
                        <p className="m-0 text-[12px] text-muted">
                          {i.packLabel} · ×{i.quantity} · {vnd(i.unitPriceVnd)}
                        </p>
                      </div>
                      <span className="shrink-0 font-bold">{vnd(i.lineTotalVnd)}</span>
                    </li>
                  ))}
                </ul>
                <dl className="m-0 ml-auto mt-4 max-w-sm space-y-2 border-t border-line pt-4 text-[14px]">
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted">{t('subtotal')}</dt>
                    <dd className="m-0 font-semibold">{vnd(o.subtotalVnd)}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted">{t('shippingFeeTitle')}</dt>
                    <dd className="m-0 font-semibold">
                      {o.shippingNote === 'MANUAL_QUOTE'
                        ? t('shipTbd')
                        : vnd(o.shippingFeeVnd ?? 0)}
                    </dd>
                  </div>
                  {o.shippingDistanceM !== null && o.shippingBilledKm !== null ? (
                    <p className="m-0 text-right text-[12px] text-muted">
                      {t('shipDistance', {
                        km: Math.round(o.shippingDistanceM / 100) / 10,
                        billed: o.shippingBilledKm,
                      })}
                      {o.shippingDistanceSource === 'STRAIGHT_LINE' ? ` ${t('shipStraight')}` : ''}
                      {o.shippingEstimated ? ` ${t('shipEstimated')}` : ''}
                    </p>
                  ) : null}
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted">{t('discount')}</dt>
                    <dd className="m-0 font-semibold">
                      {o.discountVnd > 0 ? `−${vnd(o.discountVnd)}` : vnd(0)}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3 border-t border-line pt-3">
                    <dt className="text-[16px] font-extrabold">{t('grandTotal')}</dt>
                    <dd className="m-0 text-[22px] font-extrabold text-green">{vnd(o.totalVnd)}</dd>
                  </div>
                </dl>
              </Card>

              <Card id="od-time" title={t('timeline')} icon={<IconClockO className="h-5 w-5" />}>
                {o.timeline.length === 0 ? (
                  <p className="m-0 text-muted">{t('timelineEmpty')}</p>
                ) : (
                  <ol className="m-0 list-none p-0">
                    {[...o.timeline].reverse().map((e, i, arr) => (
                      <li key={i} className="relative flex gap-3 pb-4 last:pb-0">
                        <span
                          aria-hidden="true"
                          className="relative z-[1] mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-green"
                        />
                        {i < arr.length - 1 ? (
                          <span
                            aria-hidden="true"
                            className="absolute left-[4px] top-4 h-full w-px bg-line"
                          />
                        ) : null}
                        <div className="min-w-0">
                          <p className="m-0 font-bold">{t(`statusLabels.${e.to}`)}</p>
                          <p className="m-0 text-[12px] text-muted">
                            {dt(e.at)} · {t(`timelineBy.${e.by}`)}
                            {e.reasonCode ? ` · ${e.reasonCode}` : ''}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </Card>
            </div>

            <div className="grid min-w-0 grid-cols-1 gap-4">
              <Card id="od-cust" title={t('customerInfo')} icon={<IconUser className="h-5 w-5" />}>
                <ul className="m-0 list-none space-y-2.5 p-0 text-[14px]">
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
                    <span className="break-words">
                      {[a.detail, a.ward, a.district, a.province].filter(Boolean).join(', ') || '—'}
                    </span>
                  </li>
                </ul>
                {!a.detail ? (
                  <p className="m-0 mt-2 text-[12px] text-muted">{t('piiMasked')}</p>
                ) : null}
              </Card>

              <Card id="od-pay" title={t('payment')} icon={<IconBag className="h-5 w-5" />}>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[14px]">
                  <span>{t(`payMethod.${o.payment.method}`)}</span>
                  <PaymentPill method={o.payment.method} status={o.payment.status} />
                </div>
                <p className="m-0 mt-2 text-[12px] text-muted">
                  {t('paymentUpdated', { time: dt(o.payment.updatedAt) })}
                </p>
              </Card>

              {o.shipment ? (
                <Card id="od-ship" title={t('shipment')} icon={<IconTruck className="h-5 w-5" />}>
                  <p className="m-0 text-[14px]">
                    {o.shipment.carrier} · <b>{o.shipment.trackingCode}</b>
                  </p>
                  <p className="m-0 mt-1 text-[12px] text-muted">
                    {t('shippedAt', { time: dt(o.shipment.shippedAt) })}
                  </p>
                  {o.shipment.deliveredAt ? (
                    <p className="m-0 text-[12px] text-muted">
                      {t('deliveredAt', { time: dt(o.shipment.deliveredAt) })}
                    </p>
                  ) : null}
                </Card>
              ) : null}

              {o.financial ? (
                <Card id="od-fin" title={t('financial')} icon={<IconBag className="h-5 w-5" />}>
                  <dl className="m-0 grid grid-cols-[1fr_auto] gap-y-1.5 text-[14px]">
                    <dt>{t('revenue')}</dt>
                    <dd className="m-0 font-semibold">{vnd(o.financial.revenueNetVnd)}</dd>
                    <dt>{t('cost')}</dt>
                    <dd className="m-0 font-semibold">
                      {o.financial.costSnapshotVnd === null
                        ? t('unknown')
                        : vnd(o.financial.costSnapshotVnd)}
                    </dd>
                    <dt>{t('margin')}</dt>
                    <dd className="m-0 font-semibold">
                      {o.financial.expectedMarginVnd === null
                        ? t('unknown')
                        : vnd(o.financial.expectedMarginVnd)}
                    </dd>
                  </dl>
                </Card>
              ) : null}

              <OrderFulfillmentPanel
                orderId={id}
                orderStatus={o.status}
                jobs={jobs}
                onChanged={load}
              />

              <div data-no-print>
                <Card id="od-act" title={t('actions')} icon={<IconGear className="h-5 w-5" />}>
                  <div aria-live="polite">
                    {actionError ? (
                      <ActionError error={actionError} onRetry={() => void retry.current?.()} />
                    ) : null}
                    {done ? (
                      <p role="status" className="m-0 mb-2 font-semibold text-green">
                        {t('done')}
                      </p>
                    ) : null}
                  </div>
                  {!hasFlow && !hasForms ? (
                    <p className="m-0 text-muted">{t('noActions')}</p>
                  ) : null}

                  <div className="flex flex-wrap gap-2">
                    {flow
                      .filter((x) => x.from.includes(o.status))
                      .map((x) => (
                        <Button
                          key={x.action}
                          variant={x.primary ? 'primary' : 'secondary'}
                          loading={busy === x.action}
                          disabled={busy !== null}
                          onClick={() =>
                            void run(x.action, (k) => api.admin.orders.act(id, x.action, k))
                          }
                        >
                          {t(x.action)}
                        </Button>
                      ))}
                    {canCod ? (
                      <Button
                        loading={busy === 'cod'}
                        disabled={busy !== null}
                        onClick={() => void run('cod', () => api.admin.orders.collectCod(id))}
                      >
                        {t('collectCod')}
                      </Button>
                    ) : null}
                  </div>

                  {o.status === 'READY_TO_SHIP' ? (
                    <form
                      onSubmit={ship}
                      noValidate
                      className="mt-4 rounded-control border border-line p-3"
                    >
                      <b>{t('ship')}</b>
                      {carriers && carriers.length > 0 ? (
                        <Field id="carrierId" label={t('carrier')}>
                          {(f) => (
                            <Select {...f} name="carrierId" required defaultValue="">
                              <option value="" disabled>
                                {t('carrierPick')}
                              </option>
                              {carriers.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </Select>
                          )}
                        </Field>
                      ) : (
                        <>
                          <Field id="carrier" label={t('carrier')}>
                            {(f) => <TextInput {...f} name="carrier" maxLength={80} required />}
                          </Field>
                          {carriers ? (
                            <p className="mt-0 text-[12px] text-muted">
                              {t('carrierSetup')}{' '}
                              <Link href="/admin/shipping" className="font-semibold text-green">
                                →
                              </Link>
                            </p>
                          ) : null}
                        </>
                      )}
                      <Field id="trackingCode" label={t('trackingCode')}>
                        {(f) => <TextInput {...f} name="trackingCode" maxLength={80} required />}
                      </Field>
                      <p className="mt-0 text-[12px] text-muted">{t('shipNote')}</p>
                      <Button type="submit" loading={busy === 'ship'} disabled={busy !== null}>
                        {t('ship')}
                      </Button>
                    </form>
                  ) : null}

                  {canFee && o.shippingDistanceM !== null && !adjustFee ? (
                    <div className="mt-4 rounded-control border border-line p-3">
                      <b>{t('shippingFeeTitle')}</b>
                      <p className="mb-2 mt-1 text-[13px] text-muted">{t('shippingAutoNote')}</p>
                      <Button type="button" variant="ghost" onClick={() => setAdjustFee(true)}>
                        {t('shippingAdjust')}
                      </Button>
                    </div>
                  ) : null}
                  {canFee && (o.shippingDistanceM === null || adjustFee) ? (
                    <form
                      onSubmit={fee}
                      noValidate
                      className="mt-4 rounded-control border border-line p-3"
                    >
                      <b>{t('shippingFeeTitle')}</b>
                      <Field id="fee" label={t('shippingFeeLabel')}>
                        {(f) => <TextInput {...f} name="fee" inputMode="numeric" maxLength={9} />}
                      </Field>
                      <Button
                        type="submit"
                        variant="ghost"
                        loading={busy === 'fee'}
                        disabled={busy !== null}
                      >
                        {t('shippingFeeSave')}
                      </Button>
                    </form>
                  ) : null}

                  {CANCELLABLE.includes(o.status) ? (
                    <div className="mt-4 flex flex-wrap items-end gap-2 rounded-control border border-line p-3">
                      <div className="min-w-[180px] flex-1">
                        <label htmlFor="cancel-reason" className="mb-1.5 block font-semibold">
                          {t('cancelReasonLabel')}
                        </label>
                        <Select
                          id="cancel-reason"
                          value={cancelReason}
                          onChange={(e) => setCancelReason(e.target.value)}
                          className="min-h-tap w-full rounded-control border border-line bg-surface px-2"
                        >
                          {[
                            'OUT_OF_STOCK',
                            'CUSTOMER_UNREACHABLE',
                            'DELIVERY_UNSUPPORTED',
                            'OTHER',
                          ].map((r) => (
                            <option key={r} value={r}>
                              {t(`cancelReasons.${r}`)}
                            </option>
                          ))}
                        </Select>
                      </div>
                      <Button
                        variant="secondary"
                        loading={busy === 'cancel'}
                        disabled={busy !== null}
                        onClick={() =>
                          void run('cancel', (k) =>
                            api.admin.orders.act(id, 'cancel', k, { reason: cancelReason }),
                          )
                        }
                      >
                        {t('cancel')}
                      </Button>
                    </div>
                  ) : null}
                </Card>
              </div>
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}

export default function OrderDetailPage() {
  return (
    <AuthGate realm="ADMIN">
      <Detail />
    </AuthGate>
  );
}
