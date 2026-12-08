'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { Promotion, PromotionInput, PromotionState } from '@bizgo/contracts';
import { Badge, Button, EmptyState, Field, Skeleton, TextInput } from '@bizgo/ui-web';
import { ActionError } from '@/components/ActionError';
import { RowMenu, WideModal, type MenuAction } from '@/components/accounts/AccountsParts';
import { AdminShell } from '@/components/AdminShell';
import { AuthGate, useBackoffice } from '@/components/AuthGate';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { dateTimeText } from '@/lib/format';
import { money } from '@/lib/revenue';
import { useNotify } from '@/lib/use-notify';
import { Select } from '@/components/Select';

const STATES: PromotionState[] = ['LIVE', 'SCHEDULED', 'PAUSED', 'EXHAUSTED', 'ENDED'];
const tone = (s: PromotionState) =>
  s === 'LIVE' ? 'green' : s === 'SCHEDULED' ? 'orange' : s === 'EXHAUSTED' ? 'danger' : 'neutral';

type Counts = Record<PromotionState, number>;
type Pending = { promo: Promotion; action: 'pause' | 'resume' | 'end' };

/** Value of one input date as a Vietnam-time instant: start of day, or last second of the day for an end. */
const vnDate = (ymd: string, end: boolean) => `${ymd}T${end ? '23:59:59' : '00:00:00'}+07:00`;

export default function PromotionsPage() {
  return (
    <AuthGate realm="ADMIN">
      <Promotions />
    </AuthGate>
  );
}

