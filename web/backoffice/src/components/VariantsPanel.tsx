'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import type { AdminVariant, GateItem } from '@bizgo/contracts';
import { Badge, Button, Field, TextInput } from '@bizgo/ui-web';
import { ActionError } from './ActionError';
import { useBackoffice } from './AuthGate';
import { PackagingFields } from './PackagingFields';
import { emptyPack, packError, toVariantFields, type PackValue } from '@/lib/packaging';
import { useNotify } from '@/lib/use-notify';
import { vndText } from '@/lib/format';

function VariantRow({ v, reload }: { v: AdminVariant; reload: () => void }) {
  const t = useTranslations('variants');
  const { api } = useBackoffice();
  const notify = useNotify();
  const [gate, setGate] = useState<{ ready: boolean; items: GateItem[] } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [retry, setRetry] = useState<(() => Promise<void>) | null>(null);
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);

  const run = useCallback(
    async (fn: () => Promise<unknown>, after?: () => void, done?: string) => {
      const attempt = async () => {
        setBusy(true);
        setError(null);
        setOk(false);
        try {
          await fn();
          setOk(true);
          if (done) notify.ok(done);
          after?.();
        } catch (e) {
          setError(e);
          notify.fail(e);
        } finally {
          setBusy(false);
        }
      };
      setRetry(() => attempt);
      await attempt();
    },
    [notify],
  );

  async function checkGate() {
    await run(
      async () => setGate(await api.admin.variants.readiness(v.id)),
      undefined,
      'readinessChecked',
    );
  }

  function money(field: 'price' | 'cost') {
    return (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const form = e.currentTarget;
      const data = new FormData(form);
      const raw = String(data.get(field) ?? '').trim();
      if (!/^\d+$/.test(raw)) {
        setError(new Error('invalid'));
        return;
      }
      const n = Number(raw);
      // Original price is optional; the server re-checks that it is higher than the price.
      const rawCompare = String(data.get('compareAt') ?? '').trim();
      if (field === 'price' && rawCompare !== '' && !/^\d+$/.test(rawCompare)) {
        setError(new Error('invalid'));
        return;
      }
      const compareAt = field === 'price' && rawCompare !== '' ? Number(rawCompare) : undefined;
      void run(
        () =>
          field === 'price'
            ? api.admin.variants.setPrice({
                variantId: v.id,
                unitPriceVnd: n,
                ...(compareAt === undefined ? {} : { compareAtVnd: compareAt }),
              })
            : api.admin.variants.setCost({ variantId: v.id, costVnd: n }),
        () => {
          form.reset();
          setGate(null);
          if (field === 'price') reload();
        },
        field === 'price' ? 'variantPrice' : 'variantCost',
      );
    };
  }

  return (
    <li className="rounded-card border border-line bg-surface p-4 text-[13px]">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="text-[14px]">{v.sku}</strong>
        <span>{v.packLabel}</span>
        <Badge tone={v.status === 'ACTIVE' ? 'green' : 'neutral'}>{v.status}</Badge>
        <code className="text-[11px] text-muted">{v.id}</code>
        {v.isTest ? <Badge tone="orange">{t('test')}</Badge> : null}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => void checkGate()} disabled={busy}>
          {t('readiness')}
        </Button>
        {gate?.ready && v.status !== 'ACTIVE' ? (
          <Button
            loading={busy}
            onClick={() =>
              void run(
                () => api.admin.variants.publish(v.id),
                () => reload(),
                'variantPublished',
              )
            }
          >
            {t('publish')}
          </Button>
        ) : null}
      </div>
      {gate ? (
        <div className="mt-3" aria-live="polite">
          <p className={`m-0 font-bold ${gate.ready ? 'text-green' : 'text-danger'}`}>
            {gate.ready ? t('ready') : t('notReady')}
          </p>
          <ul className="m-0 mt-1 list-none p-0">
            {gate.items.map((i) => (
              <li key={i.item}>
                <span aria-hidden="true">{i.ok ? '✅' : '❌'}</span> {i.message}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="m-0 mt-3" aria-live="polite">
        <strong>{t('currentPrice')}: </strong>
        {v.priceVnd === null ? (
          t('noPrice')
        ) : (
          <>
            {vndText(v.priceVnd)}
            {v.compareAtVnd !== null ? (
              <>
                {' '}
                <s className="text-muted">{vndText(v.compareAtVnd)}</s>{' '}
                {v.discountPercent !== null ? (
                  <Badge tone="orange">{t('discountOff', { n: v.discountPercent })}</Badge>
                ) : null}
              </>
            ) : null}
          </>
        )}
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <form onSubmit={money('price')} noValidate>
          <Field id={`price-${v.id}`} label={t('price')}>
            {(a) => <TextInput {...a} name="price" inputMode="numeric" maxLength={15} />}
          </Field>
          <Field id={`compare-${v.id}`} label={t('compareAt')} hint={t('compareAtHint')}>
            {(a) => <TextInput {...a} name="compareAt" inputMode="numeric" maxLength={15} />}
          </Field>
          <Button type="submit" variant="ghost" disabled={busy}>
            {t('setPrice')}
          </Button>
        </form>
        <form onSubmit={money('cost')} noValidate>
          <Field id={`cost-${v.id}`} label={t('cost')}>
            {(a) => <TextInput {...a} name="cost" inputMode="numeric" maxLength={15} />}
          </Field>
          <Button type="submit" variant="ghost" disabled={busy}>
            {t('setCost')}
          </Button>
        </form>
      </div>
      {error ? (
        <ActionError error={error} {...(retry ? { onRetry: () => void retry() } : {})} />
      ) : null}
      {ok ? (
        <p role="status" className="mb-0 mt-2 font-semibold text-green">
          {t('saved')}
        </p>
      ) : null}
    </li>
  );
}

export function VariantsPanel({
  productId,
  productName = '',
}: {
  productId: string;
  /** Used only to suggest a SKU for the new packaging type. */
  productName?: string;
}) {
  const t = useTranslations('variants');
  const { api } = useBackoffice();
  const notify = useNotify();
  const [items, setItems] = useState<AdminVariant[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [createError, setCreateError] = useState<unknown>(null);
  const [pack, setPack] = useState<PackValue>(emptyPack());

  const load = useCallback(() => {
    api.admin.variants
      .list(productId)
      .then((r) => {
        setItems(r);
        setError(null);
      })
      .catch(setError);
  }, [api, productId]);
  useEffect(load, [load]);

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (packError(pack)) {
      setCreateError(new Error('invalid'));
      notify.invalid();
      return;
    }
    setBusy(true);
    setCreateError(null);
    try {
      const manufacturer = String(f.get('manufacturer') ?? '').trim();
      const responsibleEntity = String(f.get('responsibleEntity') ?? '').trim();
      await api.admin.variants.create({
        productId,
        ...toVariantFields(pack),
        ...(manufacturer ? { manufacturer } : {}),
        ...(responsibleEntity ? { responsibleEntity } : {}),
      });
      setOpen(false);
      setPack(emptyPack());
      notify.ok('variantCreated');
      load();
    } catch (e2) {
      setCreateError(e2);
      notify.fail(e2);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="var-h" className="mt-4">
      <div className="flex items-center justify-between gap-3">
        <h2 id="var-h" className="m-0 text-[15px] font-bold">
          {t('title')}
        </h2>
        <Button variant="secondary" onClick={() => setOpen((o) => !o)}>
          {t('add')}
        </Button>
      </div>
      {open ? (
        <form
          onSubmit={create}
          noValidate
          className="mt-3 rounded-card border border-line bg-surface p-4"
        >
          {createError ? <ActionError error={createError} /> : null}
          <PackagingFields
            idPrefix="v"
            value={pack}
            productName={productName}
            onChange={(next) => setPack(next)}
          />
          <Field id="v-m" label={t('manufacturer')}>
            {(a) => <TextInput {...a} name="manufacturer" maxLength={200} />}
          </Field>
          <Field id="v-r" label={t('responsibleEntity')}>
            {(a) => <TextInput {...a} name="responsibleEntity" maxLength={200} />}
          </Field>
          <Button type="submit" loading={busy}>
            {t('save')}
          </Button>
        </form>
      ) : null}
      <div className="mt-3" aria-live="polite">
        {error ? (
          <ActionError error={error} onRetry={load} />
        ) : items && items.length === 0 ? (
          <p className="text-[13px] text-muted">{t('empty')}</p>
        ) : (
          <ul className="m-0 grid list-none gap-3 p-0">
            {(items ?? []).map((v) => (
              <VariantRow key={v.id} v={v} reload={load} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
