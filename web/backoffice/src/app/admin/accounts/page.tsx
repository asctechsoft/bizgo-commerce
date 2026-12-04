'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  ApiError,
  checkName,
  isEmail,
  type StaffRoleCode,
  type StaffRoleInfo,
  type StaffUser,
} from '@bizgo/contracts';
import { Badge, Button, EmptyState, Field, Loader, SelectInput, TextInput } from '@bizgo/ui-web';
import { ActionError } from '@/components/ActionError';
import { AdminShell } from '@/components/AdminShell';
import { AuthGate, useBackoffice } from '@/components/AuthGate';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { dateTimeText } from '@/lib/format';
import { useNotify } from '@/lib/use-notify';

type Dialog =
  | { kind: 'create' }
  | { kind: 'edit'; user: StaffUser }
  | { kind: 'lock' | 'unlock' | 'reset'; user: StaffUser }
  | { kind: 'secret'; name: string; email: string; password: string };

const ROLE_ORDER: StaffRoleCode[] = [
  'OWNER',
  'SALES_CS',
  'ACCOUNTANT',
  'WAREHOUSE',
  'FACTORY_MANAGER',
  'FACTORY_STAFF',
];

function Accounts() {
  const t = useTranslations('accounts');
  const tr = useTranslations('accounts.roles');
  const { api, session } = useBackoffice();
  const notify = useNotify();
  const [rows, setRows] = useState<StaffUser[] | null>(null);
  const [roles, setRoles] = useState<StaffRoleInfo[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);
  // create / edit form
  const [form, setForm] = useState({
    email: '',
    displayName: '',
    roleCode: 'SALES_CS' as StaffRoleCode,
  });
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      const [users, catalogue] = await Promise.all([
        api.admin.staff.list(),
        api.admin.staff.roles(),
      ]);
      setRows(users);
      setRoles(catalogue);
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, [api]);
  useEffect(() => {
    void load();
  }, [load]);

  function close() {
    setDialog(null);
    setActionError(null);
    setFormErrors({});
  }

  function openCreate() {
    setForm({ email: '', displayName: '', roleCode: 'SALES_CS' });
    setFormErrors({});
    setActionError(null);
    setDialog({ kind: 'create' });
  }

  function openEdit(user: StaffUser) {
    setForm({
      email: user.email ?? '',
      displayName: user.displayName,
      roleCode: user.role ?? 'SALES_CS',
    });
    setFormErrors({});
    setActionError(null);
    setDialog({ kind: 'edit', user });
  }

  /** Runs one write; on success reloads the list, on failure keeps the dialog open with the reason. */
  async function run(action: () => Promise<Dialog | null>) {
    setBusy(true);
    setActionError(null);
    try {
      const next = await action();
      setDialog(next);
      await load();
    } catch (e) {
      setActionError(e);
      notify.fail(e);
    } finally {
      setBusy(false);
    }
  }

  function validate(): boolean {
    const errs: Record<string, string> = {};
    if (dialog?.kind === 'create' && !isEmail(form.email)) errs.email = t('emailInvalid');
    if (checkName(form.displayName)) errs.displayName = t('nameInvalid');
    setFormErrors(errs);
    if (Object.keys(errs).length) notify.invalid();
    return Object.keys(errs).length === 0;
  }

  function confirm() {
    if (!dialog) return;
    if (dialog.kind === 'create') {
      if (!validate()) return;
      void run(async () => {
        const r = await api.admin.staff.create({
          email: form.email.trim(),
          displayName: form.displayName.trim(),
          roleCode: form.roleCode,
        });
        notify.ok('staffCreated');
        return {
          kind: 'secret',
          name: r.user.displayName,
          email: r.user.email ?? form.email.trim(),
          password: r.temporaryPassword,
        };
      });
    } else if (dialog.kind === 'edit') {
      if (!validate()) return;
      const u = dialog.user;
      void run(async () => {
        await api.admin.staff.update(u.id, {
          displayName: form.displayName.trim(),
          ...(form.roleCode !== u.role ? { roleCode: form.roleCode } : {}),
        });
        notify.ok('staffUpdated');
        return null;
      });
    } else if (dialog.kind === 'lock' || dialog.kind === 'unlock') {
      const { kind, user } = dialog;
      void run(async () => {
        if (kind === 'lock') await api.admin.staff.lock(user.id);
        else await api.admin.staff.unlock(user.id);
        notify.ok(kind === 'lock' ? 'staffLocked' : 'staffUnlocked');
        return null;
      });
    } else if (dialog.kind === 'reset') {
      const u = dialog.user;
      void run(async () => {
        const r = await api.admin.staff.resetPassword(u.id);
        notify.ok('staffPasswordReset');
        return {
          kind: 'secret',
          name: u.displayName,
          email: u.email ?? '',
          password: r.temporaryPassword,
        };
      });
    } else {
      close();
    }
  }

  if (error instanceof ApiError && error.status === 403) {
    return (
      <AdminShell>
        <h1 className="m-0 text-2xl font-extrabold">{t('title')}</h1>
        <div className="mt-4">
          <EmptyState title={t('forbidden')} />
        </div>
      </AdminShell>
    );
  }

  const roleInfo = (code: string | null) => roles.find((r) => r.code === code);
  const toneOfStatus = (s: string) =>
    s === 'ACTIVE' ? 'green' : s === 'SUSPENDED' ? 'danger' : 'neutral';

  return (
    <AdminShell>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="m-0 text-2xl font-extrabold">{t('title')}</h1>
          <p className="m-0 mt-1 text-[13px] text-muted">{t('subtitle')}</p>
        </div>
        <Button onClick={openCreate}>{t('add')}</Button>
      </div>

      {error ? (
        <div className="mt-4">
          <ActionError error={error} onRetry={() => void load()} />
        </div>
      ) : null}
      {!rows && !error ? <Loader variant="section" /> : null}
      {rows && rows.length === 0 ? (
        <div className="mt-4">
          <EmptyState title={t('empty')} />
        </div>
      ) : null}

      <ul className="m-0 mt-4 grid list-none gap-3 p-0">
        {rows?.map((u) => {
          const self = u.id === session.user.id;
          const info = roleInfo(u.role);
          return (
            <li key={u.id} className="rounded-card border border-line bg-white p-4 text-[13px]">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="m-0 flex flex-wrap items-center gap-2 text-[15px] font-extrabold">
                    <span className="break-words">{u.displayName}</span>
                    {self ? <Badge tone="neutral">{t('you')}</Badge> : null}
                  </p>
                  <p className="m-0 mt-0.5 break-all text-muted">{u.email ?? t('noEmail')}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Badge tone="green">{u.role ? tr(u.role) : '—'}</Badge>
                  <Badge tone={toneOfStatus(u.status)}>{t(`status.${u.status}`)}</Badge>
                  {u.mustChangePassword ? <Badge tone="orange">{t('mustChange')}</Badge> : null}
                  {info?.mfaRequired ? (
                    <Badge tone={u.mfaEnrolled ? 'green' : 'orange'}>
                      {u.mfaEnrolled ? t('mfaOn') : t('mfaPending')}
                    </Badge>
                  ) : null}
                </div>
              </div>
              <p className="m-0 mt-2 text-[12px] text-muted">
                {t('lastLogin')}: {u.lastLoginAt ? dateTimeText(u.lastLoginAt) : t('never')}
                {info ? ` · ${t(`realm.${info.realm}`)}` : ''}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="ghost" disabled={self} onClick={() => openEdit(u)}>
                  {t('edit')}
                </Button>
                <Button
                  variant="ghost"
                  disabled={self || u.status !== 'ACTIVE'}
                  onClick={() => setDialog({ kind: 'reset', user: u })}
                >
                  {t('resetPassword')}
                </Button>
                {u.status === 'SUSPENDED' ? (
                  <Button variant="ghost" onClick={() => setDialog({ kind: 'unlock', user: u })}>
                    {t('unlock')}
                  </Button>
                ) : (
                  <Button
                    variant="ghost"
                    disabled={self || u.status !== 'ACTIVE'}
                    onClick={() => setDialog({ kind: 'lock', user: u })}
                  >
                    {t('lock')}
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {roles.length ? (
        <section className="mt-6" aria-labelledby="roles-h">
          <h2 id="roles-h" className="m-0 text-lg font-extrabold">
            {t('rolesTitle')}
          </h2>
          <ul className="m-0 mt-3 grid list-none gap-3 p-0 sm:grid-cols-2">
            {ROLE_ORDER.map((code) => {
              const r = roleInfo(code);
              if (!r) return null;
              return (
                <li key={code} className="rounded-card border border-line bg-white p-4 text-[13px]">
                  <p className="m-0 flex flex-wrap items-center gap-2 font-extrabold">
                    {tr(code)}
                    <Badge tone="neutral">{t(`realm.${r.realm}`)}</Badge>
                    {r.mfaRequired ? <Badge tone="orange">{t('mfaRequired')}</Badge> : null}
                  </p>
                  <p className="m-0 mt-1 text-muted">{t(`roleText.${code}`)}</p>
                  <p className="m-0 mt-1 text-[11px] text-muted">
                    {t('permissionCount', { n: r.permissions.length })}
                  </p>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {dialog && (dialog.kind === 'create' || dialog.kind === 'edit') ? (
        <ConfirmDialog
          title={dialog.kind === 'create' ? t('createTitle') : t('editTitle')}
          confirmLabel={dialog.kind === 'create' ? t('createSubmit') : t('save')}
          cancelLabel={t('cancel')}
          busy={busy}
          onConfirm={confirm}
          onCancel={close}
        >
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              confirm();
            }}
          >
            {dialog.kind === 'create' ? (
              <Field id="st-email" label={t('email')} error={formErrors.email}>
                {(a) => (
                  <TextInput
                    {...a}
                    type="email"
                    value={form.email}
                    autoComplete="off"
                    maxLength={254}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                  />
                )}
              </Field>
            ) : (
              <p className="mb-3 mt-0 break-all text-muted">{dialog.user.email}</p>
            )}
            <Field id="st-name" label={t('name')} error={formErrors.displayName}>
              {(a) => (
                <TextInput
                  {...a}
                  value={form.displayName}
                  maxLength={100}
                  onChange={(e) => setForm({ ...form, displayName: e.target.value })}
                />
              )}
            </Field>
            <Field id="st-role" label={t('role')} hint={t(`roleText.${form.roleCode}`)}>
              {(a) => (
                <SelectInput
                  {...a}
                  value={form.roleCode}
                  onChange={(e) => setForm({ ...form, roleCode: e.target.value as StaffRoleCode })}
                >
                  {ROLE_ORDER.map((code) => (
                    <option key={code} value={code}>
                      {tr(code)}
                    </option>
                  ))}
                </SelectInput>
              )}
            </Field>
            {dialog.kind === 'edit' && form.roleCode !== dialog.user.role ? (
              <p className="m-0 mb-2 text-[12px] font-semibold text-orange-deep">
                {t('roleChangeWarning')}
              </p>
            ) : null}
            {dialog.kind === 'create' ? (
              <p className="m-0 text-[12px] text-muted">{t('createHint')}</p>
            ) : null}
            {actionError ? <ActionError error={actionError} onRetry={confirm} /> : null}
          </form>
        </ConfirmDialog>
      ) : null}

      {dialog && (dialog.kind === 'lock' || dialog.kind === 'unlock' || dialog.kind === 'reset') ? (
        <ConfirmDialog
          title={t(`${dialog.kind}Title`)}
          confirmLabel={t(`${dialog.kind}Confirm`)}
          cancelLabel={t('cancel')}
          tone={dialog.kind === 'lock' ? 'orange' : 'primary'}
          busy={busy}
          onConfirm={confirm}
          onCancel={close}
        >
          <p className="m-0">{t(`${dialog.kind}Text`, { name: dialog.user.displayName })}</p>
          {actionError ? <ActionError error={actionError} onRetry={confirm} /> : null}
        </ConfirmDialog>
      ) : null}

      {dialog?.kind === 'secret' ? (
        <SecretDialog
          name={dialog.name}
          email={dialog.email}
          password={dialog.password}
          onClose={close}
        />
      ) : null}
    </AdminShell>
  );
}

/** One-time temporary password. It is never shown again: only a hash is stored. */
function SecretDialog({
  name,
  email,
  password,
  onClose,
}: {
  name: string;
  email: string;
  password: string;
  onClose: () => void;
}) {
  const t = useTranslations('accounts');
  const [copied, setCopied] = useState(false);
  const loginUrl =
    typeof window === 'undefined' ? '/admin/login' : `${window.location.origin}/admin/login`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
    } catch {
      setCopied(false); // clipboard blocked: the password stays selectable on screen
    }
  }

  return (
    <ConfirmDialog
      title={t('secretTitle')}
      confirmLabel={t('secretDone')}
      cancelLabel={t('cancel')}
      hideCancel
      onConfirm={onClose}
      onCancel={onClose}
    >
      <p className="m-0">{t('secretText', { name })}</p>
      <dl className="mb-0 mt-3 grid gap-2 rounded-control bg-green-soft p-3 text-[13px]">
        <div>
          <dt className="text-muted">{t('email')}</dt>
          <dd className="m-0 break-all font-semibold">{email}</dd>
        </div>
        <div>
          <dt className="text-muted">{t('tempPassword')}</dt>
          <dd className="m-0 select-all break-all font-mono text-[16px] font-bold">{password}</dd>
        </div>
        <div>
          <dt className="text-muted">{t('loginAt')}</dt>
          <dd className="m-0 break-all">{loginUrl}</dd>
        </div>
      </dl>
      <div className="mt-3">
        <Button variant="ghost" onClick={() => void copy()}>
          {copied ? t('copied') : t('copy')}
        </Button>
      </div>
      <p className="mb-0 mt-3 text-[12px] font-semibold text-orange-deep">{t('secretWarning')}</p>
    </ConfirmDialog>
  );
}

export default function AccountsPage() {
  return (
    <AuthGate realm="ADMIN">
      <Accounts />
    </AuthGate>
  );
}
