'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import type {
  AdminProduct,
  AdminVariant,
  WholesalePrice,
  WholesaleRuleState,
} from '@bizgo/contracts';
import { Badge, Button, EmptyState, Field, SelectInput, Skeleton, TextInput } from '@bizgo/ui-web';
import { ActionError } from '@/components/ActionError';
import { RowMenu, WideModal } from '@/components/accounts/AccountsParts';
import { AdminShell } from '@/components/AdminShell';
import { AuthGate, useBackoffice } from '@/components/AuthGate';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { dateTimeText } from '@/lib/format';
import { money } from '@/lib/revenue';
import { useNotify } from '@/lib/use-notify';

const STATES: WholesaleRuleState[] = ['LIVE', 'SCHEDULED', 'ENDED'];
const tone = (s: WholesaleRuleState) =>
  s === 'LIVE' ? 'green' : s === 'SCHEDULED' ? 'orange' : 'neutral';

/** Percent below retail, one decimal, from the two server prices. Display only. */
function belowRetail(unit: number, retail: number | null): string | null {
  if (!retail || retail <= 0 || unit >= retail) return null;
  return (Math.round(((retail - unit) / retail) * 1000) / 10).toLocaleString('vi-VN');
}

export default function WholesalePricingPage() {
  return (
    <AuthGate realm="ADMIN">
      <Wholesale />
    </AuthGate>
  );
}

