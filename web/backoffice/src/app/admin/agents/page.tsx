'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { CustomerListItem, CustomerSummary } from '@bizgo/contracts';
import { Badge, Button, EmptyState, Field, Skeleton, TextInput } from '@bizgo/ui-web';
import { ActionError } from '@/components/ActionError';
import { RowMenu } from '@/components/accounts/AccountsParts';
import { AdminShell } from '@/components/AdminShell';
import { AuthGate, useBackoffice } from '@/components/AuthGate';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { dateTimeText } from '@/lib/format';
import { money } from '@/lib/revenue';
import { useNotify } from '@/lib/use-notify';

type Pending = { user: CustomerListItem; enabled: boolean };

export default function AgentsPage() {
  return (
    <AuthGate realm="ADMIN">
      <Agents />
    </AuthGate>
  );
}

function Agents() {
  const t = useTranslations('agents');
  const { api, session } = useBackoffice();
  const notify = useNotify();
  const canReview = session.permissions.includes('wholesale:review');
  const [rows, setRows] = useState<CustomerListItem[] | null>(null);
  const [summary, setSummary] = useState<CustomerSummary | null>(null);
  const [leads, setLeads] = useState<number | null | undefined>(undefined);
  const [q, setQ] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [cand, setCand] = useState('');
  const [candidates, setCandidates] = useState<CustomerListItem[]>([]);
  const [pending, setPending] = useState<Pending | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);

  const load = useCallback(async () => {
    try {
      const [list, sum] = await Promise.all([
        api.admin.customers.list({
          type: 'WHOLESALE',
          limit: 100,
          ...(q.trim() ? { search: q.trim() } : {}),
        }),
        api.admin.customers.summary(),
      ]);
      setRows(list.items);
      setSummary(sum);
      setError(null);
    } catch (e) {
      setError(e);
    }
    // quote leads are another permission: a failure just hides the card
    api.admin.inquiries.list({ kind: 'QUOTE', status: 'NEW', limit: 1 }).then(
      (r) => setLeads(r.total),
      () => setLeads(null),
    );
  }, [api, q]);
  useEffect(() => {
    const id = setTimeout(() => void load(), q ? 250 : 0);
    return () => clearTimeout(id);
  }, [load, q]);

  // retail customers to promote
  useEffect(() => {
    if (!canReview || cand.trim().length < 2) {
      setCandidates([]);
      return;
    }
    let alive = true;
    const id = setTimeout(() => {
      api.admin.customers.list({ type: 'RETAIL', search: cand.trim(), limit: 6 }).then(
        (r) => alive && setCandidates(r.items),
        () => alive && setCandidates([]),
      );
    }, 250);
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [api, cand, canReview]);

  function ask(user: CustomerListItem, enabled: boolean) {
    setReason('');
    setActionError(null);
    setPending({ user, enabled });
  }

  async function confirm() {
    if (!pending) return;
    setBusy(true);
    setActionError(null);
    try {
      await api.admin.customers.setWholesale(pending.user.id, {
        enabled: pending.enabled,
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      });
      notify.ok(pending.enabled ? 'wholesaleGranted' : 'wholesaleRevoked');
      setPending(null);
      setCand('');
      await load();
    } catch (e) {
      setActionError(e);
      notify.fail(e);
    } finally {
      setBusy(false);
    }
  }

  const kpi = (label: string, v: number | null | undefined, href?: string) => (
    <li className="rounded-card border border-line bg-surface p-4">
      <p className="m-0 text-[13px] text-muted">{label}</p>
      {v === undefined ? (
        <Skeleton className="mt-2 h-8 w-12" />
      ) : v === null ? (
        <p className="m-0 mt-1 text-2xl font-extrabold text-muted">—</p>
      ) : href ? (
        <Link
          href={href}
          className="mt-1 inline-block text-2xl font-extrabold text-green hover:underline"
        >
          {v}
        </Link>
      ) : (
        <p className="m-0 mt-1 text-2xl font-extrabold">{v}</p>
      )}
    </li>
  );

  return (
    <AdminShell>
      <div className="admin-head">
        <h1 className="m-0 text-2xl font-extrabold">{t('title')}</h1>
        <p className="m-0 mt-1 text-[13px] text-muted">{t('subtitle')}</p>
      </div>

      <p
        role="note"
        className="m-0 mt-4 rounded-control border border-[#f6dcc3] bg-[#fff1e6] px-3 py-2 text-[12px] text-orange-deep"
      >
        {t('notApplied')}
      </p>

      <ul className="m-0 mt-4 grid list-none grid-cols-2 gap-3 p-0 min-[1100px]:grid-cols-3">
        {kpi(t('kpiAgents'), summary ? summary.wholesale : error ? null : undefined)}
        {kpi(
          t('kpiCustomers'),
          summary ? summary.total : error ? null : undefined,
          '/admin/customers',
        )}
        {kpi(t('kpiLeads'), leads, '/admin/inquiries')}
      </ul>

      {canReview ? (
        <section
          className="mt-4 rounded-card border border-line bg-surface p-4"
          aria-labelledby="ag-add"
        >
          <h2 id="ag-add" className="m-0 text-base font-extrabold">
            {t('addTitle')}
          </h2>
          <p className="m-0 mt-1 text-[12px] text-muted">{t('addHint')}</p>
          <div className="mt-2 max-w-[480px]">
            <Field id="ag-cand" label={t('addSearch')}>
              {(a) => (
                <TextInput
                  {...a}
                  type="search"
                  value={cand}
                  maxLength={100}
                  onChange={(e) => setCand(e.target.value)}
                />
              )}
            </Field>
          </div>
          {candidates.length > 0 ? (
            <ul className="m-0 mt-2 grid max-w-[480px] list-none gap-1 p-0">
              {candidates.map((c) => (
                <li
                  key={c.id}
                  className="flex items-center justify-between gap-2 rounded-control border border-line px-3 py-2 text-[13px]"
                >
                  <span className="min-w-0">
                    <b className="break-words">{c.displayName}</b>
                    <span className="block break-all text-muted">{c.email ?? c.phone ?? ''}</span>
                  </span>
                  <Button variant="ghost" onClick={() => ask(c, true)}>
                    {t('grant')}
                  </Button>
                </li>
              ))}
            </ul>
          ) : cand.trim().length >= 2 ? (
            <p className="m-0 mt-2 text-[12px] text-muted">{t('noCandidate')}</p>
          ) : null}
        </section>
      ) : null}

      <div className="mt-4 max-w-[480px]">
        <Field id="ag-q" label={t('search')}>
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
      </div>

      {error ? (
        <div className="mt-4">
          <ActionError error={error} onRetry={() => void load()} />
        </div>
      ) : !rows ? (
        <Skeleton className="mt-4 h-40" />
      ) : rows.length === 0 ? (
        <div className="mt-4">
          <EmptyState title={q.trim() ? t('noMatch') : t('empty')} />
        </div>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-card border border-line bg-surface">
          <table className="w-full min-w-[760px] border-collapse text-left text-[13px]">
            <caption className="sr-only">{t('title')}</caption>
            <thead className="bg-green-soft text-muted">
              <tr>
                {['colName', 'colContact', 'colOrders', 'colSpent', 'colLast', 'colStatus'].map(
                  (c) => (
                    <th key={c} scope="col" className="px-4 py-3 font-semibold">
                      {t(c)}
                    </th>
                  ),
                )}
                {canReview ? (
                  <th scope="col" className="px-4 py-3 text-right font-semibold">
                    {t('colActions')}
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-line align-middle">
                  <td className="px-4 py-3 font-extrabold">{r.displayName}</td>
                  <td className="px-4 py-3 text-muted">
                    {r.email ?? '—'}
                    {r.phone ? <span className="block">{r.phone}</span> : null}
                  </td>
                  <td className="px-4 py-3">{r.orderCount}</td>
                  <td className="px-4 py-3 font-semibold">{money(r.totalSpentVnd)}</td>
                  <td className="px-4 py-3 text-muted">
                    {r.lastOrderAt ? dateTimeText(r.lastOrderAt) : t('never')}
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={r.status === 'ACTIVE' ? 'green' : 'danger'}>
                      {t(`status_${r.status}`)}
                    </Badge>
                  </td>
                  {canReview ? (
                    <td className="px-4 py-3 text-right">
                      <RowMenu
                        label={t('menu', { name: r.displayName })}
                        actions={[
                          {
                            key: 'revoke',
                            label: t('revoke'),
                            danger: true,
                            onSelect: () => ask(r, false),
                          },
                        ]}
                      />
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pending ? (
        <ConfirmDialog
          title={pending.enabled ? t('grantTitle') : t('revokeTitle')}
          confirmLabel={pending.enabled ? t('grantConfirm') : t('revokeConfirm')}
          cancelLabel={t('cancel')}
          tone={pending.enabled ? 'primary' : 'orange'}
          busy={busy}
          onConfirm={() => void confirm()}
          onCancel={() => setPending(null)}
        >
          <p className="m-0">
            {t(pending.enabled ? 'grantText' : 'revokeText', { name: pending.user.displayName })}
          </p>
          <div className="mt-3">
            <Field id="ag-reason" label={t('reason')} hint={t('reasonHint')}>
              {(a) => (
                <TextInput
                  {...a}
                  value={reason}
                  maxLength={300}
                  onChange={(e) => setReason(e.target.value)}
                />
              )}
            </Field>
          </div>
          {actionError ? <ActionError error={actionError} onRetry={() => void confirm()} /> : null}
        </ConfirmDialog>
      ) : null}
    </AdminShell>
  );
}
