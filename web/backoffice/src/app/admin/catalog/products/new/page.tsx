'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import type { AdminCategory } from '@bizgo/contracts';
import { Button, Field, Skeleton, TextInput } from '@bizgo/ui-web';
import { ActionError } from '@/components/ActionError';
import { AdminShell } from '@/components/AdminShell';
import { AuthGate, useBackoffice } from '@/components/AuthGate';
import { PackagingFields } from '@/components/PackagingFields';
import { emptyPack, packError, toVariantFields, updatePack, type PackValue } from '@/lib/packaging';
import { useNotify } from '@/lib/use-notify';
import { Select } from '@/components/Select';

interface PackRow {
  key: number;
  v: PackValue;
}

/**
 * Add a product plus its packaging types (one variant per way it is packed and sold). Product and variants
 * start DRAFT: prices and stock are added next, and the SKU gate decides when it can be sold.
 */
function NewProduct() {
  const t = useTranslations('newProduct');
  const { api } = useBackoffice();
  const notify = useNotify();
  const router = useRouter();
  const [categories, setCategories] = useState<AdminCategory[] | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<PackRow[]>([{ key: 1, v: emptyPack() }]);
  const [name, setName] = useState('');
  const [nextKey, setNextKey] = useState(2);

  useEffect(() => {
    api.admin.categories().then(setCategories).catch(setLoadError);
  }, [api]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const displayName = String(f.get('displayName') ?? '').trim();
    const categoryId = String(f.get('categoryId') ?? '').trim();
    const displayNote = String(f.get('displayNote') ?? '').trim();

    // a row is "in use" once staff touched it; then unit, name and SKU must be valid
    const used = rows.filter(
      (r) => r.v.unit || r.v.amount || r.v.storageClass || r.v.labelTouched || r.v.skuTouched,
    );
    const skus = used.map((r) => r.v.sku.trim().toLowerCase());
    if (
      displayName.length < 2 ||
      !categoryId ||
      used.some((r) => packError(r.v)) ||
      new Set(skus).size !== skus.length
    ) {
      setError(new Error('invalid'));
      notify.invalid();
      return;
    }
    const packs = used.map((r) => toVariantFields(r.v));

    setBusy(true);
    setError(null);
    let productId: string;
    try {
      productId = (
        await api.admin.createProduct({
          categoryId,
          displayName,
          ...(displayNote ? { displayNote } : {}),
        })
      ).id;
    } catch (e2) {
      setError(e2);
      notify.fail(e2);
      setBusy(false);
      return;
    }
    // the product exists now: add packaging one by one and stop at the first failure so nothing is half-hidden
    for (const p of packs) {
      try {
        await api.admin.variants.create({ productId, ...p });
      } catch (e2) {
        notify.fail(e2);
        notify.info(t('partial', { sku: p.sku }));
        router.push(`/admin/catalog/products/${productId}`);
        return;
      }
    }
    notify.ok('productCreated');
    router.push(`/admin/catalog/products/${productId}`);
  }

  return (
    <AdminShell>
      <nav aria-label={t('breadcrumb')} className="text-[13px] text-muted">
        <Link href="/admin/catalog/products" className="hover:text-green">
          {t('back')}
        </Link>
      </nav>
      <h1 className="m-0 mt-2 text-2xl font-extrabold">{t('title')}</h1>
      <p className="mb-0 mt-1 max-w-[70ch] text-[13px] text-muted">{t('intro')}</p>

      {loadError ? (
        <ActionError error={loadError} />
      ) : !categories ? (
        <Skeleton className="mt-5 h-40" />
      ) : (
        <form onSubmit={submit} noValidate className="mt-5 grid max-w-3xl gap-5">
          {error ? <ActionError error={error} /> : null}

          <section className="rounded-card border border-line bg-surface p-4">
            <h2 className="mt-0 text-[15px] font-bold">{t('infoTitle')}</h2>
            <Field id="np-name" label={t('name')}>
              {(a) => (
                <TextInput
                  {...a}
                  name="displayName"
                  maxLength={200}
                  required
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setRows(rows.map((r) => ({ ...r, v: updatePack(r.v, {}, e.target.value) })));
                  }}
                />
              )}
            </Field>
            <Field id="np-cat" label={t('category')} hint={t('categoryHint')}>
              {(a) => (
                <Select {...a} name="categoryId" required defaultValue="">
                  <option value="" disabled>
                    {t('pickCategory')}
                  </option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.displayName}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <p className="mt-0 text-[12px] text-muted">
              {t('noCategory')}{' '}
              <Link href="/admin/catalog/categories" className="font-semibold text-green">
                {t('manageCategories')}
              </Link>
            </p>
            <Field id="np-note" label={t('note')}>
              {(a) => <TextInput {...a} name="displayNote" maxLength={1000} />}
            </Field>
          </section>

          <section className="rounded-card border border-line bg-surface p-4">
            <h2 className="mt-0 text-[15px] font-bold">{t('packTitle')}</h2>
            <p className="mt-0 text-[12px] text-muted">{t('packHint')}</p>
            <ul className="m-0 grid list-none gap-4 p-0">
              {rows.map((r, i) => (
                <li key={r.key} className="rounded-control border border-line p-3">
                  <div className="flex items-center justify-between gap-2">
                    <b className="text-[13px]">{t('packN', { n: i + 1 })}</b>
                    {rows.length > 1 ? (
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => setRows(rows.filter((x) => x.key !== r.key))}
                      >
                        {t('removePack')}
                      </Button>
                    ) : null}
                  </div>
                  <PackagingFields
                    idPrefix={`p${r.key}`}
                    value={r.v}
                    productName={name}
                    onChange={(v) => setRows(rows.map((x) => (x.key === r.key ? { ...x, v } : x)))}
                  />
                </li>
              ))}
            </ul>
            <div className="mt-3">
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setRows([...rows, { key: nextKey, v: updatePack(emptyPack(), {}, name) }]);
                  setNextKey(nextKey + 1);
                }}
              >
                + {t('addPack')}
              </Button>
            </div>
          </section>

          <p className="m-0 text-[12px] text-muted">{t('afterNote')}</p>
          <div className="flex gap-2">
            <Button type="submit" loading={busy}>
              {t('create')}
            </Button>
            <Link
              href="/admin/catalog/products"
              className="inline-flex min-h-tap items-center rounded-control border border-line bg-surface px-4 text-[13px] font-bold"
            >
              {t('cancel')}
            </Link>
          </div>
        </form>
      )}
    </AdminShell>
  );
}

export default function NewProductPage() {
  return (
    <AuthGate realm="ADMIN">
      <NewProduct />
    </AuthGate>
  );
}
