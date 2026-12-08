'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { RevenueChannel, RevenueReport } from '@bizgo/contracts';
import { Skeleton } from '@bizgo/ui-web';
import { ActionError } from '@/components/ActionError';
import { AdminShell } from '@/components/AdminShell';
import { AuthGate, useBackoffice } from '@/components/AuthGate';
import {
  deltaPct,
  matchPreset,
  money,
  presetRange,
  type DateRange,
  type RangePreset,
} from '@/lib/revenue';

const PRESETS: RangePreset[] = ['7d', '30d', 'quarter'];
const CHANNELS: RevenueChannel[] = ['RETAIL', 'WHOLESALE'];
const nf = new Intl.NumberFormat('vi-VN');
const pct = new Intl.NumberFormat('vi-VN', { signDisplay: 'exceptZero', maximumFractionDigits: 1 });
const share = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

type ByChannel = Partial<Record<RevenueChannel, RevenueReport>>;

export default function ChannelsPage() {
  return (
    <AuthGate realm="ADMIN">
      <Channels />
    </AuthGate>
  );
}

function Channels() {
  const t = useTranslations('channels');
  const tr = useTranslations('revenue');
  const { api, session } = useBackoffice();
  const [range, setRange] = useState<DateRange>(() => presetRange('30d'));
  const [data, setData] = useState<ByChannel | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [n, setN] = useState(0);
  const profit = session.permissions.includes('margin:read');
  const active = matchPreset(range);

  useEffect(() => {
    let alive = true;
    setData(null);
    setError(null);
    Promise.all(CHANNELS.map((channel) => api.admin.revenue.report({ ...range, channel }))).then(
      (rs) => alive && setData(Object.fromEntries(CHANNELS.map((c, i) => [c, rs[i]])) as ByChannel),
      (e) => alive && setError(e),
    );
    return () => {
      alive = false;
    };
  }, [api, range, n]);

  const total = data ? CHANNELS.reduce((s, c) => s + (data[c]?.current.revenueVnd ?? 0), 0) : 0;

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
        {t('scopeNote')}
      </p>

      <div
        role="group"
        aria-label={tr('range.label')}
        className="mt-4 flex w-fit gap-1 rounded-control bg-green-soft p-1"
      >
        {PRESETS.map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={active === p}
            onClick={() => setRange(presetRange(p))}
            className={`min-h-[36px] rounded-[8px] px-4 text-[13px] font-bold ${active === p ? 'bg-surface text-green shadow-card' : 'text-muted hover:text-ink'}`}
          >
            {tr(`presets.${p}`)}
          </button>
        ))}
      </div>

      {error ? (
        <div className="mt-4">
          <ActionError error={error} onRetry={() => setN((x) => x + 1)} />
        </div>
      ) : !data ? (
        <Skeleton className="mt-4 h-56" />
      ) : (
        <>
          <div
            role="img"
            aria-label={t('shareAria')}
            className="mt-4 flex h-3 overflow-hidden rounded-full bg-green-soft"
          >
            {total > 0
              ? CHANNELS.map((c, i) => {
                  const v = data[c]?.current.revenueVnd ?? 0;
                  return v > 0 ? (
                    <span
                      key={c}
                      style={{ width: `${(v / total) * 100}%` }}
                      className={i === 0 ? 'bg-green' : 'bg-[#f2a65a]'}
                    />
                  ) : null;
                })
              : null}
          </div>

          <ul className="m-0 mt-4 grid list-none gap-4 p-0 md:grid-cols-2">
            {CHANNELS.map((c, i) => {
              const r = data[c];
              const cur = r?.current;
              const delta = r && cur ? deltaPct(cur.revenueVnd, r.previous.revenueVnd) : null;
              const empty = !cur || cur.orders === 0;
              return (
                <li key={c} className="rounded-card border border-line bg-surface p-5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="m-0 flex items-center gap-2 text-base font-extrabold">
                      <span
                        aria-hidden="true"
                        className={`inline-block h-3 w-3 rounded-full ${i === 0 ? 'bg-green' : 'bg-[#f2a65a]'}`}
                      />
                      {t(`name_${c}`)}
                    </h2>
                    <span className="text-[13px] font-semibold text-muted">
                      {total > 0 && cur
                        ? t('share', { p: share.format((cur.revenueVnd / total) * 100) })
                        : '—'}
                    </span>
                  </div>
                  <p className="m-0 mt-1 text-[12px] text-muted">{t(`desc_${c}`)}</p>
                  {empty ? (
                    <p className="m-0 mt-4 rounded-control bg-green-soft p-3 text-[13px] text-muted">
                      {t(`empty_${c}`)}
                    </p>
                  ) : (
                    <dl className="m-0 mt-4 grid grid-cols-2 gap-3 text-[13px]">
                      <div>
                        <dt className="text-muted">{t('revenue')}</dt>
                        <dd className="m-0 text-lg font-extrabold">{money(cur.revenueVnd)}</dd>
                        <dd className="m-0 text-[12px] text-muted">
                          {delta === null
                            ? t('noPrevious')
                            : t('vsPrevious', { p: pct.format(delta) })}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted">{t('orders')}</dt>
                        <dd className="m-0 text-lg font-extrabold">{nf.format(cur.orders)}</dd>
                      </div>
                      <div>
                        <dt className="text-muted">{t('avg')}</dt>
                        <dd className="m-0 font-semibold">{money(cur.avgOrderVnd)}</dd>
                      </div>
                      {profit ? (
                        <div>
                          <dt className="text-muted">{t('profit')}</dt>
                          <dd className="m-0 font-semibold">
                            {cur.grossProfitVnd === null ? '—' : money(cur.grossProfitVnd)}
                          </dd>
                        </div>
                      ) : null}
                    </dl>
                  )}
                </li>
              );
            })}
          </ul>

          <section
            className="mt-4 rounded-card border border-line bg-surface p-5"
            aria-labelledby="ch-next"
          >
            <h2 id="ch-next" className="m-0 text-base font-extrabold">
              {t('manageTitle')}
            </h2>
            <ul className="m-0 mt-2 grid list-none gap-2 p-0 text-[13px] sm:grid-cols-2">
              {(
                [
                  ['/admin/wholesalePricing', 'linkPricing', 'price:read:tier'],
                  ['/admin/agents', 'linkAgents', 'wholesale:review'],
                  ['/admin/promotions', 'linkPromotions', 'discount:approve'],
                  ['/admin/reports', 'linkReports', 'order:read:all'],
                ] as const
              )
                .filter(([, , perm]) => session.permissions.includes(perm))
                .map(([href, key]) => (
                  <li key={href}>
                    <Link
                      href={href}
                      className="flex min-h-tap items-center rounded-control border border-line px-3 font-bold text-green hover:bg-green-mint"
                    >
                      {t(key)} →
                    </Link>
                  </li>
                ))}
            </ul>
          </section>
        </>
      )}
    </AdminShell>
  );
}