function Promotions() {
  const t = useTranslations('promotions');
  const { api, session } = useBackoffice();
  const notify = useNotify();
  const canWrite = session.permissions.includes('price:write');
  const [items, setItems] = useState<Promotion[] | null>(null);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [q, setQ] = useState('');
  const [state, setState] = useState<'' | PromotionState>('');
  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);

  const load = useCallback(async () => {
    try {
      const r = await api.admin.promotions.list({ limit: 200 });
      setItems(r.items);
      setCounts(r.counts);
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, [api]);
  useEffect(() => {
    void load();
  }, [load]);

  const shown = useMemo(() => {
    if (!items) return null;
    const n = q.trim().toLocaleLowerCase('vi');
    return items.filter(
      (p) =>
        (!state || p.state === state) &&
        (!n ||
          p.code.toLocaleLowerCase('vi').includes(n) ||
          p.name.toLocaleLowerCase('vi').includes(n)),
    );
  }, [items, q, state]);

  const valueText = (p: Promotion) => (p.type === 'PERCENT' ? `${p.value}%` : money(p.value));

  async function confirm() {
    if (!pending) return;
    setBusy(true);
    setActionError(null);
    try {
      await api.admin.promotions.act(pending.promo.id, pending.action);
      notify.ok('promotionUpdated');
      setPending(null);
      await load();
    } catch (e) {
      setActionError(e);
      notify.fail(e);
    } finally {
      setBusy(false);
    }
  }

  const menu = (p: Promotion): MenuAction[] => {
    const ask = (action: Pending['action']) => () => {
      setActionError(null);
      setPending({ promo: p, action });
    };
    const out: MenuAction[] = [];
    if (p.state === 'PAUSED')
      out.push({ key: 'resume', label: t('resume'), onSelect: ask('resume') });
    if (p.state === 'LIVE' || p.state === 'EXHAUSTED' || p.state === 'SCHEDULED')
      out.push({ key: 'pause', label: t('pause'), onSelect: ask('pause') });
    if (p.state === 'LIVE' || p.state === 'EXHAUSTED' || p.state === 'PAUSED')
      out.push({ key: 'end', label: t('end'), danger: true, onSelect: ask('end') });
    return out;
  };

  return (
    <AdminShell>
      <div className="admin-head flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="m-0 text-2xl font-extrabold">{t('title')}</h1>
          <p className="m-0 mt-1 text-[13px] text-muted">{t('subtitle')}</p>
        </div>
        {canWrite ? <Button onClick={() => setCreating(true)}>{t('add')}</Button> : null}
      </div>

      <ul className="m-0 mt-4 grid list-none grid-cols-2 gap-3 p-0 min-[1100px]:grid-cols-5">
        {STATES.map((s) => (
          <li key={s}>
            <button
              type="button"
              aria-pressed={state === s}
              onClick={() => setState(state === s ? '' : s)}
              className={`w-full rounded-card border bg-surface p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus ${state === s ? 'border-green' : 'border-line'}`}
            >
              <span className="block text-[13px] text-muted">{t(`state_${s}`)}</span>
              {counts ? (
                <span className="mt-1 block text-2xl font-extrabold">{counts[s]}</span>
              ) : (
                <Skeleton className="mt-2 h-8 w-12" />
              )}
            </button>
          </li>
        ))}
      </ul>

      <div className="mt-4 max-w-[480px]">
        <Field id="pr-q" label={t('search')}>
          {(a) => (
            <TextInput
              {...a}
              type="search"
              value={q}
              maxLength={60}
              onChange={(e) => setQ(e.target.value)}
            />
          )}
        </Field>
      </div>

      {error ? (
        <div className="mt-4">
          <ActionError error={error} onRetry={() => void load()} />
        </div>
      ) : !shown ? (
        <Skeleton className="mt-4 h-48" />
      ) : items && items.length === 0 ? (
        <div className="mt-4">
          <EmptyState title={t('empty')} />
        </div>
      ) : shown.length === 0 ? (
        <div className="mt-4">
          <EmptyState title={t('noMatch')} />
        </div>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-card border border-line bg-surface">
          <table className="w-full min-w-[900px] border-collapse text-left text-[13px]">
            <caption className="sr-only">{t('title')}</caption>
            <thead className="bg-green-soft text-muted">
              <tr>
                {[
                  'colCode',
                  'colValue',
                  'colRules',
                  'colUsage',
                  'colPeriod',
                  'colState',
                  'colGiven',
                ].map((c) => (
                  <th key={c} scope="col" className="px-4 py-3 font-semibold">
                    {t(c)}
                  </th>
                ))}
                {canWrite ? (
                  <th scope="col" className="px-4 py-3 text-right font-semibold">
                    {t('colActions')}
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => {
                const actions = menu(p);
                return (
                  <tr key={p.id} className="border-t border-line align-middle">
                    <td className="px-4 py-3">
                      <p className="m-0 font-mono font-extrabold">{p.code}</p>
                      <p className="m-0 text-muted">{p.name}</p>
                    </td>
                    <td className="px-4 py-3 font-extrabold">{valueText(p)}</td>
                    <td className="px-4 py-3 text-muted">
                      {p.minSubtotalVnd ? (
                        <span className="block">
                          {t('ruleMin', { v: money(p.minSubtotalVnd) })}
                        </span>
                      ) : null}
                      {p.maxDiscountVnd ? (
                        <span className="block">
                          {t('ruleCap', { v: money(p.maxDiscountVnd) })}
                        </span>
                      ) : null}
                      <span className="block">{t('rulePerUser', { n: p.perUserLimit })}</span>
                    </td>
                    <td className="px-4 py-3">
                      {p.usedCount}
                      {p.usageLimit ? ` / ${p.usageLimit}` : ` · ${t('unlimited')}`}
                    </td>
                    <td className="px-4 py-3 text-muted">
                      {dateTimeText(p.validFrom)}
                      <br />
                      {p.validTo ? `→ ${dateTimeText(p.validTo)}` : t('openEnded')}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={tone(p.state)}>{t(`state_${p.state}`)}</Badge>
                    </td>
                    <td className="px-4 py-3 text-muted">{money(p.discountedVnd)}</td>
                    {canWrite ? (
                      <td className="px-4 py-3 text-right">
                        {actions.length > 0 ? (
                          <RowMenu label={t('menu', { code: p.code })} actions={actions} />
                        ) : null}
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {creating ? (
        <CreateModal
          onClose={() => setCreating(false)}
          onDone={async () => {
            setCreating(false);
            notify.ok('promotionCreated');
            await load();
          }}
        />
      ) : null}

      {pending ? (
        <ConfirmDialog
          title={t(`${pending.action}Title`)}
          confirmLabel={t(`${pending.action}Confirm`)}
          cancelLabel={t('cancel')}
          tone={pending.action === 'end' ? 'orange' : 'primary'}
          busy={busy}
          onConfirm={() => void confirm()}
          onCancel={() => setPending(null)}
        >
          <p className="m-0">{t(`${pending.action}Text`, { code: pending.promo.code })}</p>
          {actionError ? <ActionError error={actionError} onRetry={() => void confirm()} /> : null}
        </ConfirmDialog>
      ) : null}
    </AdminShell>
  );
}

function CreateModal({ onClose, onDone }: { onClose: () => void; onDone: () => Promise<void> }) {
  const t = useTranslations('promotions');
  const { api } = useBackoffice();
  const [f, setF] = useState({
    code: '',
    name: '',
    type: 'PERCENT' as 'PERCENT' | 'FIXED',
    value: '',
    min: '',
    cap: '',
    limit: '',
    perUser: '1',
    from: '',
    to: '',
  });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });

  const int = (s: string) => (s.trim() === '' ? undefined : Number(s));
  const bad = (s: string, min = 1) =>
    s.trim() !== '' && (!Number.isInteger(Number(s)) || Number(s) < min);

  function validate() {
    const e: Record<string, string> = {};
    if (!/^[A-Za-z0-9_-]{3,30}$/.test(f.code.trim())) e.code = t('codeInvalid');
    if (f.name.trim().length < 2) e.name = t('nameInvalid');
    const v = Number(f.value);
    if (!Number.isInteger(v) || v < 1 || (f.type === 'PERCENT' && v > 100)) {
      e.value = f.type === 'PERCENT' ? t('percentInvalid') : t('amountInvalid');
    }
    if (bad(f.min)) e.min = t('amountInvalid');
    if (bad(f.cap)) e.cap = t('amountInvalid');
    if (bad(f.limit)) e.limit = t('countInvalid');
    if (bad(f.perUser) || f.perUser.trim() === '') e.perUser = t('countInvalid');
    if (f.from && f.to && f.to < f.from) e.to = t('periodInvalid');
    setErrs(e);
    return Object.keys(e).length === 0;
  }

  async function submit() {
    if (!validate()) return;
    setBusy(true);
    setError(null);
    const body: PromotionInput = {
      code: f.code.trim(),
      name: f.name.trim(),
      type: f.type,
      value: Number(f.value),
      perUserLimit: Number(f.perUser),
      ...(int(f.min) !== undefined ? { minSubtotalVnd: int(f.min) as number } : {}),
      ...(int(f.cap) !== undefined ? { maxDiscountVnd: int(f.cap) as number } : {}),
      ...(int(f.limit) !== undefined ? { usageLimit: int(f.limit) as number } : {}),
      ...(f.from ? { validFrom: vnDate(f.from, false) } : {}),
      ...(f.to ? { validTo: vnDate(f.to, true) } : {}),
    };
    try {
      await api.admin.promotions.create(body);
      await onDone();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  const text = (
    id: string,
    k: keyof typeof f,
    label: string,
    opts: { hint?: string; mode?: 'numeric'; max?: number } = {},
  ) => (
    <Field id={id} label={label} hint={opts.hint} error={errs[k]}>
      {(a) => (
        <TextInput
          {...a}
          value={f[k]}
          maxLength={opts.max ?? 120}
          {...(opts.mode ? { inputMode: opts.mode } : {})}
          onChange={set(k)}
        />
      )}
    </Field>
  );

  return (
    <WideModal
      title={t('createTitle')}
      lead={t('createLead')}
      confirmLabel={t('createSubmit')}
      cancelLabel={t('cancel')}
      busy={busy}
      onConfirm={() => void submit()}
      onCancel={onClose}
      form={
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {text('pc-code', 'code', t('code'), { hint: t('codeHint'), max: 30 })}
          {text('pc-name', 'name', t('name'))}
          <Field id="pc-type" label={t('type')}>
            {(a) => (
              <Select
                {...a}
                value={f.type}
                onChange={(e) => setF({ ...f, type: e.target.value as 'PERCENT' | 'FIXED' })}
              >
                <option value="PERCENT">{t('type_PERCENT')}</option>
                <option value="FIXED">{t('type_FIXED')}</option>
              </Select>
            )}
          </Field>
          {text('pc-value', 'value', f.type === 'PERCENT' ? t('valuePercent') : t('valueAmount'), {
            mode: 'numeric',
            max: 15,
          })}
          {error ? <ActionError error={error} onRetry={() => void submit()} /> : null}
        </form>
      }
      aside={
        <div className="grid gap-0">
          <p className="m-0 mb-2 text-[13px] font-extrabold">{t('conditions')}</p>
          {text('pc-min', 'min', t('minSubtotal'), {
            hint: t('optional'),
            mode: 'numeric',
            max: 15,
          })}
          {f.type === 'PERCENT'
            ? text('pc-cap', 'cap', t('cap'), { hint: t('optional'), mode: 'numeric', max: 15 })
            : null}
          {text('pc-limit', 'limit', t('usageLimit'), {
            hint: t('usageHint'),
            mode: 'numeric',
            max: 8,
          })}
          {text('pc-peruser', 'perUser', t('perUser'), { mode: 'numeric', max: 4 })}
          <Field id="pc-from" label={t('from')} hint={t('fromHint')}>
            {(a) => <TextInput {...a} type="date" value={f.from} onChange={set('from')} />}
          </Field>
          <Field id="pc-to" label={t('to')} hint={t('toHint')} error={errs.to}>
            {(a) => <TextInput {...a} type="date" value={f.to} onChange={set('to')} />}
          </Field>
        </div>
      }
    />
  );
}
