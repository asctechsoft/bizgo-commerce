'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import type { AdminFactory, StaffUser } from '@bizgo/contracts';
import { Badge, Button, EmptyState, Field, Skeleton, TextInput } from '@bizgo/ui-web';
import { ActionError } from '@/components/ActionError';
import { AdminShell } from '@/components/AdminShell';
import { AuthGate, useBackoffice } from '@/components/AuthGate';
import { Select } from '@/components/Select';
import { useNotify } from '@/lib/use-notify';

/**
 * Partner factories. The owner registers a factory, ties it to a warehouse and puts factory-role accounts to
 * work for it. Nothing is pre-filled: BizGo does not invent a factory (D03).
 */
function Factories() {
  const t = useTranslations('factories');
  const { api, session } = useBackoffice();
  const notify = useNotify();
  const canCreate = session.permissions.includes('settings:write');
  const canUsers = session.permissions.includes('user:manage');
  const [rows, setRows] = useState<AdminFactory[] | null>(null);
  const [warehouses, setWarehouses] = useState<{ id: string; code: string; name: string }[]>([]);
  const [staff, setStaff] = useState<StaffUser[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [formError, setFormError] = useState<unknown>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    api.admin.factories
      .list()
      .then((r) => {
        setRows(r);
        setError(null);
      })
      .catch(setError);
  }, [api]);
  useEffect(load, [load]);
  useEffect(() => {
    if (canCreate)
      api.admin.inventory
        .warehouses()
        .then(setWarehouses)
        .catch(() => setWarehouses([]));
    if (canUsers)
      api.admin.staff
        .list()
        .then(setStaff)
        .catch(() => setStaff([]));
  }, [api, canCreate, canUsers]);

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const input = {
      code: String(f.get('code') ?? '').trim(),
      name: String(f.get('name') ?? '').trim(),
      warehouseId: String(f.get('warehouseId') ?? ''),
    };
    if (
      input.code.length < 2 ||
      !/^[A-Za-z0-9_-]+$/.test(input.code) ||
      input.name.length < 2 ||
      !input.warehouseId
    ) {
      setFormError(new Error('invalid'));
      notify.invalid();
      return;
    }
    setBusy('new');
    setFormError(null);
    try {
      await api.admin.factories.create(input);
      form.reset();
      notify.ok('factorySaved');
      load();
    } catch (e2) {
      setFormError(e2);
      notify.fail(e2);
    } finally {
      setBusy(null);
    }
  }

  async function run(name: string, fn: () => Promise<unknown>, ok: string) {
    setBusy(name);
    try {
      await fn();
      notify.ok(ok);
      load();
    } catch (e) {
      notify.fail(e);
    } finally {
      setBusy(null);
    }
  }

  const factoryAccounts = staff.filter((s) =>
    s.roles.some((r) => r === 'FACTORY_MANAGER' || r === 'FACTORY_STAFF'),
  );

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
            <EmptyState
              title={t('empty')}
              description={canCreate ? t('emptyHint') : t('emptyAsk')}
            />
          ) : (
            <ul className="m-0 grid list-none gap-3 p-0">
              {rows.map((fa) => {
                const free = factoryAccounts.filter(
                  (s) => !fa.users.some((u) => u.userId === s.id),
                );
                return (
                  <li
                    key={fa.id}
                    className={`rounded-card border border-line bg-surface p-4 ${fa.isActive ? '' : 'opacity-70'}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <b className="text-[16px]">{fa.name}</b>
                        <span className="text-[13px] text-muted"> · {fa.code}</span>
                      </div>
                      <Badge tone={fa.isActive ? 'green' : 'neutral'}>
                        {fa.isActive ? t('active') : t('inactive')}
                      </Badge>
                    </div>
                    <p className="m-0 mt-1 text-[13px] text-muted">
                      {t('warehouse', { name: fa.warehouseName })}
                    </p>

                    <h3 className="mb-1 mt-3 text-[13px] font-bold">{t('users')}</h3>
                    {fa.users.length === 0 ? (
                      <p className="m-0 text-[13px] text-muted">{t('noUsers')}</p>
                    ) : (
                      <ul className="m-0 grid list-none gap-1 p-0 text-[13px]">
                        {fa.users.map((u) => (
                          <li key={u.userId} className="flex items-center justify-between gap-2">
                            <span>
                              {u.displayName}
                              <span className="text-muted">
                                {' '}
                                · {u.roles.map((r) => t(`role.${r}`)).join(', ')}
                              </span>
                            </span>
                            {canUsers ? (
                              <Button
                                variant="ghost"
                                loading={busy === `rm-${u.userId}`}
                                disabled={busy !== null}
                                onClick={() =>
                                  void run(
                                    `rm-${u.userId}`,
                                    () => api.admin.factories.removeUser(fa.id, u.userId),
                                    'factoryUserRemoved',
                                  )
                                }
                              >
                                {t('removeUser')}
                              </Button>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    )}

                    <div className="mt-3 flex flex-wrap items-end gap-2">
                      {canUsers && free.length > 0 ? (
                        <form
                          className="flex flex-wrap items-end gap-2"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const uid = String(new FormData(e.currentTarget).get('userId') ?? '');
                            if (uid)
                              void run(
                                `add-${fa.id}`,
                                () => api.admin.factories.assignUser(fa.id, uid),
                                'factoryUserAdded',
                              );
                          }}
                        >
                          <Select name="userId" defaultValue="" aria-label={t('addUser')}>
                            <option value="" disabled>
                              {t('addUser')}
                            </option>
                            {free.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.displayName}
                              </option>
                            ))}
                          </Select>
                          <Button
                            type="submit"
                            disabled={busy !== null}
                            loading={busy === `add-${fa.id}`}
                          >
                            {t('assignUser')}
                          </Button>
                        </form>
                      ) : null}
                      {canCreate ? (
                        <Button
                          variant="ghost"
                          loading={busy === `toggle-${fa.id}`}
                          disabled={busy !== null}
                          onClick={() =>
                            void run(
                              `toggle-${fa.id}`,
                              () => api.admin.factories.update(fa.id, { isActive: !fa.isActive }),
                              fa.isActive ? 'factoryDeactivated' : 'factoryActivated',
                            )
                          }
                        >
                          {fa.isActive ? t('deactivate') : t('activate')}
                        </Button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {canCreate ? (
          <form
            onSubmit={(e) => void create(e)}
            noValidate
            className="grid gap-3 rounded-card border border-line bg-surface p-4"
          >
            <h2 className="m-0 text-[16px] font-extrabold">{t('new')}</h2>
            {formError ? <ActionError error={formError} /> : null}
            <Field id="f-code" label={t('code')} hint={t('codeHint')}>
              {(f) => <TextInput {...f} name="code" required maxLength={40} />}
            </Field>
            <Field id="f-name" label={t('name')}>
              {(f) => <TextInput {...f} name="name" required maxLength={120} />}
            </Field>
            <Field
              id="f-wh"
              label={t('warehouseLabel')}
              hint={warehouses.length === 0 ? t('noWarehouse') : undefined}
            >
              {(f) => (
                <Select {...f} name="warehouseId" required defaultValue="">
                  <option value="" disabled>
                    {t('warehousePick')}
                  </option>
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <div>
              <Button type="submit" loading={busy === 'new'} disabled={busy !== null}>
                {t('create')}
              </Button>
            </div>
          </form>
        ) : null}
      </div>
    </AdminShell>
  );
}

export default function FactoriesPage() {
  return (
    <AuthGate realm="ADMIN">
      <Factories />
    </AuthGate>
  );
}
