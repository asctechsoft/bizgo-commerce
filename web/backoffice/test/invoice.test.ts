import { describe, expect, it } from 'vitest';
import type { AdminOrderDetail, StoreProfile } from '@bizgo/contracts';
import { buildInvoice } from '../src/lib/invoice';

function order(over: Partial<AdminOrderDetail> = {}): AdminOrderDetail {
  return {
    id: 'o1',
    orderNumber: 'BG-261207-WSQ7QS',
    status: 'READY_TO_SHIP',
    paymentStatus: 'PENDING',
    paymentMethod: 'COD',
    totalVnd: 310000,
    shippingFeeVnd: 30000,
    shippingNote: null,
    isTest: false,
    createdAt: '2026-12-07T03:00:00.000Z',
    group: 'preparing',
    subtotalVnd: 300000,
    discountVnd: 20000,
    shipAddress: { receiverName: 'Lan', phone: '0900', detail: '1 A', ward: 'P1', province: 'HCM' },
    items: [
      {
        id: 'i1',
        sku: 'SKU1',
        name: 'Bí đỏ',
        packLabel: '500g',
        quantity: 2,
        unitPriceVnd: 150000,
        lineTotalVnd: 300000,
        imageUrl: null,
      },
    ],
    payment: { method: 'COD', status: 'PENDING', updatedAt: '2026-12-07T03:00:00.000Z' },
    shipment: null,
    cancel: null,
    timeline: [],
    actions: { cancel: null, reorder: false, support: false },
    ...over,
  } as AdminOrderDetail;
}

const shop: StoreProfile = {
  name: ' BizGo Shop ',
  shortName: '',
  description: '',
  phone: '0123',
  email: '',
  address: '  ',
  website: 'bizgo.vn',
};

describe('buildInvoice', () => {
  it('keeps backend totals and numbers rows from 1', () => {
    const inv = buildInvoice(order(), null);
    expect(inv.totalVnd).toBe(310000);
    expect(inv.subtotalVnd).toBe(300000);
    expect(inv.rows[0]).toMatchObject({
      index: 1,
      detail: '500g · SKU1',
      lineTotalVnd: 300000,
      imageUrl: null,
    });
  });
  it('falls back to the brand name and never invents shop contact lines', () => {
    expect(buildInvoice(order(), null).shop).toEqual({ name: 'BizGo', lines: [] });
    expect(buildInvoice(order(), shop).shop).toEqual({
      name: 'BizGo Shop',
      lines: ['0123', 'bizgo.vn'],
    });
  });
  it('asks the courier to collect only uncollected COD', () => {
    expect(buildInvoice(order(), null).codDueVnd).toBe(310000);
    const paid = order({ payment: { method: 'COD', status: 'PAID', updatedAt: '' } });
    expect(buildInvoice(paid, null).codDueVnd).toBeNull();
    const bank = order({ payment: { method: 'BANK_TRANSFER', status: 'PENDING', updatedAt: '' } });
    expect(buildInvoice(bank, null).codDueVnd).toBeNull();
  });
  it('shows shipping as to-be-quoted instead of 0', () => {
    expect(
      buildInvoice(order({ shippingNote: 'MANUAL_QUOTE', shippingFeeVnd: null }), null)
        .shippingFeeVnd,
    ).toBeNull();
  });
  it('flags masked contact data', () => {
    const masked = order({ shipAddress: { province: 'HCM' } });
    expect(buildInvoice(masked, null).piiMasked).toBe(true);
    expect(buildInvoice(order(), null).piiMasked).toBe(false);
  });
});
