'use client';

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type { AuditEntry, StaffRoleCode, StaffRoleInfo, StaffUser } from '@bizgo/contracts';
import { Badge, Button, EmptyState, Skeleton } from '@bizgo/ui-web';
import { ActionError } from '@/components/ActionError';
import { useBackoffice } from '@/components/AuthGate';
import { dateTimeText } from '@/lib/format';
import { groupPermissions } from '@/lib/permission-groups';

export const ROLE_ORDER: StaffRoleCode[] = [
  'OWNER',
  'SALES_CS',
  'ACCOUNTANT',
  'WAREHOUSE',
  'FACTORY_MANAGER',
  'FACTORY_STAFF',
];

export function initialsOf(name: string): string {
  const w = name.trim().split(/\s+/).filter(Boolean);
  if (w.length === 0) return '?';
  return ((w[0]?.[0] ?? '') + (w.length > 1 ? (w[w.length - 1]?.[0] ?? '') : '')).toLocaleUpperCase(
    'vi',
  );
}

// ───────────────────────────── KPI row ─────────────────────────────

export function Kpis({ rows }: { rows: StaffUser[] | null }) {
  const t = useTranslations('accounts.kpi');
  const n = (f: (u: StaffUser) => boolean) => (rows ? rows.filter(f).length : null);
  const items = [
    { key: 'total', v: rows?.length ?? null, tone: 'bg-green-mint text-green' },
    { key: 'active', v: n((u) => u.status === 'ACTIVE'), tone: 'bg-green-mint text-green' },
    { key: 'locked', v: n((u) => u.status === 'SUSPENDED'), tone: 'bg-[#fdeceb] text-danger' },
    { key: 'pending', v: n((u) => u.mustChangePassword), tone: 'bg-[#fff1e0] text-orange-deep' },
  ] as const;
  return (
    <ul className="m-0 mt-4 grid list-none grid-cols-2 gap-3 p-0 min-[1100px]:grid-cols-4">
      {items.map((i) => (
        <li key={i.key} className="rounded-card border border-line bg-surface p-4">
          <p className="m-0 text-[13px] text-muted">{t(i.key)}</p>
          {i.v === null ? (
            <Skeleton className="mt-2 h-8 w-12" />
          ) : (
            <p
              className={`m-0 mt-1 inline-block rounded-control px-2.5 py-0.5 text-2xl font-extrabold ${i.tone}`}
            >
              {i.v}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

// ───────────────────────────── Row menu ─────────────────────────────

export interface MenuAction {
  key: string;
  label: string;
  disabled?: boolean;
  danger?: boolean;
  onSelect: () => void;
}

/** "⋯" button with a popup of actions; closes on outside click, Escape or choosing an item. */
export function RowMenu({ label, actions }: { label: string; actions: MenuAction[] }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent | TouchEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        btn.current?.focus();
      }
    };
    document.addEventListener('mousedown', down);
    document.addEventListener('touchstart', down);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', down);
      document.removeEventListener('touchstart', down);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  return (
    <div ref={root} className="relative inline-block">
      <button
        ref={btn}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen((v) => !v)}
        className="grid h-10 w-10 place-items-center rounded-control border border-line bg-surface text-ink hover:bg-green-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="19" cy="12" r="1.8" />
        </svg>
      </button>
      {open ? (
        <div
          role="menu"
          aria-label={label}
          className="absolute right-0 top-[calc(100%+4px)] z-30 w-[200px] rounded-card border border-line bg-surface p-1.5 shadow-card"
        >
          {actions.map((a) => (
            <button
              key={a.key}
              role="menuitem"
              type="button"
              disabled={a.disabled}
              onClick={() => {
                setOpen(false);
                a.onSelect();
              }}
              className={`flex min-h-tap w-full items-center rounded-control px-3 text-left text-[13px] font-semibold hover:bg-green-mint disabled:cursor-not-allowed disabled:opacity-45 ${a.danger ? 'text-danger' : 'text-ink'}`}
            >
              {a.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

// ───────────────────────────── Staff table ─────────────────────────────

const toneOf = (s: string) => (s === 'ACTIVE' ? 'green' : s === 'SUSPENDED' ? 'danger' : 'neutral');

export function StaffTable({
  rows,
  roles,
  selfId,
  onEdit,
  onReset,
  onResetMfa,
  onLock,
  onUnlock,
}: {
  rows: StaffUser[];
  roles: StaffRoleInfo[];
  selfId: string;
  onEdit: (u: StaffUser) => void;
  onReset: (u: StaffUser) => void;
  onResetMfa: (u: StaffUser) => void;
  onLock: (u: StaffUser) => void;
  onUnlock: (u: StaffUser) => void;
}) {
  const t = useTranslations('accounts');
  const tr = useTranslations('accounts.roles');
  return (
    <div className="overflow-x-auto rounded-card border border-line bg-surface">
      <table className="w-full min-w-[760px] border-collapse text-left text-[13px]">
        <caption className="sr-only">{t('title')}</caption>
        <thead className="bg-green-soft text-muted">
          <tr>
            {['colStaff', 'colRole', 'colStatus', 'colLogin'].map((c) => (
              <th key={c} scope="col" className="px-4 py-3 font-semibold">
                {t(c)}
              </th>
            ))}
            <th scope="col" className="px-4 py-3 text-right font-semibold">
              {t('colActions')}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((u) => {
            const self = u.id === selfId;
            const info = roles.find((r) => r.code === u.role);
            const actions: MenuAction[] = [
              { key: 'edit', label: t('edit'), disabled: self, onSelect: () => onEdit(u) },
              {
                key: 'reset',
                label: t('resetPassword'),
                disabled: self || u.status !== 'ACTIVE',
                onSelect: () => onReset(u),
              },
              {
                key: 'resetMfa',
                label: t('resetMfa'),
                disabled: self || !u.mfaEnrolled,
                onSelect: () => onResetMfa(u),
              },
              u.status === 'SUSPENDED'
                ? { key: 'unlock', label: t('unlock'), onSelect: () => onUnlock(u) }
                : {
                    key: 'lock',
                    label: t('lock'),
                    danger: true,
                    disabled: self || u.status !== 'ACTIVE',
                    onSelect: () => onLock(u),
                  },
            ];
            return (
              <tr key={u.id} className="border-t border-line align-middle">
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <span
                      aria-hidden="true"
                      className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-green-mint text-[13px] font-extrabold text-green"
                    >
                      {initialsOf(u.displayName)}
                    </span>
                    <div className="min-w-0">
                      <p className="m-0 flex flex-wrap items-center gap-2 font-extrabold">
                        <span className="break-words">{u.displayName}</span>
                        {self ? <Badge tone="neutral">{t('you')}</Badge> : null}
                      </p>
                      <p className="m-0 break-all text-muted">{u.email ?? t('noEmail')}</p>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3">
                  <Badge tone="green">{u.role ? tr(u.role) : '—'}</Badge>
                  {info ? (
                    <p className="m-0 mt-1 text-[12px] text-muted">{t(`realm.${info.realm}`)}</p>
                  ) : null}
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1.5">
                    <Badge tone={toneOf(u.status)}>{t(`status.${u.status}`)}</Badge>
                    {u.mustChangePassword ? <Badge tone="orange">{t('mustChange')}</Badge> : null}
                    {info?.mfaRequired ? (
                      <Badge tone={u.mfaEnrolled ? 'green' : 'orange'}>
                        {u.mfaEnrolled ? t('mfaOn') : t('mfaPending')}
                      </Badge>
                    ) : null}
                  </div>
                </td>
                <td className="px-4 py-3 text-muted">
                  {u.lastLoginAt ? dateTimeText(u.lastLoginAt) : t('never')}
                </td>
                <td className="px-4 py-3 text-right">
                  <RowMenu label={t('menu', { name: u.displayName })} actions={actions} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ───────────────────────────── Permission preview / roles panel ─────────────────────────────

/** What a role grants, grouped. Used in the create/edit modal and on the roles tab. */
export function PermissionGroups({ role }: { role: StaffRoleInfo | undefined }) {
  const t = useTranslations('accounts');
  if (!role) return <p className="m-0 text-[13px] text-muted">{t('previewEmpty')}</p>;
  const groups = groupPermissions(role.permissions);
  return (
    <ul className="m-0 grid list-none gap-3 p-0">
      {groups.map((g) => (
        <li key={g.key} className="rounded-control border border-line bg-surface p-3">
          <p className="m-0 flex items-center justify-between gap-2 text-[13px] font-extrabold">
            {t(`permGroup.${g.key}`)}
            <span className="text-[12px] font-semibold text-muted">
              {t('groupHeld', { n: g.held.length, total: g.total })}
            </span>
          </p>
          {g.held.length === 0 ? (
            <p className="m-0 mt-1 text-[12px] text-muted">{t('groupNone')}</p>
          ) : (
            <ul className="m-0 mt-2 flex list-none flex-wrap gap-1.5 p-0">
              {g.held.map((p) => (
                <li
                  key={p}
                  className="rounded-full bg-green-mint px-2.5 py-1 text-[12px] font-semibold text-green"
                >
                  {g.key === 'other' ? p : t(`perm.${p}`)}
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}

export function RolesPanel({ roles, rows }: { roles: StaffRoleInfo[]; rows: StaffUser[] }) {
  const t = useTranslations('accounts');
  const tr = useTranslations('accounts.roles');
  const [sel, setSel] = useState<StaffRoleCode>('OWNER');
  const current = roles.find((r) => r.code === sel);
  return (
    <div>
      <p className="m-0 mt-4 text-[13px] text-muted">{t('rolesLead')}</p>
      <div className="mt-3 grid items-start gap-4 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
        <ul className="m-0 grid list-none gap-2 p-0" aria-label={t('rolesTitle')}>
          {ROLE_ORDER.map((code) => {
            const r = roles.find((x) => x.code === code);
            if (!r) return null;
            const people = rows.filter((u) => u.role === code).length;
            const active = code === sel;
            return (
              <li key={code}>
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSel(code)}
                  className={`w-full rounded-card border p-3 text-left text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus ${active ? 'border-green bg-green-mint' : 'border-line bg-surface hover:bg-green-soft'}`}
                >
                  <span className="flex flex-wrap items-center justify-between gap-2 font-extrabold">
                    {tr(code)}
                    <span className="text-[12px] font-semibold text-muted">
                      {t('rolesPeople', { n: people })}
                    </span>
                  </span>
                  <span className="mt-1 block text-muted">{t(`roleText.${code}`)}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <section aria-live="polite" className="rounded-card border border-line bg-green-soft p-4">
          {current ? (
            <>
              <p className="m-0 flex flex-wrap items-center gap-2 text-base font-extrabold">
                {tr(current.code)}
                <Badge tone="neutral">{t(`realm.${current.realm}`)}</Badge>
                {current.mfaRequired ? <Badge tone="orange">{t('mfaRequired')}</Badge> : null}
              </p>
              <p className="m-0 mb-3 mt-1 text-[12px] text-muted">
                {t('permissionCount', { n: current.permissions.length })}
              </p>
              <PermissionGroups role={current} />
            </>
          ) : (
            <p className="m-0 text-[13px] text-muted">{t('pickRole')}</p>
          )}
        </section>
      </div>
    </div>
  );
}

// ───────────────────────────── Audit tab ─────────────────────────────

const ACTION_KEY: Record<string, string> = {
  'staff.created': 'created',
  'staff.updated': 'updated',
  'staff.locked': 'locked',
  'staff.unlocked': 'unlocked',
  'staff.password_reset': 'reset',
  'staff.mfa_reset': 'resetMfa',
};

export function AuditPanel({ rows }: { rows: StaffUser[] }) {
  const t = useTranslations('accounts');
  const { api } = useBackoffice();
  const [items, setItems] = useState<AuditEntry[] | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [more, setMore] = useState(false);

  async function load(before?: number) {
    try {
      const page = await api.admin.audit({
        entityType: 'user',
        limit: 25,
        ...(before ? { before } : {}),
      });
      setItems((cur) => (before && cur ? [...cur, ...page.items] : page.items));
      setNext(page.nextBefore);
      setError(null);
    } catch (e) {
      setError(e);
    }
  }
  useEffect(() => {
    void load();
  }, [api]);

  const nameOf = (id: string | null) =>
    id ? (rows.find((u) => u.id === id)?.displayName ?? t('auditUnknown')) : t('auditSystem');

  return (
    <div>
      <p className="m-0 mt-4 text-[13px] text-muted">{t('auditLead')}</p>
      {error ? (
        <div className="mt-3">
          <ActionError error={error} onRetry={() => void load()} />
        </div>
      ) : items === null ? (
        <Skeleton className="mt-3 h-40" />
      ) : items.length === 0 ? (
        <div className="mt-3">
          <EmptyState title={t('auditEmpty')} />
        </div>
      ) : (
        <>
          <div className="mt-3 overflow-x-auto rounded-card border border-line bg-surface">
            <table className="w-full min-w-[640px] border-collapse text-left text-[13px]">
              <caption className="sr-only">{t('tabs.audit')}</caption>
              <thead className="bg-green-soft text-muted">
                <tr>
                  {['auditColWhen', 'auditColWho', 'auditColAction', 'auditColTarget'].map((c) => (
                    <th key={c} scope="col" className="px-4 py-3 font-semibold">
                      {t(c)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {items.map((e) => (
                  <tr key={e.id} className="border-t border-line">
                    <td className="whitespace-nowrap px-4 py-3 text-muted">
                      {dateTimeText(e.occurredAt)}
                    </td>
                    <td className="px-4 py-3 font-semibold">{nameOf(e.actorId)}</td>
                    <td className="px-4 py-3">
                      {ACTION_KEY[e.action] ? t(`auditAction.${ACTION_KEY[e.action]}`) : e.action}
                    </td>
                    <td className="px-4 py-3">{nameOf(e.entityId)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {next !== null ? (
            <div className="mt-3">
              <Button
                variant="ghost"
                loading={more}
                onClick={async () => {
                  setMore(true);
                  await load(next);
                  setMore(false);
                }}
              >
                {t('auditMore')}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

// ───────────────────────────── Wide modal ─────────────────────────────

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]';

/** Two-column modal (form left, permission preview right). Esc / backdrop cancel; focus trapped and restored. */
export function WideModal({
  title,
  lead,
  form,
  aside,
  confirmLabel,
  cancelLabel,
  busy,
  hideCancel,
  onConfirm,
  onCancel,
}: {
  title: string;
  lead: string;
  form: ReactNode;
  aside: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  busy: boolean;
  hideCancel?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    box.current
      ?.querySelector<HTMLElement>('input:not([disabled]), select:not([disabled])')
      ?.focus();
    return () => prev?.focus?.();
  }, []);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape' && !busy) {
      e.stopPropagation();
      onCancel();
      return;
    }
    if (e.key !== 'Tab') return;
    const els = box.current?.querySelectorAll<HTMLElement>(FOCUSABLE);
    if (!els || els.length === 0) return;
    const first = els[0] as HTMLElement;
    const last = els[els.length - 1] as HTMLElement;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="presentation">
      <div
        className="absolute inset-0 bg-[#10241899]"
        aria-hidden="true"
        onClick={() => (busy ? undefined : onCancel())}
      />
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby="wm-title"
        onKeyDown={onKeyDown}
        className="relative flex max-h-[calc(100vh-2rem)] w-full max-w-[860px] flex-col rounded-card bg-surface shadow-[0_20px_60px_#10241840]"
      >
        <div className="border-b border-line px-5 py-4">
          <h2 id="wm-title" className="m-0 text-lg font-extrabold">
            {title}
          </h2>
          <p className="m-0 mt-1 text-[13px] text-muted">{lead}</p>
        </div>
        <div className="grid min-h-0 flex-1 gap-5 overflow-y-auto p-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div>{form}</div>
          <aside className="rounded-card bg-green-soft p-3">{aside}</aside>
        </div>
        <div className="flex flex-col-reverse gap-2 border-t border-line px-5 py-4 sm:flex-row sm:justify-end">
          {hideCancel ? null : (
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="inline-flex min-h-tap items-center justify-center rounded-control border border-line bg-surface px-4 py-2 text-[13px] font-bold hover:bg-green-soft disabled:opacity-60"
            >
              {cancelLabel}
            </button>
          )}
          <Button loading={busy} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
