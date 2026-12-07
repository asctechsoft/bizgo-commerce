'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Loader } from '@bizgo/ui-web';
import type { OrderListItem } from '@bizgo/contracts';
import { browserApi } from '@/lib/api';
import { formatDateTime, formatVnd } from '@/lib/format';
import { useLoad } from '@/lib/use-load';
import { addressLine } from './AddressesView';
import { ApiErrorBox } from './ApiErrorBox';
import { Chip, Thumb, useLabels } from './OrdersView';

const RECENT_ORDERS = 3;
const RECENT_PRODUCTS = 4;

/** Distinct lines from the latest orders, newest first. No price/stock claims — it is only history. */
function recentProducts(orders: OrderListItem[]) {
  const seen = new Set<string>();
  const out: {
    key: string;
    orderId: string;
    orderNumber: string;
    line: OrderListItem['preview'][number];
  }[] = [];
  for (const o of orders) {
    for (const line of o.preview) {
      const key = `${line.name}|${line.packLabel}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ key, orderId: o.id, orderNumber: o.orderNumber, line });
    }
  }
  return out.slice(0, RECENT_PRODUCTS);
}

function StatCard({
  icon,
  tone,
  label,
  value,
  sub,
  href,
}: {
  icon: string;
  tone: string;
  label: string;
  value: number;
  sub: string;
  href: string;
}) {
  return (
    <Link
      href={href}
      className="flex items-center gap-3.5 rounded-[16px] border border-line bg-white p-4 transition hover:border-[#9fceb0] hover:shadow-card"
    >
      <span
        aria-hidden="true"
        className={`grid h-12 w-12 shrink-0 place-items-center rounded-full text-[22px] ${tone}`}
      >
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block text-[12px] font-bold text-muted">{label}</span>
        <b className="block text-[26px] leading-tight text-ink">{value}</b>
        <span className="block truncate text-[11px] text-muted">{sub}</span>
      </span>
    </Link>
  );
}

export function AccountOverview() {
  const t = useTranslations('account');
  const labels = useLabels();
  const data = useLoad(async () => {
    const api = browserApi();
    const [session, summary, recent, addresses, cart] = await Promise.all([
      api.auth.session(),
      api.orders.summary(),
      api.orders.list({ limit: RECENT_ORDERS }),
      api.addresses.list(),
      api.cart.get(),
    ]);
    return {
      name: session.user.displayName,
      processing: summary.pending + summary.confirmed + summary.preparing + summary.shipping,
      delivered: summary.delivered,
      addresses: addresses.length,
      defaultAddress: addresses.find((a) => a.isDefault) ?? addresses[0] ?? null,
      cart: cart.items.length,
      orders: recent.items,
    };
  });
  if (data.loading) return <Loader />;
  if (data.error) return <ApiErrorBox error={data.error} next="/tai-khoan" />;
  const d = data.data!;
  const products = recentProducts(d.orders);

  return (
    <div className="grid gap-5">
      <section className="flex flex-wrap items-center justify-between gap-5 rounded-[20px] bg-gradient-to-br from-[#e7f5e8] to-[#f9fdf7] p-6 sm:p-8">
        <div className="min-w-0">
          <div className="text-[11px] font-extrabold uppercase tracking-[1.4px] text-[#358e4d]">
            {t('hello')}
          </div>
          <h2 className="my-2 break-words text-2xl font-extrabold">{d.name} 👋</h2>
          <p className="m-0 max-w-[460px] text-[12px] leading-[1.8] text-muted">{t('helloText')}</p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Link
            href="/tai-khoan/don-hang"
            className="rounded-full bg-green px-5 py-2.5 text-[13px] font-bold text-white hover:opacity-90"
          >
            {t('actionOrders')}
          </Link>
          <Link
            href="/tai-khoan/dia-chi"
            className="rounded-full border border-green bg-white px-5 py-2.5 text-[13px] font-bold text-green hover:bg-green-soft"
          >
            {t('actionAddress')}
          </Link>
          <Link
            href="/danh-muc"
            className="rounded-full border border-orange bg-white px-5 py-2.5 text-[13px] font-bold text-orange-deep hover:bg-[#fff1e6]"
          >
            {t('actionShop')}
          </Link>
        </div>
      </section>

      <section className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon="📦"
          tone="bg-[#fff1e6]"
          label={t('statProcessing')}
          value={d.processing}
          sub={t('statProcessingSub')}
          href="/tai-khoan/don-hang"
        />
        <StatCard
          icon="✅"
          tone="bg-[#e8f6ec]"
          label={t('statDelivered')}
          value={d.delivered}
          sub={t('statDeliveredSub')}
          href="/tai-khoan/don-hang"
        />
        <StatCard
          icon="📍"
          tone="bg-[#e6f4ee]"
          label={t('statAddresses')}
          value={d.addresses}
          sub={t('statAddressesSub')}
          href="/tai-khoan/dia-chi"
        />
        <StatCard
          icon="🛒"
          tone="bg-[#fff4e0]"
          label={t('statCart')}
          value={d.cart}
          sub={t('statCartSub')}
          href="/gio-hang"
        />
      </section>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <section className="rounded-[16px] border border-line bg-white p-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h3 className="m-0 text-[16px]">{t('recentOrders')}</h3>
            <Link href="/tai-khoan/don-hang" className="text-[12px] font-bold text-green">
              {t('viewAllOrders')} →
            </Link>
          </div>
          {d.orders.length === 0 ? (
            <div className="py-6 text-center">
              <p className="mb-3 text-[13px] text-muted">{t('noOrders')}</p>
              <Link
                href="/danh-muc"
                className="inline-block rounded-full bg-green px-5 py-2.5 text-[13px] font-bold text-white"
              >
                {t('startShopping')}
              </Link>
            </div>
          ) : (
            <div role="table" className="text-[13px]">
              <div
                role="row"
                className="hidden grid-cols-[1.3fr_1.2fr_1.2fr_1fr_auto] gap-3 border-b border-line pb-2 text-[11px] font-bold uppercase tracking-wide text-muted md:grid"
              >
                <span role="columnheader">{t('colCode')}</span>
                <span role="columnheader">{t('colDate')}</span>
                <span role="columnheader">{t('colStatus')}</span>
                <span role="columnheader">{t('colTotal')}</span>
                <span role="columnheader">{t('colAction')}</span>
              </div>
              {d.orders.map((o) => (
                <div
                  key={o.id}
                  role="row"
                  className="grid grid-cols-2 items-center gap-x-3 gap-y-1.5 border-b border-line py-3 last:border-b-0 md:grid-cols-[1.3fr_1.2fr_1.2fr_1fr_auto]"
                >
                  <b role="cell" className="break-all">
                    {o.orderNumber}
                  </b>
                  <span role="cell" className="text-right text-muted md:text-left">
                    {formatDateTime(o.createdAt)}
                  </span>
                  <span role="cell">
                    <Chip group={o.group}>{labels.status(o.status)}</Chip>
                  </span>
                  <b role="cell" className="text-right text-orange-deep md:text-left">
                    {formatVnd(o.totalVnd)}
                  </b>
                  <span role="cell" className="col-span-2 md:col-span-1">
                    <Link
                      href={`/tai-khoan/don-hang/${o.id}`}
                      className="inline-block rounded-full border border-green px-3.5 py-1.5 text-[12px] font-bold text-green hover:bg-green-soft"
                    >
                      {t('viewDetail')}
                    </Link>
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-[16px] border border-line bg-white p-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h3 className="m-0 text-[16px]">{t('defaultAddress')}</h3>
            <Link href="/tai-khoan/dia-chi" className="text-[12px] font-bold text-green">
              {t('editAddress')}
            </Link>
          </div>
          {d.defaultAddress ? (
            <div className="text-[13px] leading-[1.7]">
              <b className="block">{d.defaultAddress.receiverName}</b>
              <span className="block text-muted">{d.defaultAddress.phone}</span>
              <span className="mt-1 block break-words">{addressLine(d.defaultAddress)}</span>
            </div>
          ) : (
            <div>
              <p className="mb-3 text-[13px] text-muted">{t('noDefaultAddress')}</p>
              <Link
                href="/tai-khoan/dia-chi"
                className="inline-block rounded-full bg-green px-4 py-2 text-[12px] font-bold text-white"
              >
                {t('actionAddress')}
              </Link>
            </div>
          )}
        </section>
      </div>

      {products.length > 0 ? (
        <section className="rounded-[16px] border border-line bg-white p-5">
          <h3 className="mb-3 mt-0 text-[16px]">{t('recentProducts')}</h3>
          <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 xl:grid-cols-4">
            {products.map((p) => (
              <li key={p.key}>
                <Link
                  href={`/tai-khoan/don-hang/${p.orderId}`}
                  aria-label={`${t('viewOrderOf')} ${p.orderNumber}`}
                  className="flex items-center gap-3 rounded-[12px] border border-line p-2.5 hover:border-[#9fceb0]"
                >
                  <Thumb src={p.line.imageUrl} name={p.line.name} />
                  <span className="min-w-0 text-[12px]">
                    <b className="line-clamp-2 block text-[13px]">{p.line.name}</b>
                    <span className="block truncate text-muted">{p.line.packLabel}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
