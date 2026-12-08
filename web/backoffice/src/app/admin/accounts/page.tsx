'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  ApiError,
  checkName,
  isEmail,
  type StaffRoleCode,
  type StaffRoleInfo,
  type StaffUser,
} from '@bizgo/contracts';
import { Button, EmptyState, Field, Loader, SelectInput, TextInput } from '@bizgo/ui-web';
import { ActionError } from '@/components/ActionError';
import { AdminShell } from '@/components/AdminShell';
import { AuthGate, useBackoffice } from '@/components/AuthGate';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import {
  AuditPanel,
  Kpis,
  PermissionGroups,
  ROLE_ORDER,
  RolesPanel,
  StaffTable,
  WideModal,
} from '@/components/accounts/AccountsParts';
import { useNotify } from '@/lib/use-notify';

type Dialog =
  | { kind: 'create' }
  | { kind: 'edit'; user: StaffUser }
  | { kind: 'lock' | 'unlock' | 'reset'; user: StaffUser }
  | { kind: 'secret'; name: string; email: string; password: string; realm: string };

type Tab = 'staff' | 'roles' | 'audit';
const TABS: Tab[] = ['staff', 'roles', 'audit'];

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
  const [tab, setTab] = useState<Tab>('staff');
  const [q, setQ] = useState('');
  const [fRole, setFRole] = useState('');
  const [fStatus, setFStatus] = useState('');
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

  const shown = useMemo(() => {
    if (!rows) return null;
    const needle = q.trim().toLocaleLowerCase('vi');
    return rows.filter(
      (u) =>
        (!fRole || u.role === fRole) &&
        (!fStatus || u.status === fStatus) &&
        (!needle ||
          u.displayName.toLocaleLowerCase('vi').includes(needle) ||
          (u.email ?? '').toLocaleLowerCase('vi').includes(needle)),
    );
  }, [rows, q, fRole, fStatus]);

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

  const realmOf = (code: string) => roles.find((r) => r.code === code)?.realm ?? 'ADMIN';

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
          realm: realmOf(form.roleCode),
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
          realm: realmOf(u.role ?? ''),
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

  const picked = roles.find((r) => r.code === form.roleCode);
  const filtered = !!(q.trim() || fRole || fStatus);

  return (
    <AdminShell>
      <div className="admin-head flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="m-0 text-2xl font-extrabold">{t('title')}</h1>
          <p className="m-0 mt-1 text-[13px] text-muted">{t('subtitle')}</p>
        </div>
        <Button onClick={openCreate}>{t('add')}</Button>
      </div>

      <Kpis rows={rows} />

      <div
        role="tablist"
        aria-label={t('tabs.aria')}
        className="mt-5 flex gap-1 overflow-x-auto border-b border-line"
      >
        {TABS.map((k) => (
          <button
            key={k}
            role="tab"
            type="button"
            id={`tab-${k}`}
            aria-selected={tab === k}
            aria-controls={`panel-${k}`}
            onClick={() => setTab(k)}
            className={`min-h-tap whitespace-nowrap border-b-2 px-4 text-[14px] font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus ${tab === k ? 'border-green text-green' : 'border-transparent text-muted hover:text-ink'}`}
          >
            {t(`tabs.${k}`)}
          </button>
        ))}
      </div>

      {error ? (
        <div className="mt-4">
          <ActionError error={error} onRetry={() => void load()} />
        </div>
      ) : null}
      {!rows && !error ? <Loader variant="section" /> : null}

      {rows && tab === 'staff' ? (
        <section role="tabpanel" id="panel-staff" aria-labelledby="tab-staff">
          <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_200px_200px]">
            <Field id="f-q" label={t('search')}>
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
            <Field id="f-role" label={t('filterRole')}>
              {(a) => (
                <SelectInput {...a} value={fRole} onChange={(e) => setFRole(e.target.value)}>
                  <option value="">{t('all')}</option>
                  {ROLE_ORDER.map((c) => (
                    <option key={c} value={c}>
                      {tr(c)}
                    </option>
                  ))}
                </SelectInput>
              )}
            </Field>
            <Field id="f-status" label={t('filterStatus')}>
              {(a) => (
                <SelectInput {...a} value={fStatus} onChange={(e) => setFStatus(e.target.value)}>
                  <option value="">{t('all')}</option>
                  {['ACTIVE', 'SUSPENDED', 'PENDING_VERIFICATION'].map((s) => (
                    <option key={s} value={s}>
                      {t(`status.${s}`)}
                    </option>
                  ))}
                </SelectInput>
              )}
            </Field>
          </div>
          {rows.length === 0 ? (
            <div className="mt-4">
              <EmptyState title={t('empty')} />
            </div>
          ) : shown && shown.length === 0 ? (
            <div className="mt-4">
              <EmptyState title={t('noMatch')} />
            </div>
          ) : shown ? (
            <div className="mt-3">
              <StaffTable
                rows={shown}
                roles={roles}
                selfId={session.user.id}
                onEdit={openEdit}
                onReset={(user) => setDialog({ kind: 'reset', user })}
                onLock={(user) => setDialog({ kind: 'lock', user })}
                onUnlock={(user) => setDialog({ kind: 'unlock', user })}
              />
              <p className="m-0 mt-2 text-[12px] text-muted" aria-live="polite">
                {filtered ? t('showing', { n: shown.length, total: rows.length }) : null}
              </p>
            </div>
          ) : null}
        </section>
      ) : null}

      {rows && tab === 'roles' ? (
        <section role="tabpanel" id="panel-roles" aria-labelledby="tab-roles">
          <RolesPanel roles={roles} rows={rows} />
        </section>
      ) : null}

      {rows && tab === 'audit' ? (
        <section role="tabpanel" id="panel-audit" aria-labelledby="tab-audit">
          <AuditPanel rows={rows} />
        </section>
      ) : null}

      {dialog && (dialog.kind === 'create' || dialog.kind === 'edit') ? (
        <WideModal
          title={dialog.kind === 'create' ? t('createTitle') : t('editTitle')}
          lead={dialog.kind === 'create' ? t('modalCreateLead') : t('modalEditLead')}
          confirmLabel={dialog.kind === 'create' ? t('createSubmit') : t('save')}
          cancelLabel={t('cancel')}
          busy={busy}
          onConfirm={confirm}
          onCancel={close}
          form={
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
                    onChange={(e) =>
                      setForm({ ...form, roleCode: e.target.value as StaffRoleCode })
                    }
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
          }
          aside={
            <>
              <p className="m-0 mb-2 text-[13px] font-extrabold">{t('previewTitle')}</p>
              {picked ? (
                <p className="m-0 mb-3 text-[12px] text-muted">
                  {t('loginVia', {
                    where: picked.realm === 'FACTORY' ? t('whereFactory') : t('whereAdmin'),
                  })}
                  {picked.mfaRequired ? ` · ${t('mfaNote')}` : ''}
                </p>
              ) : null}
              <PermissionGroups role={picked} />
            </>
          }
        />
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
          realm={dialog.realm}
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
  realm,
  onClose,
}: {
  name: string;
  email: string;
  password: string;
  realm: string;
  onClose: () => void;
}) {
  const t = useTranslations('accounts');
  const [copied, setCopied] = useState(false);
  // factory roles sign in on the factory portal, everyone else on the back office
  const path = realm === 'FACTORY' ? '/factory/login' : '/admin/login';
  const loginUrl = typeof window === 'undefined' ? path : `${window.location.origin}${path}`;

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
