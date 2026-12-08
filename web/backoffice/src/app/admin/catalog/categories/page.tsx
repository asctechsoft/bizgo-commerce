'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import type { AdminCategory } from '@bizgo/contracts';
import { Badge, Button, EmptyState, Field, Skeleton, TextInput } from '@bizgo/ui-web';
import { ActionError } from '@/components/ActionError';
import { AdminShell } from '@/components/AdminShell';
import { AuthGate, useBackoffice } from '@/components/AuthGate';
import { useNotify } from '@/lib/use-notify';

/** Product categories (nhóm hàng): add, rename, reorder, show/hide. Never deleted: products reference them. */
function Categories() {
  const t = useTranslations('categories');
  const { api } = useBackoffice();
  const notify = useNotify();
  const [rows, setRows] = useState<AdminCategory[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [formError, setFormError] = useState<unknown>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [editError, setEditError] = useState<unknown>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    api.admin
      .categories()
      .then((r) => {
        setRows(r);
        setError(null);
      })
      .catch(setError);
  }, [api]);
  useEffect(load, [load]);

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const name = String(new FormData(form).get('name') ?? '').trim();
    if (name.length < 2) {
      setFormError(new Error('invalid'));
      notify.invalid();
      return;
    }
    setBusy('new');
    setFormError(null);
    try {
      await api.admin.createCategory({ name });
      form.reset();
      notify.ok('categorySaved');
      load();
    } catch (e2) {
      setFormError(e2);
      notify.fail(e2);
    } finally {
      setBusy(null);
    }
  }

  async function save(e: FormEvent<HTMLFormElement>, c: AdminCategory) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const displayName = String(f.get('displayName') ?? '').trim();
    const order = Number(String(f.get('sortOrder') ?? '').trim());
    if (displayName.length < 2 || !Number.isInteger(order) || order < 0) {
      setEditError(new Error('invalid'));
      notify.invalid();
      return;
    }
    setBusy(c.id);
    setEditError(null);
    try {
      await api.admin.updateCategory(c.id, { displayName, sortOrder: order });
      setEditId(null);
      notify.ok('categorySaved');
      load();
    } catch (e2) {
      setEditError(e2);
      notify.fail(e2);
    } finally {
      setBusy(null);
    }
  }

  async function toggle(c: AdminCategory) {
    const next = c.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
    setBusy(c.id);
    try {
      await api.admin.updateCategory(c.id, { status: next });
      notify.ok(next === 'ACTIVE' ? 'categoryShown' : 'categoryHidden');
      load();
    } catch (e2) {
      notify.fail(e2);
    } finally {
      setBusy(null);
    }
  }

  return (
    <AdminShell>
      <h1 className="m-0 text-2xl font-extrabold">{t('title')}</h1>
      <p className="mb-0 mt-1 max-w-[70ch] text-[13px] text-muted">{t('intro')}</p>

      <div className="mt-5 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div aria-live="polite">
          {error ? (
            <ActionError error={error} onRetry={load} />
          ) : !rows ? (
            <Skeleton className="h-40" />
          ) : rows.length === 0 ? (
            <EmptyState title={t('empty')} />
          ) : (
            <ul className="m-0 grid list-none gap-3 p-0">
              {rows.map((c) => (
                <li
                  key={c.id}
                  className={`rounded-card border border-line bg-surface p-4 ${c.status === 'ACTIVE' ? '' : 'opacity-70'}`}
                >
                  {editId === c.id ? (
                    <form onSubmit={(e) => void save(e, c)} noValidate>
                      {editError ? <ActionError error={editError} /> : null}
                      <Field id={`n-${c.id}`} label={t('name')}>
                        {(f) => (
                          <TextInput
                            {...f}
                            name="displayName"
                            maxLength={120}
                            defaultValue={c.displayName}
                            required
                          />
                        )}
                      </Field>
                      <Field id={`o-${c.id}`} label={t('order')} hint={t('orderHint')}>
                        {(f) => (
                          <TextInput
                            {...f}
                            name="sortOrder"
                            inputMode="numeric"
                            maxLength={5}
                            defaultValue={String(c.sortOrder)}
                            required
                          />
                        )}
                      </Field>
                      <div className="flex gap-2">
                        <Button type="submit" loading={busy === c.id}>
                          {t('save')}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => {
                            setEditId(null);
                            setEditError(null);
                          }}
                        >
                          {t('cancel')}
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="m-0 flex flex-wrap items-center gap-2 text-[15px] font-extrabold">
                          {c.displayName}
                          <Badge tone={c.status === 'ACTIVE' ? 'green' : 'neutral'}>
                            {c.status === 'ACTIVE' ? t('shown') : t('hidden')}
                          </Badge>
                        </p>
                        <p className="m-0 mt-1 text-[12px] text-muted">
                          {t('meta', { n: c.productCount, order: c.sortOrder })} ·{' '}
                          <Link
                            href={`/admin/catalog/products?category=${c.slug}`}
                            className="font-semibold text-green"
                          >
                            {t('viewProducts')}
                          </Link>
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <Button
                          variant="ghost"
                          disabled={busy !== null}
                          onClick={() => {
                            setEditId(c.id);
                            setEditError(null);
                          }}
                        >
                          {t('edit')}
                        </Button>
                        <Button
                          variant="ghost"
                          loading={busy === c.id}
                          disabled={busy !== null}
                          onClick={() => void toggle(c)}
                        >
                          {c.status === 'ACTIVE' ? t('hide') : t('show')}
                        </Button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <form
          onSubmit={create}
          noValidate
          className="rounded-card border border-line bg-surface p-4"
        >
          <h2 className="mt-0 text-[15px] font-bold">{t('add')}</h2>
          {formError ? <ActionError error={formError} /> : null}
          <Field id="cat-name" label={t('name')} hint={t('nameHint')}>
            {(f) => <TextInput {...f} name="name" maxLength={120} required />}
          </Field>
          <Button type="submit" loading={busy === 'new'}>
            {t('create')}
          </Button>
        </form>
      </div>
    </AdminShell>
  );
}

export default function CategoriesPage() {
  return (
    <AuthGate realm="ADMIN">
      <Categories />
    </AuthGate>
  );
}
