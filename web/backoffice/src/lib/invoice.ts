import type { AdminOrderDetail, StoreProfile } from '@bizgo/contracts';

export interface InvoiceModel {
  shop: { name: string; lines: string[] };
  orderNumber: string;
  isTest: boolean;
  createdAt: string;
  receiver: { name: string; phone: string; address: string };
  /** True when the address/phone come back masked (caller lacks pii:read). */
  piiMasked: boolean;
  rows: {
    index: number;
    name: string;
    detail: string;
    quantity: number;
    unitPriceVnd: number;
    lineTotalVnd: number;
    imageUrl: string | null;
  }[];
  subtotalVnd: number;
  /** null → shipping fee still to be quoted. */
  shippingFeeVnd: number | null;
  discountVnd: number;
  totalVnd: number;
  payment: { method: string; status: string };
  /** Amount the courier must collect: COD that has not been collected yet. */
  codDueVnd: number | null;
  shipment: { carrier: string; trackingCode: string } | null;
}

const DEFAULT_SHOP = 'BizGo';

/**
 * Pure projection of an order + the (optional) shop profile into what the printed invoice shows.
 * Totals are the backend's; nothing is recomputed or invented here (CLAUDE.md: client never trusts/forces totals).
 * Shop contact lines are only those the owner actually filled in under Settings.
 */
export function buildInvoice(o: AdminOrderDetail, shop: StoreProfile | null): InvoiceModel {
  const a = o.shipAddress ?? {};
  const address = [a.detail, a.ward, a.district, a.province].filter(Boolean).join(', ');
  const lines = shop
    ? [shop.address, shop.phone, shop.email, shop.website].filter((v): v is string => !!v?.trim())
    : [];
  const cod = o.payment.method === 'COD' && o.payment.status !== 'PAID';
  return {
    shop: { name: shop?.name?.trim() || DEFAULT_SHOP, lines },
    orderNumber: o.orderNumber,
    isTest: o.isTest,
    createdAt: o.createdAt,
    receiver: {
      name: a.receiverName || o.contact?.name || '',
      phone: a.phone || o.contact?.phone || '',
      address,
    },
    piiMasked: !a.detail,
    rows: o.items.map((i, idx) => ({
      index: idx + 1,
      name: i.name,
      detail: [i.packLabel, i.sku].filter(Boolean).join(' · '),
      quantity: i.quantity,
      unitPriceVnd: i.unitPriceVnd,
      lineTotalVnd: i.lineTotalVnd,
      imageUrl: i.imageUrl,
    })),
    subtotalVnd: o.subtotalVnd,
    shippingFeeVnd: o.shippingNote === 'MANUAL_QUOTE' ? null : (o.shippingFeeVnd ?? 0),
    discountVnd: o.discountVnd,
    totalVnd: o.totalVnd,
    payment: { method: o.payment.method, status: o.payment.status },
    codDueVnd: cod ? o.totalVnd : null,
    shipment: o.shipment
      ? { carrier: o.shipment.carrier, trackingCode: o.shipment.trackingCode }
      : null,
  };
}
