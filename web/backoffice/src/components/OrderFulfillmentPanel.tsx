'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { AdminFactory, AdminFulfillmentJob, OrderStatus } from '@bizgo/contracts';
import { Button, Field } from '@bizgo/ui-web';
import { newKey } from '@/lib/api';
import { dateTimeText } from '@/lib/format';
import { useNotify } from '@/lib/use-notify';
import { ActionError } from './ActionError';
import { useBackoffice } from './AuthGate';
import { JobStatusPill, OPEN_JOB } from './FactoryBits';
import { Select } from './Select';

/** Withdraw is allowed until packing starts; after that the order itself must be cancelled. */
const WITHDRAWABLE = ['QUEUED', 'ACCEPTED', 'STOCK_CONFIRMED', 'BLOCKED'];

/**
 * Back-office view of the partner factory's work on one order (ADR-0034). Staff give a confirmed order to a
 * factory, resolve a blocked job, or take a job back before packing. The server decides what is allowed.
 */
export function OrderFulfillmentPanel({
  orderId,
  orderStatus,
  jobs,
  onChanged,
}: {
  orderId: string;
  orderStatus: OrderStatus;
  jobs: AdminFulfillmentJob[];
  onChanged: () => Promise<void> | void;
}) {
  const t = useTranslations('fulfillment');
  const tj = useTranslations('jobs');
  const { api, session } = useBackoffice();
  const notify = useNotify();
  const canAssign = session.permissions.includes('order:assign-factory');
  const active = jobs.find((j) => OPEN_JOB.includes(j.status)) ?? null;
  const past = jobs.filter((j) => j !== active);
  const [factories, setFactories] = useState<AdminFactory[] | null>(null);
  const [pick, setPick] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const key = useRef<{ name: string; key: string } | null>(null);

  const canGive = canAssign && !active && orderStatus === 'CONFIRMED';
  useEffect(() => {
    if (!canGive) return;
    api.admin.factories
      .list()
      .then((r) => setFactories(r.filter((f) => f.isActive)))
      .catch(() => setFactories([]));
  }, [api, canGive]);

  async function run(name: string, fn: (k: string) => Promise<unknown>) {
    if (key.current?.name !== name) key.current = { name, key: newKey() };
    setBusy(name);
    setError(null);
    try {
      await fn(key.current.key);
      key.current = null;
      notify.ok('jobUpdated');
      await onChanged();
    } catch (e) {
      setError(e);
      notify.fail(e);
    } finally {
      setBusy(null);
    }
  }

  if (!active && !canGive && past.length === 0) return null;

  return (
    <section
      className="mt-4 rounded-card border border-line bg-surface p-4"
      aria-labelledby="fulfil-h"
      data-no-print
    >
      <h2 id="fulfil-h" className="m-0 text-[16px] font-extrabold">
        {t('title')}
      </h2>
      {error ? (
        <div className="mt-2">
          <ActionError error={error} />
        </div>
      ) : null}

      {active ? (
        <div className="mt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <b>{active.factoryName}</b>
              <span className="text-[13px] text-muted"> · {active.jobCode}</span>
            </div>
            <JobStatusPill status={active.status} />
          </div>
          {active.status === 'BLOCKED' ? (
            <div
              role="status"
              className="mt-2 rounded-control border border-orange bg-[#fff6ea] p-3 text-[13px]"
            >
              <b>{active.reasonCode ? tj(`reasons.${active.reasonCode}`) : t('blocked')}</b>
              {active.note ? <div className="mt-1">{active.note}</div> : null}
              <div className="mt-1 text-muted">{t('blockedHint')}</div>
            </div>
          ) : null}
          {orderStatus === 'PACKING' || orderStatus === 'READY_TO_SHIP' ? (
            <p className="m-0 mt-2 text-[13px] text-muted">{t('factoryDoesPacking')}</p>
          ) : null}
          {canAssign ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {active.status === 'BLOCKED' ? (
                <Button
                  loading={busy === 'resume'}
                  disabled={busy !== null}
                  onClick={() =>
                    void run('resume', (k) => api.admin.fulfillment.resume(active.id, k))
                  }
                >
                  {t('resume')}
                </Button>
              ) : null}
              {WITHDRAWABLE.includes(active.status) ? (
                <Button
                  variant="ghost"
                  loading={busy === 'withdraw'}
                  disabled={busy !== null}
                  onClick={() =>
                    void run('withdraw', (k) => api.admin.fulfillment.withdraw(active.id, k))
                  }
                >
                  {t('withdraw')}
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : canGive ? (
        <div className="mt-3">
          {!factories ? null : factories.length === 0 ? (
            <p className="m-0 text-[13px] text-muted">{t('noFactory')}</p>
          ) : (
            <form
              className="grid gap-3 sm:max-w-md"
              onSubmit={(e) => {
                e.preventDefault();
                if (pick)
                  void run(`assign-${pick}`, (k) => api.admin.fulfillment.assign(orderId, pick, k));
              }}
            >
              <Field id="factory-pick" label={t('pick')}>
                {(f) => (
                  <Select {...f} value={pick} onChange={(e) => setPick(e.target.value)}>
                    <option value="" disabled>
                      {t('pickPlaceholder')}
                    </option>
                    {factories.map((fa) => (
                      <option key={fa.id} value={fa.id}>
                        {fa.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <div>
                <Button
                  type="submit"
                  disabled={!pick || busy !== null}
                  loading={busy?.startsWith('assign-')}
                >
                  {t('assign')}
                </Button>
              </div>
              <p className="m-0 text-[12px] text-muted">{t('assignHint')}</p>
            </form>
          )}
        </div>
      ) : null}

      {past.length > 0 ? (
        <details className="mt-4">
          <summary className="cursor-pointer text-[13px] font-semibold">
            {t('past', { n: past.length })}
          </summary>
          <ul className="m-0 mt-2 grid list-none gap-2 p-0 text-[13px]">
            {past.map((j) => (
              <li key={j.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {j.factoryName} · {j.jobCode}
                  {j.reasonCode ? ` · ${tj(`reasons.${j.reasonCode}`)}` : ''}
                </span>
                <span className="flex items-center gap-2">
                  <JobStatusPill status={j.status} />
                  <span className="text-muted">{dateTimeText(j.updatedAt)}</span>
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
