'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import {
  FACTORY_BLOCK_REASONS,
  FACTORY_REJECT_REASONS,
  type FactoryJob,
  type FactoryJobAction,
} from '@bizgo/contracts';
import { Button, Field, Skeleton, TextInput } from '@bizgo/ui-web';
import { ActionError } from '@/components/ActionError';
import { AuthGate, useBackoffice } from '@/components/AuthGate';
import { JobStatusPill } from '@/components/FactoryBits';
import { Select } from '@/components/Select';
import { newKey } from '@/lib/api';
import { dateTimeText } from '@/lib/format';
import { useNotify } from '@/lib/use-notify';

const POLL_MS = 15_000;
const SIMPLE: FactoryJobAction[] = ['ACCEPT', 'CONFIRM_STOCK', 'START_PACKING', 'MARK_READY'];

function JobDetail() {
  const t = useTranslations('factory');
  const tj = useTranslations('jobs');
  const { id } = useParams<{ id: string }>();
  const { api } = useBackoffice();
  const notify = useNotify();
  const [job, setJob] = useState<FactoryJob | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const [busy, setBusy] = useState<FactoryJobAction | null>(null);
  const [form, setForm] = useState<'REJECT' | 'BLOCK' | null>(null);
  const key = useRef<{ action: string; key: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setJob(await api.factory.job(id));
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, [api, id]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  /** One idempotency key per logical action, reused only when the same action is retried. */
  async function act(action: FactoryJobAction, opts: { reasonCode?: string; note?: string } = {}) {
    if (key.current?.action !== action) key.current = { action, key: newKey() };
    setBusy(action);
    setActionError(null);
    try {
      await api.factory.act(id, action, key.current.key, opts);
      key.current = null;
      setForm(null);
      notify.ok('jobUpdated');
      await load();
    } catch (e) {
      setActionError(e);
      notify.fail(e);
    } finally {
      setBusy(null);
    }
  }

  function submitReason(e: FormEvent<HTMLFormElement>, action: 'REJECT' | 'BLOCK') {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const reasonCode = String(f.get('reasonCode') ?? '');
    const note = String(f.get('note') ?? '').trim();
    if (!reasonCode || (reasonCode === 'OTHER' && note.length < 3)) {
      setActionError(new Error('invalid'));
      notify.invalid();
      return;
    }
    void act(action, { reasonCode, ...(note ? { note } : {}) });
  }

  const reasons = form === 'REJECT' ? FACTORY_REJECT_REASONS : FACTORY_BLOCK_REASONS;

  return (
    <main className="mx-auto max-w-3xl p-4 sm:p-8">
      <Link href="/factory" className="text-[13px] text-muted hover:text-green">
        ‹ {t('back')}
      </Link>

      {error ? (
        <div className="mt-4">
          <ActionError error={error} onRetry={() => void load()} />
        </div>
      ) : !job ? (
        <Skeleton className="mt-4 h-64" />
      ) : (
        <div aria-live="polite">
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <h1 className="m-0 text-2xl font-extrabold">{job.jobCode}</h1>
            <JobStatusPill status={job.status} />
          </div>
          <p className="m-0 mt-1 text-[13px] text-muted">{t('orderRef', { ref: job.orderRef })}</p>

          {job.frozen ? (
            <div
              role="status"
              className="mt-4 rounded-card border border-orange bg-[#fff6ea] p-4 text-[14px]"
            >
              {t('frozen')}
            </div>
          ) : null}

          {job.reason ? (
            <div className="mt-4 rounded-card border border-line bg-surface p-4 text-[14px]">
              <b>{tj(`reasons.${job.reason.code}`)}</b>
              {job.reason.note ? <div className="mt-1 text-muted">{job.reason.note}</div> : null}
            </div>
          ) : null}

          <section
            className="mt-5 rounded-card border border-line bg-surface p-4"
            aria-labelledby="items-h"
          >
            <h2 id="items-h" className="m-0 text-[16px] font-extrabold">
              {t('items')}
            </h2>
            <ul className="m-0 mt-2 grid list-none gap-2 p-0">
              {job.items.map((i) => (
                <li
                  key={i.sku}
                  className="flex items-start justify-between gap-3 border-b border-line pb-2 last:border-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <div className="font-semibold">{i.name}</div>
                    <div className="text-[12px] text-muted">
                      {i.sku} · {i.packLabel}
                      {i.storageClass ? ` · ${tj(`storage.${i.storageClass}`)}` : ''}
                    </div>
                  </div>
                  <b className="whitespace-nowrap text-[16px]">× {i.quantity}</b>
                </li>
              ))}
            </ul>
          </section>

          <section
            className="mt-4 rounded-card border border-line bg-surface p-4"
            aria-labelledby="label-h"
          >
            <h2 id="label-h" className="m-0 text-[16px] font-extrabold">
              {t('shipLabel')}
            </h2>
            {job.shipLabel ? (
              <div className="mt-2 text-[14px]">
                <div className="font-semibold">{job.shipLabel.receiverName}</div>
                <div>{job.shipLabel.phone}</div>
                {job.shipLabel.addressLines.map((l) => (
                  <div key={l}>{l}</div>
                ))}
              </div>
            ) : (
              <p className="m-0 mt-2 text-[13px] text-muted">{t('shipLabelLater')}</p>
            )}
          </section>

          {job.actions.length > 0 ? (
            <section
              className="mt-4 rounded-card border border-line bg-surface p-4"
              aria-labelledby="act-h"
            >
              <h2 id="act-h" className="m-0 text-[16px] font-extrabold">
                {t('actions')}
              </h2>
              {actionError ? (
                <div className="mt-2">
                  <ActionError error={actionError} />
                </div>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-2">
                {SIMPLE.filter((a) => (job.actions as string[]).includes(a)).map((a) => (
                  <Button
                    key={a}
                    loading={busy === a}
                    disabled={busy !== null}
                    onClick={() => void act(a)}
                  >
                    {tj(`actions.${a}`)}
                  </Button>
                ))}
                {(['REJECT', 'BLOCK'] as const)
                  .filter((a) => (job.actions as string[]).includes(a))
                  .map((a) => (
                    <Button
                      key={a}
                      variant="ghost"
                      disabled={busy !== null}
                      onClick={() => setForm(form === a ? null : a)}
                    >
                      {tj(`actions.${a}`)}
                    </Button>
                  ))}
              </div>
              {form ? (
                <form
                  className="mt-4 grid gap-3"
                  onSubmit={(e) => submitReason(e, form)}
                  noValidate
                  aria-label={tj(`actions.${form}`)}
                >
                  <Field id="reasonCode" label={t('reason')}>
                    {(f) => (
                      <Select {...f} name="reasonCode" required defaultValue="">
                        <option value="" disabled>
                          {t('reasonPick')}
                        </option>
                        {reasons.map((r) => (
                          <option key={r} value={r}>
                            {tj(`reasons.${r}`)}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                  <Field id="note" label={t('note')} hint={t('noteHint')}>
                    {(f) => <TextInput {...f} name="note" maxLength={500} />}
                  </Field>
                  <div>
                    <Button type="submit" loading={busy === form} disabled={busy !== null}>
                      {t('send')}
                    </Button>
                  </div>
                </form>
              ) : null}
            </section>
          ) : null}

          <section
            className="mt-4 rounded-card border border-line bg-surface p-4"
            aria-labelledby="tl-h"
          >
            <h2 id="tl-h" className="m-0 text-[16px] font-extrabold">
              {t('history')}
            </h2>
            <ol className="m-0 mt-2 grid list-none gap-1 p-0 text-[13px]">
              {job.timeline.map((e, i) => (
                <li key={`${e.to}-${i}`} className="flex justify-between gap-3">
                  <span>{tj(`status.${e.to}`)}</span>
                  <span className="text-muted">{dateTimeText(e.at)}</span>
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}
    </main>
  );
}

export default function FactoryJobPage() {
  return (
    <AuthGate realm="FACTORY">
      <JobDetail />
    </AuthGate>
  );
}
