'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { AdminInquiry, InquiriesSummary, InquiryKind, InquiryStatus } from '@bizgo/contracts';
import { Badge, EmptyState, Field, Skeleton, TextInput } from '@bizgo/ui-web';
import { ActionError } from '@/components/ActionError';
import { WideModal } from '@/components/accounts/AccountsParts';
import { AdminShell } from '@/components/AdminShell';
import { AuthGate, useBackoffice } from '@/components/AuthGate';
import { dateTimeText } from '@/lib/format';
import { useNotify } from '@/lib/use-notify';
import { Select } from '@/components/Select';

const KINDS: InquiryKind[] = ['QUOTE', 'CONTACT', 'NEWSLETTER'];
const STATUSES: InquiryStatus[] = ['NEW', 'IN_PROGRESS', 'DONE', 'SPAM'];
const PAGE = 20;
const tone = (s: InquiryStatus) =>
  s === 'NEW' ? 'orange' : s === 'DONE' ? 'green' : s === 'SPAM' ? 'danger' : 'neutral';

function Inbox() {
  const t = useTranslations('inquiries');
  const { api, session } = useBackoffice();
  const notify = useNotify();
  const canHandle = session.permissions.includes('support:handle');
  const [kind, setKind] = useState<InquiryKind | ''>('QUOTE');
  const [status, setStatus] = useState<InquiryStatus | ''>('');
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [pageNo, setPageNo] = useState(1);
  const [rows, setRows] = useState<AdminInquiry[] | null>(null);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<InquiriesSummary | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [open, setOpen] = useState<AdminInquiry | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);

  const dateBad = !!from && !!to && from > to;

  const load = useCallback(async () => {
    if (dateBad) return;
    const base = {
      ...(kind ? { kind } : {}),
      ...(search.trim() ? { search: search.trim() } : {}),
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
    };
    try {
      const [list, sum] = await Promise.all([
        api.admin.inquiries.list({
          ...base,
          ...(status ? { status } : {}),
          page: pageNo,
          limit: PAGE,
        }),
        api.admin.inquiries.summary(base),
      ]);
      setRows(list.items);
      setTotal(list.total);
      setSummary(sum);
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, [api, kind, status, search, from, to, pageNo, dateBad]);
  useEffect(() => {
    const id = setTimeout(() => void load(), search ? 250 : 0);
    return () => clearTimeout(id);
  }, [load, search]);

  // any filter change returns to the first page
  const reset =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      setPageNo(1);
      set(v);
    };

  async function change(r: AdminInquiry, next: InquiryStatus) {
    setBusy(true);
    setActionError(null);
    try {
      await api.admin.inquiries.setStatus(r.id, next);
      notify.ok('inquiryStatus');
      setOpen({ ...r, status: next });
      await load();
    } catch (e) {
      setActionError(e);
      notify.fail(e);
    } finally {
      setBusy(false);
    }
  }

  const pages = Math.max(1, Math.ceil(total / PAGE));

  return (
    <AdminShell>
      <div className="admin-head">
        <h1 className="m-0 text-2xl font-extrabold">{t('title')}</h1>
        <p className="m-0 mt-1 text-[13px] text-muted">{t('hint')}</p>
      </div>

      <ul className="m-0 mt-4 grid list-none grid-cols-2 gap-3 p-0 min-[1100px]:grid-cols-4">
        {STATUSES.map((s) => (
          <li key={s}>
            <button
              type="button"
              aria-pressed={status === s}
              onClick={() => reset(setStatus)(status === s ? '' : s)}
              className={`w-full rounded-card border bg-surface p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus ${status === s ? 'border-green' : 'border-line'}`}
            >
              <span className="block text-[13px] text-muted">{t(`statuses.${s}`)}</span>
              {summary ? (
                <span className="mt-1 block text-2xl font-extrabold">{summary[s]}</span>
              ) : (
                <Skeleton className="mt-2 h-8 w-12" />
              )}
            </button>
          </li>
        ))}
      </ul>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 min-[1100px]:grid-cols-[minmax(0,1fr)_170px_160px_160px]">
        <Field id="iq-q" label={t('search')}>
          {(a) => (
            <TextInput
              {...a}
              type="search"
              value={search}
              maxLength={100}
              onChange={(e) => reset(setSearch)(e.target.value)}
            />
          )}
        </Field>
        <Field id="iq-kind" label={t('kind')}>
          {(a) => (
            <Select
              {...a}
              value={kind}
              onChange={(e) => reset(setKind)(e.target.value as InquiryKind | '')}
            >
              <option value="">{t('all')}</option>
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`kinds.${k}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field id="iq-from" label={t('from')} error={dateBad ? t('dateOrder') : undefined}>
          {(a) => (
            <TextInput
              {...a}
              type="date"
              value={from}
              onChange={(e) => reset(setFrom)(e.target.value)}
            />
          )}
        </Field>
        <Field id="iq-to" label={t('to')}>
          {(a) => (
            <TextInput
              {...a}
              type="date"
              value={to}
              onChange={(e) => reset(setTo)(e.target.value)}
            />
          )}
        </Field>
      </div>

      {error ? (
        <div className="mt-4">
          <ActionError error={error} onRetry={() => void load()} />
        </div>
      ) : !rows ? (
        <Skeleton className="mt-4 h-48" />
      ) : rows.length === 0 ? (
        <div className="mt-4">
          <EmptyState title={t('empty')} />
        </div>
      ) : (
        <>
          <div className="mt-3 overflow-x-auto rounded-card border border-line bg-surface">
            <table className="w-full min-w-[820px] border-collapse text-left text-[13px]">
              <caption className="sr-only">{t('title')}</caption>
              <thead className="bg-green-soft text-muted">
                <tr>
                  {['colWho', 'colKind', 'colMessage', 'colWhen', 'colStatus'].map((c) => (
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
                {rows.map((r) => (
                  <tr key={r.id} className="border-t border-line align-top">
                    <td className="px-4 py-3">
                      <p className="m-0 font-extrabold">{r.fullName ?? r.email ?? '—'}</p>
                      <p className="m-0 text-muted">
                        {r.phone ?? ''}
                        {r.phone && r.province ? ' · ' : ''}
                        {r.province ?? ''}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      {t(`kinds.${r.kind}`)}
                      {r.businessType ? (
                        <p className="m-0 text-muted">{t(`business.${r.businessType}`)}</p>
                      ) : null}
                    </td>
                    <td className="max-w-[320px] px-4 py-3 text-muted">
                      <span className="line-clamp-2 whitespace-pre-line">{r.message ?? '—'}</span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-muted">
                      {dateTimeText(r.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={tone(r.status)}>{t(`statuses.${r.status}`)}</Badge>
                      {r.handledByName ? (
                        <p className="m-0 mt-1 text-[12px] text-muted">{r.handledByName}</p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setActionError(null);
                          setOpen(r);
                        }}
                        className="min-h-tap rounded-control border border-line bg-surface px-3 text-[13px] font-bold hover:bg-green-soft"
                      >
                        {t('view')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[13px] text-muted">
            <span>{t('count', { n: rows.length, total })}</span>
            <span className="flex items-center gap-2">
              <button
                type="button"
                disabled={pageNo <= 1}
                onClick={() => setPageNo(pageNo - 1)}
                className="min-h-tap rounded-control border border-line bg-surface px-3 font-bold disabled:opacity-40"
              >
                ‹
              </button>
              {t('page', { p: pageNo, n: pages })}
              <button
                type="button"
                disabled={pageNo >= pages}
                onClick={() => setPageNo(pageNo + 1)}
                className="min-h-tap rounded-control border border-line bg-surface px-3 font-bold disabled:opacity-40"
              >
                ›
              </button>
            </span>
          </div>
        </>
      )}

      {open ? (
        <WideModal
          title={open.fullName ?? open.email ?? t(`kinds.${open.kind}`)}
          lead={`${t(`kinds.${open.kind}`)} · ${dateTimeText(open.createdAt)}`}
          confirmLabel={t('close')}
          cancelLabel={t('close')}
          hideCancel
          busy={busy}
          onConfirm={() => setOpen(null)}
          onCancel={() => setOpen(null)}
          form={
            <dl className="m-0 grid gap-3 text-[13px]">
              {(
                [
                  ['phone', open.phone],
                  ['email', open.email],
                  ['province', open.province],
                  ['business', open.businessType ? t(`business.${open.businessType}`) : null],
                  ['topic', open.topic ? t(`topics.${open.topic}`) : null],
                ] as const
              )
                .filter(([, v]) => v)
                .map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-muted">{t(`field_${k}`)}</dt>
                    <dd className="m-0 break-all font-semibold">{v}</dd>
                  </div>
                ))}
              <div>
                <dt className="text-muted">{t('colMessage')}</dt>
                <dd className="m-0 whitespace-pre-line">{open.message ?? '—'}</dd>
              </div>
            </dl>
          }
          aside={
            <>
              <p className="m-0 mb-2 text-[13px] font-extrabold">{t('handling')}</p>
              <p className="m-0 mb-3 text-[12px] text-muted">
                {open.handledByName
                  ? t('lastHandled', {
                      name: open.handledByName,
                      when: dateTimeText(open.updatedAt),
                    })
                  : t('untouched')}
              </p>
              {canHandle ? (
                <div role="group" aria-label={t('status')} className="grid gap-2">
                  {STATUSES.map((s) => (
                    <button
                      key={s}
                      type="button"
                      disabled={busy || open.status === s}
                      aria-pressed={open.status === s}
                      onClick={() => void change(open, s)}
                      className={`min-h-tap rounded-control border px-3 text-left text-[13px] font-bold disabled:cursor-default ${open.status === s ? 'border-green bg-green-mint text-green' : 'border-line bg-surface hover:bg-green-soft'}`}
                    >
                      {t(`statuses.${s}`)}
                    </button>
                  ))}
                </div>
              ) : null}
              {actionError ? <ActionError error={actionError} /> : null}
            </>
          }
        />
      ) : null}
    </AdminShell>
  );
}

export default function InquiriesPage() {
  return (
    <AuthGate realm="ADMIN">
      <Inbox />
    </AuthGate>
  );
}
