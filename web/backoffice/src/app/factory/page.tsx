'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { FactoryJobListItem } from '@bizgo/contracts';
import { Button, EmptyState, Skeleton } from '@bizgo/ui-web';
import { ActionError } from '@/components/ActionError';
import { AuthGate, useBackoffice } from '@/components/AuthGate';
import { JobStatusPill } from '@/components/FactoryBits';
import { dateTimeText } from '@/lib/format';

const POLL_MS = 15_000;

/** Factory work queue. Shows only this factory's jobs; the API scopes everything, this screen is UX. */
function FactoryHome() {
  const t = useTranslations('factory');
  const tc = useTranslations('common');
  const { api, session, logout } = useBackoffice();
  const [open, setOpen] = useState(true);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<FactoryJobListItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [limit, setLimit] = useState(20);
  const [factory, setFactory] = useState<{ id: string; name: string } | null | undefined>();
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    try {
      const [me, list] = await Promise.all([api.factory.me(), api.factory.jobs({ open, page })]);
      setFactory(me.factory);
      setRows(list.items);
      setTotal(list.total);
      setLimit(list.limit);
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, [api, open, page]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  const pages = Math.max(1, Math.ceil(total / limit));

  return (
    <main className="mx-auto max-w-3xl p-4 sm:p-8">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="m-0 text-2xl font-extrabold">{t('title')}</h1>
          <p className="m-0 mt-1 truncate text-[13px] text-muted">
            {factory
              ? t('factoryLine', { name: factory.name })
              : t('welcome', { name: session.user.displayName })}
          </p>
        </div>
        <Button variant="ghost" onClick={() => void logout()}>
          {tc('logout')}
        </Button>
      </div>

      {factory === null ? (
        <div
          role="status"
          className="mt-4 rounded-card border border-line bg-surface p-5 text-[14px]"
        >
          {t('notAssigned')}
        </div>
      ) : (
        <>
          <div role="tablist" aria-label={t('tabsAria')} className="mt-5 flex gap-2">
            {[true, false].map((isOpen) => (
              <button
                key={String(isOpen)}
                role="tab"
                type="button"
                aria-selected={open === isOpen}
                onClick={() => {
                  setOpen(isOpen);
                  setPage(1);
                  setRows(null);
                }}
                className={`min-h-tap rounded-full border px-4 text-[14px] font-bold ${
                  open === isOpen
                    ? 'border-green bg-green text-white'
                    : 'border-line bg-surface text-ink'
                }`}
              >
                {isOpen ? t('tabOpen') : t('tabAll')}
              </button>
            ))}
          </div>

          <div className="mt-4" aria-live="polite">
            {error ? (
              <ActionError error={error} onRetry={() => void load()} />
            ) : !rows ? (
              <Skeleton className="h-40" />
            ) : rows.length === 0 ? (
              <EmptyState title={t('empty')} description={open ? t('emptyOpenHint') : undefined} />
            ) : (
              <ul className="m-0 grid list-none gap-3 p-0">
                {rows.map((j) => (
                  <li key={j.id}>
                    <Link
                      href={`/factory/jobs/${j.id}`}
                      className="block rounded-card border border-line bg-surface p-4 no-underline hover:border-green"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <b className="text-[15px] text-ink">{j.jobCode}</b>
                        <JobStatusPill status={j.status} />
                      </div>
                      <div className="mt-1 text-[13px] text-muted">
                        {t('orderRef', { ref: j.orderRef })} ·{' '}
                        {t('lineSummary', { lines: j.itemCount, units: j.units })}
                      </div>
                      <div className="mt-1 text-[12px] text-muted">{dateTimeText(j.updatedAt)}</div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {pages > 1 ? (
            <nav className="mt-4 flex items-center justify-between" aria-label={t('tabsAria')}>
              <Button variant="ghost" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                {tc('previous')}
              </Button>
              <span className="text-[13px] text-muted">{tc('page', { page, pages })}</span>
              <Button
                variant="ghost"
                disabled={page >= pages}
                onClick={() => setPage((p) => p + 1)}
              >
                {tc('next')}
              </Button>
            </nav>
          ) : null}
        </>
      )}
    </main>
  );
}

export default function FactoryPage() {
  return (
    <AuthGate realm="FACTORY">
      <FactoryHome />
    </AuthGate>
  );
}
