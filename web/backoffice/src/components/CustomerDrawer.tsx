'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { CustomerDetail } from '@bizgo/contracts';
import { Button, ErrorState, Skeleton } from '@bizgo/ui-web';
import { useBackoffice } from '@/components/AuthGate';
import { CustomerKindPills } from '@/components/CustomerBits';
import { Avatar, IconPhone, IconUser } from '@/components/OrderBits';
import { SideDrawer } from '@/components/SideDrawer';
import { dateTimeText, numText, vndText } from '@/lib/format';

/** Quick view of one customer from the list: contact, purchase totals and latest orders. Read-only. */
export function CustomerDrawer({
  customerId,
  onClose,
}: {
  customerId: string;
  onClose: () => void;
}) {
  const t = useTranslations('customers');
  const to = useTranslations('orders');
  const { api } = useBackoffice();
  const [c, setC] = useState<CustomerDetail | null>(null);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(() => {
    setError(null);
    api.admin.customers.get(customerId).then(setC, setError);
  }, [api, customerId]);
  useEffect(() => {
    setC(null);
    load();
  }, [load]);

  return (
    <SideDrawer title={t('drawerTitle')} closeLabel={t('close')} onClose={onClose}>
      {error && !c ? (
        <ErrorState
          title={t('loadFailed')}
          description=""
          action={<Button onClick={load}>{t('retry')}</Button>}
        />
      ) : !c ? (
        <div aria-busy="true" className="space-y-3">
          <Skeleton className="h-20" />
          <Skeleton className="h-28" />
          <Skeleton className="h-40" />
        </div>
      ) : (
        <>
          <div className="flex items-start gap-3 pb-4">
            <Avatar name={c.displayName} />
            <div className="min-w-0 flex-1">
              <p className="m-0 break-words text-[20px] font-extrabold leading-tight">
                {c.displayName}
              </p>
              <p className="m-0 mt-1 text-[13px] text-muted">
                {t('registeredAt', { time: dateTimeText(c.registeredAt) })}
              </p>
              <p className="m-0 mt-0.5 text-[13px] text-muted">
                {c.lastLoginAt
                  ? t('lastLogin', { time: dateTimeText(c.lastLoginAt) })
                  : t('neverLoggedIn')}
              </p>
            </div>
          </div>
          <div className="mb-4">
            <CustomerKindPills c={c} />
            {c.status === 'SUSPENDED' ? (
              <span className="ml-2 inline-flex rounded-full bg-[#fde8e8] px-2.5 py-1 text-[12px] font-bold text-danger">
                {t('suspended')}
              </span>
            ) : null}
          </div>

          <section className="border-t border-line py-4">
            <h3 className="m-0 mb-3 text-[15px] font-extrabold">{t('contact')}</h3>
            <ul className="m-0 list-none space-y-2 p-0 text-[14px]">
              <li className="flex items-start gap-2.5">
                <IconUser className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
                <span className="break-all">{c.email ?? '—'}</span>
              </li>
              <li className="flex items-start gap-2.5">
                <IconPhone className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
                <span>{c.phone ?? '—'}</span>
              </li>
            </ul>
            <p className="m-0 mt-2 text-[12px] text-muted">{t('piiMasked')}</p>
          </section>

          <dl className="m-0 grid grid-cols-2 gap-3 border-t border-line py-4 text-[14px]">
            <div>
              <dt className="text-[12px] text-muted">{t('colOrders')}</dt>
              <dd className="m-0 text-[20px] font-extrabold">{numText(c.orderCount)}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-muted">{t('colSpent')}</dt>
              <dd className="m-0 text-[20px] font-extrabold">{vndText(c.totalSpentVnd)}</dd>
            </div>
          </dl>

          <section className="border-t border-line py-4">
            <h3 className="m-0 mb-3 text-[15px] font-extrabold">{t('recentOrders')}</h3>
            {c.recentOrders.length === 0 ? (
              <p className="m-0 text-[14px] text-muted">{t('noOrders')}</p>
            ) : (
              <ul className="m-0 list-none space-y-2 p-0">
                {c.recentOrders.map((o) => (
                  <li
                    key={o.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-line px-3 py-2 text-[13px]"
                  >
                    <span className="min-w-0">
                      <Link
                        href={`/admin/orders/${o.id}`}
                        className="font-bold text-green underline"
                      >
                        {o.orderNumber}
                      </Link>
                      {o.isTest ? (
                        <span className="ml-1.5 rounded-md bg-[#fff1e6] px-1.5 py-0.5 text-[11px] font-bold text-orange-deep">
                          {to('test')}
                        </span>
                      ) : null}
                      <span className="block text-[12px] text-muted">
                        {dateTimeText(o.createdAt)} ·{' '}
                        {to(`statusLabels.${o.status}` as 'statusLabels.CONFIRMED')}
                      </span>
                    </span>
                    <strong>{vndText(o.totalVnd)}</strong>
                  </li>
                ))}
              </ul>
            )}
            <p className="m-0 mt-2 text-[12px] text-muted">{t('spentNote')}</p>
          </section>
        </>
      )}
    </SideDrawer>
  );
}
