'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import type { Carrier } from '@bizgo/contracts';
import { Badge, Button, EmptyState, Field, Skeleton, TextInput } from '@bizgo/ui-web';
import { ActionError } from '@/components/ActionError';
import { AdminShell } from '@/components/AdminShell';
import { AuthGate, useBackoffice } from '@/components/AuthGate';
import { ShippingTariffPanel } from '@/components/ShippingTariffPanel';
import { useNotify } from '@/lib/use-notify';

/** Shipping partners. Staff pick from this list when handing an order over; nothing is pre-filled. */
function Shipping() {
  const t = useTranslations('carriers');
  const { api, session } = useBackoffice();
  const notify = useNotify();
  const [rows, setRows] = useState<Carrier[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [formError, setFormError] = useState<unknown>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [editError, setEditError] = useState<unknown>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    api.admin.carriers
      .list()
      .then((r) => {
        setRows(r);
        setError(null);
      })
      .catch(setError);
  }, [api]);
  useEffect(load, [load]);

  const read = (f: FormData) => ({
    name: String(f.get('name') ?? '').trim(),
    phone: String(f.get('phone') ?? '').trim() || null,
    note: String(f.get('note') ?? '').trim() || null,
  });

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const input = read(new FormData(form));
    if (input.name.length < 2) {
      setFormError(new Error('invalid'));
      notify.invalid();
      return;
    }
    setBusy('new');
    setFormError(null);
    try {
      await api.admin.carriers.create(input);
      form.reset();
      notify.ok('carrierSaved');
      load();
    } catch (e2) {
      setFormError(e2);
      notify.fail(e2);
    } finally {
      setBusy(null);
    }
  }

  async function save(e: FormEvent<HTMLFormElement>, id: string) {
    e.preventDefault();
    const input = read(new FormData(e.currentTarget));
    if (input.name.length < 2) {
      setEditError(new Error('invalid'));
      notify.invalid();
      return;
    }
    setBusy(id);
    setEditError(null);
    try {
      await api.admin.carriers.update(id, input);
      setEditId(null);
      notify.ok('carrierSaved');
      load();
    } catch (e2) {
      setEditError(e2);
      notify.fail(e2);
    } finally {
      setBusy(null);
    }
  }

  async function toggle(c: Carrier) {
    setBusy(c.id);
    try {
      await api.admin.carriers.update(c.id, { isActive: !c.isActive });
      notify.ok(c.isActive ? 'carrierDeactivated' : 'carrierActivated');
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
      {session.permissions.includes('settings:write') ? <ShippingTariffPanel /> : null}

      <div className="mt-5 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div aria-live="polite">
          {error ? (
            <ActionError error={error} onRetry={load} />
          ) : !rows ? (
            <Skeleton className="h-40" />
          ) : rows.length === 0 ? (
            <EmptyState title={t('empty')} description={t('emptyHint')} />
          ) : (
            <ul className="m-0 grid list-none gap-3 p-0">
              {rows.map((c) => (
                <li
                  key={c.id}
                  className={`rounded-card border border-line bg-surface p-4 ${c.isActive ? '' : 'opacity-70'}`}
                >
                  {editId === c.id ? (
                    <form onSubmit={(e) => void save(e, c.id)} noValidate>
                      {editError ? <ActionError error={editError} /> : null}
                      <Field id={`e-name-${c.id}`} label={t('name')}>
                        {(f) => (
                          <TextInput
                            {...f}
                            name="name"
                            maxLength={80}
                            defaultValue={c.name}
                            required
                          />
                        )}
                      </Field>
                      <Field id={`e-phone-${c.id}`} label={t('phone')}>
                        {(f) => (
                          <TextInput
                            {...f}
                            name="phone"
                            maxLength={40}
                            defaultValue={c.phone ?? ''}
                          />
                        )}
                      </Field>
                      <Field id={`e-note-${c.id}`} label={t('note')}>
                        {(f) => (
                          <TextInput
                            {...f}
                            name="note"
                            maxLength={300}
                            defaultValue={c.note ?? ''}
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
                          {c.name}
                          <Badge tone={c.isActive ? 'green' : 'neutral'}>
                            {c.isActive ? t('active') : t('inactive')}
                          </Badge>
                        </p>
                        {c.phone ? <p className="m-0 mt-1 text-[13px]">{c.phone}</p> : null}
                        {c.note ? (
                          <p className="m-0 mt-1 text-[12px] text-muted">{c.note}</p>
                        ) : null}
                        <p className="m-0 mt-1 text-[12px] text-muted">
                          {t('shipments', { n: c.shipmentCount })}
                        </p>
                      </div>
                      {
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
                            {c.isActive ? t('deactivate') : t('activate')}
                          </Button>
                        </div>
                      }
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        {
          <form
            onSubmit={create}
            noValidate
            className="rounded-card border border-line bg-surface p-4"
          >
            <h2 className="mt-0 text-[15px] font-bold">{t('add')}</h2>
            {formError ? <ActionError error={formError} /> : null}
            <Field id="c-name" label={t('name')} hint={t('nameHint')}>
              {(f) => <TextInput {...f} name="name" maxLength={80} required />}
            </Field>
            <Field id="c-phone" label={t('phone')}>
              {(f) => <TextInput {...f} name="phone" maxLength={40} />}
            </Field>
            <Field id="c-note" label={t('note')}>
              {(f) => <TextInput {...f} name="note" maxLength={300} />}
            </Field>
            <Button type="submit" loading={busy === 'new'}>
              {t('create')}
            </Button>
          </form>
        }
      </div>
    </AdminShell>
  );
}

export default function ShippingPage() {
  return (
    <AuthGate realm="ADMIN">
      <Shipping />
    </AuthGate>
  );
}