function Wholesale() {
  const t = useTranslations('wholesalePricing');
  const { api, session } = useBackoffice();
  const notify = useNotify();
  const canWrite = session.permissions.includes('price:write');
  const [items, setItems] = useState<WholesalePrice[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<unknown>(null);
  const [q, setQ] = useState('');
  const [state, setState] = useState<'' | WholesaleRuleState>('');
  const [creating, setCreating] = useState(false);
  const [ending, setEnding] = useState<WholesalePrice | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);

  const load = useCallback(async () => {
    try {
      const r = await api.admin.wholesale.list({ limit: 200 });
      setItems(r.items);
      setTotal(r.total);
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, [api]);
  useEffect(() => {
    void load();
  }, [load]);

  const shown = useMemo(() => {
    if (!items) return null;
    const n = q.trim().toLocaleLowerCase('vi');
    return items.filter(
      (r) =>
        (!state || r.state === state) &&
        (!n ||
          r.sku.toLocaleLowerCase('vi').includes(n) ||
          r.productName.toLocaleLowerCase('vi').includes(n)),
    );
  }, [items, q, state]);
  const count = (s: WholesaleRuleState) =>
    items ? items.filter((r) => r.state === s).length : null;

  async function confirmEnd() {
    if (!ending) return;
    setBusy(true);
    setActionError(null);
    try {
      await api.admin.wholesale.end(ending.id);
      notify.ok('wholesaleEnded');
      setEnding(null);
      await load();
    } catch (e) {
      setActionError(e);
      notify.fail(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AdminShell>
      <div className="admin-head flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="m-0 text-2xl font-extrabold">{t('title')}</h1>
          <p className="m-0 mt-1 text-[13px] text-muted">{t('subtitle')}</p>
        </div>
        {canWrite ? <Button onClick={() => setCreating(true)}>{t('add')}</Button> : null}
      </div>

      <p
        role="note"
        className="m-0 mt-4 rounded-control border border-[#f6dcc3] bg-[#fff1e6] px-3 py-2 text-[12px] text-orange-deep"
      >
        {t('notApplied')}
      </p>

      <ul className="m-0 mt-4 grid list-none grid-cols-3 gap-3 p-0">
        {STATES.map((s) => (
          <li key={s} className="rounded-card border border-line bg-surface p-4">
            <p className="m-0 text-[13px] text-muted">{t(`kpi_${s}`)}</p>
            {count(s) === null ? (
              <Skeleton className="mt-2 h-8 w-12" />
            ) : (
              <p className="m-0 mt-1 text-2xl font-extrabold">{count(s)}</p>
            )}
          </li>
        ))}
      </ul>

      <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_200px]">
        <Field id="ws-q" label={t('search')}>
          {(a) => (
            <TextInput
              {...a}
              type="search"
              value={q}
              maxLength={100}
              onChange={(e) => setQ(e.target.value)}
            />
          )}
        </Field>
        <Field id="ws-state" label={t('filterState')}>
          {(a) => (
            <SelectInput
              {...a}
              value={state}
              onChange={(e) => setState(e.target.value as '' | WholesaleRuleState)}
            >
              <option value="">{t('all')}</option>
              {STATES.map((s) => (
                <option key={s} value={s}>
                  {t(`state_${s}`)}
                </option>
              ))}
            </SelectInput>
          )}
        </Field>
      </div>

      {error ? (
        <div className="mt-4">
          <ActionError error={error} onRetry={() => void load()} />
        </div>
      ) : !shown ? (
        <Skeleton className="mt-4 h-48" />
      ) : items && items.length === 0 ? (
        <div className="mt-4">
          <EmptyState title={t('empty')} />
        </div>
      ) : shown.length === 0 ? (
        <div className="mt-4">
          <EmptyState title={t('noMatch')} />
        </div>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-card border border-line bg-surface">
          <table className="w-full min-w-[820px] border-collapse text-left text-[13px]">
            <caption className="sr-only">{t('title')}</caption>
            <thead className="bg-green-soft text-muted">
              <tr>
                {['colProduct', 'colQty', 'colPrice', 'colRetail', 'colValid', 'colState'].map(
                  (c) => (
                    <th key={c} scope="col" className="px-4 py-3 font-semibold">
                      {t(c)}
                    </th>
                  ),
                )}
                <th scope="col" className="px-4 py-3 text-right font-semibold">
                  {t('colActions')}
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const off = belowRetail(r.unitPriceVnd, r.retailPriceVnd);
                return (
                  <tr key={r.id} className="border-t border-line align-middle">
                    <td className="px-4 py-3">
                      <p className="m-0 font-extrabold">{r.productName}</p>
                      <p className="m-0 text-muted">
                        {r.sku} · {r.packLabel}
                      </p>
                    </td>
                    <td className="px-4 py-3">{t('fromQty', { n: r.minQty })}</td>
                    <td className="px-4 py-3 font-extrabold">
                      {money(r.unitPriceVnd)}
                      {off ? (
                        <p className="m-0 text-[12px] font-semibold text-green">
                          {t('below', { p: off })}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-muted">
                      {r.retailPriceVnd === null ? '—' : money(r.retailPriceVnd)}
                    </td>
                    <td className="px-4 py-3 text-muted">
                      {dateTimeText(r.validFrom)}
                      <br />
                      {r.validTo ? `→ ${dateTimeText(r.validTo)}` : t('openEnded')}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={tone(r.state)}>{t(`state_${r.state}`)}</Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canWrite && r.state !== 'ENDED' ? (
                        <RowMenu
                          label={t('menu', { sku: r.sku })}
                          actions={[
                            {
                              key: 'end',
                              label: t('end'),
                              danger: true,
                              onSelect: () => {
                                setActionError(null);
                                setEnding(r);
                              },
                            },
                          ]}
                        />
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {items && total > items.length ? (
        <p className="m-0 mt-2 text-[12px] text-muted">
          {t('truncated', { n: items.length, total })}
        </p>
      ) : null}

      {creating ? (
        <CreateModal
          onClose={() => setCreating(false)}
          onDone={async () => {
            setCreating(false);
            notify.ok('wholesaleSet');
            await load();
          }}
        />
      ) : null}

      {ending ? (
        <ConfirmDialog
          title={t('endTitle')}
          confirmLabel={t('endConfirm')}
          cancelLabel={t('cancel')}
          tone="orange"
          busy={busy}
          onConfirm={() => void confirmEnd()}
          onCancel={() => setEnding(null)}
        >
          <p className="m-0">{t('endText', { sku: ending.sku, qty: ending.minQty })}</p>
          {actionError ? (
            <ActionError error={actionError} onRetry={() => void confirmEnd()} />
          ) : null}
        </ConfirmDialog>
      ) : null}
    </AdminShell>
  );
}

function CreateModal({ onClose, onDone }: { onClose: () => void; onDone: () => Promise<void> }) {
  const t = useTranslations('wholesalePricing');
  const { api } = useBackoffice();
  const [search, setSearch] = useState('');
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [product, setProduct] = useState<AdminProduct | null>(null);
  const [variants, setVariants] = useState<AdminVariant[]>([]);
  const [variantId, setVariantId] = useState('');
  const [minQty, setMinQty] = useState('10');
  const [price, setPrice] = useState('');
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (product || search.trim().length < 2) {
      setProducts([]);
      return;
    }
    let alive = true;
    const id = setTimeout(() => {
      api.admin.products({ search: search.trim(), limit: 6 }).then(
        (r) => alive && setProducts(r.items),
        () => alive && setProducts([]),
      );
    }, 250);
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [api, search, product]);

  useEffect(() => {
    if (!product) return;
    let alive = true;
    api.admin.variants.list(product.id).then(
      (v) => {
        if (!alive) return;
        setVariants(v);
        setVariantId(v[0]?.id ?? '');
      },
      (e) => alive && setError(e),
    );
    return () => {
      alive = false;
    };
  }, [api, product]);

  const variant = variants.find((v) => v.id === variantId);
  const qty = Number(minQty);
  const unit = Number(price);

  function validate() {
    const e: Record<string, string> = {};
    if (!variantId) e.variant = t('pickVariant');
    if (!Number.isInteger(qty) || qty < 2) e.minQty = t('qtyInvalid');
    if (!Number.isInteger(unit) || unit < 1) e.price = t('priceInvalid');
    else if (variant?.priceVnd != null && unit >= variant.priceVnd) e.price = t('priceAboveRetail');
    setErrs(e);
    return Object.keys(e).length === 0;
  }

  async function submit() {
    if (!validate()) return;
    setBusy(true);
    setError(null);
    try {
      await api.admin.wholesale.set({ variantId, minQty: qty, unitPriceVnd: unit });
      await onDone();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  const off = variant && Number.isInteger(unit) ? belowRetail(unit, variant.priceVnd) : null;

  return (
    <WideModal
      title={t('createTitle')}
      lead={t('createLead')}
      confirmLabel={t('createSubmit')}
      cancelLabel={t('cancel')}
      busy={busy}
      onConfirm={() => void submit()}
      onCancel={onClose}
      form={
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {product ? (
            <p className="mb-3 mt-0 flex items-center justify-between gap-2 rounded-control bg-green-soft px-3 py-2 text-[13px] font-semibold">
              <span className="min-w-0 break-words">{product.displayName}</span>
              <button
                type="button"
                className="shrink-0 text-green underline"
                onClick={() => {
                  setProduct(null);
                  setVariants([]);
                  setVariantId('');
                }}
              >
                {t('change')}
              </button>
            </p>
          ) : (
            <>
              <Field id="ws-prod" label={t('product')} hint={t('productHint')}>
                {(a) => (
                  <TextInput
                    {...a}
                    value={search}
                    maxLength={100}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                )}
              </Field>
              {products.length > 0 ? (
                <ul className="m-0 mb-3 grid list-none gap-1 p-0">
                  {products.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => setProduct(p)}
                        className="min-h-tap w-full rounded-control border border-line bg-surface px-3 text-left text-[13px] font-semibold hover:bg-green-mint"
                      >
                        {p.displayName}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          )}
          {product ? (
            <Field id="ws-var" label={t('variant')} error={errs.variant}>
              {(a) => (
                <SelectInput
                  {...a}
                  value={variantId}
                  onChange={(e) => setVariantId(e.target.value)}
                >
                  {variants.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.sku} · {v.packLabel}
                      {v.priceVnd != null ? ` · ${money(v.priceVnd)}` : ` · ${t('noRetail')}`}
                    </option>
                  ))}
                </SelectInput>
              )}
            </Field>
          ) : null}
          <Field id="ws-qty" label={t('minQty')} hint={t('minQtyHint')} error={errs.minQty}>
            {(a) => (
              <TextInput
                {...a}
                inputMode="numeric"
                value={minQty}
                onChange={(e) => setMinQty(e.target.value)}
              />
            )}
          </Field>
          <Field id="ws-price" label={t('unitPrice')} hint={t('unitPriceHint')} error={errs.price}>
            {(a) => (
              <TextInput
                {...a}
                inputMode="numeric"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
            )}
          </Field>
          {error ? <ActionError error={error} onRetry={() => void submit()} /> : null}
        </form>
      }
      aside={
        <>
          <p className="m-0 mb-2 text-[13px] font-extrabold">{t('summary')}</p>
          {variant ? (
            <dl className="m-0 grid gap-2 text-[13px]">
              <div>
                <dt className="text-muted">{t('retailNow')}</dt>
                <dd className="m-0 font-semibold">
                  {variant.priceVnd == null ? t('noRetail') : money(variant.priceVnd)}
                </dd>
              </div>
              {off ? (
                <div>
                  <dt className="text-muted">{t('saving')}</dt>
                  <dd className="m-0 font-semibold text-green">{t('below', { p: off })}</dd>
                </div>
              ) : null}
            </dl>
          ) : (
            <p className="m-0 text-[13px] text-muted">{t('pickFirst')}</p>
          )}
          <p className="m-0 mt-3 text-[12px] text-muted">{t('replaceNote')}</p>
        </>
      }
    />
  );
}
