import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type { InvoiceModel } from '@/lib/invoice';
import { dateTimeText, vndText } from '@/lib/format';
import { mediaSrc } from '@/lib/media';

/*
 * The invoice paper. Pure presentation of an InvoiceModel, used both by the on-screen preview page and
 * by the print portal, so what is seen is what is printed. Colours are fixed: paper stays light even
 * in the dark admin theme.
 */
const GREEN = '#176a3a';
const MINT = '#e9f7ed';
const LINE = '#dfe8e1';
const MUTED = '#5f6f66';

const exact = {
  WebkitPrintColorAdjust: 'exact' as const,
  printColorAdjust: 'exact' as const,
};
const pill = (bg: string, fg: string) => ({ background: bg, color: fg, ...exact });

function Ico({
  size = 18,
  stroke = GREEN,
  children,
}: {
  size?: number;
  stroke?: string;
  children: ReactNode;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={stroke}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

function SectionTitle({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <h2
      className="m-0 mb-2 flex items-center gap-2 text-[14px] font-extrabold uppercase"
      style={{ color: GREEN }}
    >
      {icon}
      {children}
    </h2>
  );
}

export function InvoiceSheet({
  inv,
  payLabel,
  payStatusLabel,
}: {
  inv: InvoiceModel;
  payLabel: string;
  payStatusLabel: string;
}) {
  const t = useTranslations('orders');
  const showShopName = inv.shop.name.trim().toLowerCase() !== 'bizgo';
  const cell = { borderColor: LINE };

  return (
    <div className="bg-white p-8 text-[13px] leading-relaxed text-[#1c2c24]">
      <header className="relative flex items-start justify-between gap-6 overflow-hidden rounded-[16px] px-5 pb-5 pt-4">
        <svg
          aria-hidden="true"
          viewBox="0 0 700 170"
          preserveAspectRatio="none"
          className="absolute left-0 top-0 h-full w-[75%]"
          style={exact}
        >
          <defs>
            <linearGradient id="inv-wave" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#bfe5c9" stopOpacity="0.9" />
              <stop offset="1" stopColor="#bfe5c9" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path
            d="M0 60 C120 110 200 150 330 120 C470 90 560 20 700 0 L700 170 L0 170 Z"
            fill="url(#inv-wave)"
            opacity="0.6"
          />
        </svg>
        <div className="relative min-w-0">
          <img
            src="/brand/logo.png"
            alt="BizGo"
            width={800}
            height={276}
            className="h-[60px] w-auto"
          />
          {showShopName ? (
            <p className="m-0 mt-1 text-[15px] font-extrabold">{inv.shop.name}</p>
          ) : null}
          {inv.shop.lines.map((l) => (
            <p key={l} className="m-0 text-[12px]" style={{ color: MUTED }}>
              {l}
            </p>
          ))}
        </div>
        <div className="relative shrink-0 text-right">
          <p
            className="m-0 rounded-full px-7 py-2.5 text-center text-[20px] font-extrabold uppercase tracking-wide"
            style={pill(GREEN, '#fff')}
          >
            {t('invoice.title')}
          </p>
          <p className="m-0 mt-3 text-[20px] font-extrabold">{inv.orderNumber}</p>
          <p className="m-0 mt-0.5 inline-flex items-center gap-1.5" style={{ color: MUTED }}>
            <Ico size={14} stroke={MUTED}>
              <rect x="4" y="5" width="16" height="15" rx="3" />
              <path d="M8 3v4M16 3v4M4 10h16" />
            </Ico>
            {t('invoice.date', { time: dateTimeText(inv.createdAt) })}
          </p>
          {inv.isTest ? (
            <p className="m-0 mt-1.5">
              <span
                className="inline-block rounded-full px-3 py-1 text-[12px] font-bold"
                style={pill('#fff1e0', '#b85c00')}
              >
                {t('invoice.test')}
              </span>
            </p>
          ) : null}
        </div>
      </header>

      <section className="grid grid-cols-2 gap-8 border-t py-4" style={cell}>
        <div>
          <SectionTitle
            icon={
              <Ico>
                <circle cx="12" cy="8" r="4" />
                <path d="M5 20c0-3.6 3.1-6 7-6s7 2.4 7 6" />
              </Ico>
            }
          >
            {t('invoice.receiver')}
          </SectionTitle>
          <p className="m-0 font-bold">{inv.receiver.name || '—'}</p>
          <p className="m-0 mt-1 flex items-start gap-2">
            <span className="mt-1 shrink-0">
              <Ico size={14}>
                <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z" />
              </Ico>
            </span>
            {inv.receiver.phone || '—'}
          </p>
          <p className="m-0 mt-1 flex items-start gap-2">
            <span className="mt-1 shrink-0">
              <Ico size={14}>
                <path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21Z" />
                <circle cx="12" cy="9.5" r="2.5" />
              </Ico>
            </span>
            <span>{inv.receiver.address || '—'}</span>
          </p>
          {inv.piiMasked ? (
            <p className="m-0 mt-1 text-[11px] italic" style={{ color: MUTED }}>
              {t('piiMasked')}
            </p>
          ) : null}
        </div>
        <div className="border-l pl-8" style={cell}>
          <SectionTitle
            icon={
              <Ico>
                <path d="M3 6h11v10H3zM14 9h4l3 3v4h-7" />
                <circle cx="7" cy="18" r="2" />
                <circle cx="17" cy="18" r="2" />
              </Ico>
            }
          >
            {t('invoice.paymentShipping')}
          </SectionTitle>
          <dl className="m-0 grid grid-cols-[auto_1fr] items-center gap-x-5 gap-y-1.5">
            <dt style={{ color: MUTED }}>{t('invoice.method')}</dt>
            <dd className="m-0 font-bold">{payLabel}</dd>
            {inv.shipment ? (
              <>
                <dt style={{ color: MUTED }}>{t('invoice.carrier')}</dt>
                <dd className="m-0 font-bold">{inv.shipment.carrier}</dd>
                <dt style={{ color: MUTED }}>{t('invoice.tracking')}</dt>
                <dd className="m-0 font-bold">{inv.shipment.trackingCode}</dd>
              </>
            ) : null}
            <dt style={{ color: MUTED }}>{t('invoice.status')}</dt>
            <dd className="m-0">
              <span
                className="inline-block rounded-full px-3 py-0.5 text-[12px] font-bold"
                style={pill(MINT, GREEN)}
              >
                {payStatusLabel}
              </span>
            </dd>
          </dl>
        </div>
      </section>

      <table
        className="w-full border-separate border-spacing-0 overflow-hidden rounded-[12px] border text-left"
        style={cell}
      >
        <thead style={{ display: 'table-header-group' }}>
          <tr style={pill(MINT, '#1c2c24')}>
            <th className="w-12 px-3 py-2.5 text-center">{t('invoice.no')}</th>
            <th className="px-3 py-2.5">{t('colProduct')}</th>
            <th className="px-3 py-2.5 text-right">{t('unitPrice')}</th>
            <th className="w-14 px-3 py-2.5 text-center">{t('qty')}</th>
            <th className="px-3 py-2.5 text-right">{t('lineTotal')}</th>
          </tr>
        </thead>
        <tbody>
          {inv.rows.map((r) => (
            <tr key={r.index} className="align-middle" style={{ breakInside: 'avoid' }}>
              <td className="border-t px-3 py-2.5 text-center" style={cell}>
                {r.index}
              </td>
              <td className="border-t px-3 py-2.5" style={cell}>
                <span className="flex items-center gap-3">
                  {r.imageUrl ? (
                    <img
                      src={mediaSrc(r.imageUrl)}
                      alt=""
                      loading="eager"
                      className="h-12 w-12 shrink-0 rounded-[10px] object-cover"
                    />
                  ) : null}
                  <span className="min-w-0">
                    <span className="block font-bold">{r.name}</span>
                    {r.detail ? (
                      <span className="block text-[12px]" style={{ color: MUTED }}>
                        {r.detail}
                      </span>
                    ) : null}
                  </span>
                </span>
              </td>
              <td className="whitespace-nowrap border-t px-3 py-2.5 text-right" style={cell}>
                {vndText(r.unitPriceVnd)}
              </td>
              <td className="border-t px-3 py-2.5 text-center" style={cell}>
                {r.quantity}
              </td>
              <td
                className="whitespace-nowrap border-t px-3 py-2.5 text-right font-extrabold"
                style={{ ...cell, color: GREEN }}
              >
                {vndText(r.lineTotalVnd)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-4 flex justify-end" style={{ breakInside: 'avoid' }}>
        <dl className="m-0 w-[380px] rounded-[12px] border p-4" style={cell}>
          <div className="flex justify-between gap-3 py-1">
            <dt>{t('subtotal')}</dt>
            <dd className="m-0 font-bold">{vndText(inv.subtotalVnd)}</dd>
          </div>
          <div className="flex justify-between gap-3 py-1">
            <dt>{t('shippingFeeTitle')}</dt>
            <dd className="m-0 font-bold">
              {inv.shippingFeeVnd === null ? t('shipTbd') : vndText(inv.shippingFeeVnd)}
            </dd>
          </div>
          <div className="flex justify-between gap-3 py-1">
            <dt>{t('discount')}</dt>
            <dd
              className="m-0 font-bold"
              style={inv.discountVnd > 0 ? { color: '#c0392b' } : undefined}
            >
              {inv.discountVnd > 0 ? `−${vndText(inv.discountVnd)}` : vndText(0)}
            </dd>
          </div>
          <div
            className="mt-2 flex items-baseline justify-between gap-3 border-t pt-2.5"
            style={{ borderColor: '#9aa8a0' }}
          >
            <dt className="text-[16px] font-extrabold">{t('grandTotal')}</dt>
            <dd
              className="m-0 whitespace-nowrap text-[24px] font-extrabold"
              style={{ color: GREEN }}
            >
              {vndText(inv.totalVnd)}
            </dd>
          </div>
          {inv.codDueVnd !== null ? (
            <div
              className="mt-3 flex items-center justify-between gap-3 rounded-full px-4 py-2.5"
              style={pill(MINT, GREEN)}
            >
              <dt className="flex items-center gap-2 text-[12px] font-bold">
                <Ico>
                  <path d="M4 7a2 2 0 0 1 2-2h12v4M4 7v10a2 2 0 0 0 2 2h14V9H6a2 2 0 0 1-2-2Z" />
                  <circle cx="16.5" cy="14" r="1" />
                </Ico>
                {t('invoice.codDue')}
              </dt>
              <dd className="m-0 whitespace-nowrap text-[18px] font-extrabold">
                {vndText(inv.codDueVnd)}
              </dd>
            </div>
          ) : null}
        </dl>
      </div>

      <p
        className="m-0 mt-6 rounded-full px-4 py-2.5 text-center text-[12px] italic"
        style={pill('#eef5f0', '#1c2c24')}
      >
        {t('invoice.thanks')} {t('invoice.notTaxInvoice')}
      </p>
    </div>
  );
}
