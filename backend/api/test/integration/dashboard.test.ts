import request from 'supertest';
import type { OrderStatus } from '@bizgo/shared';
import { SessionService } from '../../src/auth/session.service';
import { vnDayStart } from '../../src/commerce/dashboard.service';
import { createTestApp, type TestApp } from '../helpers/app';
import { PW, allKeys, newCustomer, newSku, ownerSession } from '../helpers/commerce';

const DAY = 86_400_000;
const HOUR = 3_600_000;

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});
// Each test seeds its own orders: aggregates must not see another test's rows.
afterEach(async () => {
  await t.prisma.orderItem.deleteMany();
  await t.prisma.order.deleteMany();
});

let seq = 0;
async function seedOrder(o: {
  userId: string;
  at: Date;
  status?: OrderStatus;
  isTest?: boolean;
  lines: { variantId: string; qty: number; lineTotal: bigint }[];
}) {
  const total = o.lines.reduce((s, l) => s + l.lineTotal, 0n);
  return t.prisma.order.create({
    data: {
      orderNumber: `DASH-${++seq}`,
      userId: o.userId,
      status: o.status ?? 'CONFIRMED',
      paymentMethod: 'COD',
      contactSnapshot: {},
      shipAddressSnapshot: {},
      subtotalVnd: total,
      totalVnd: total,
      isTest: o.isTest ?? false,
      createdAt: o.at,
      items: {
        create: o.lines.map((l) => ({
          variantId: l.variantId,
          skuSnap: 'SNAP',
          nameSnap: 'SNAP',
          packLabelSnap: 'SNAP',
          qty: l.qty,
          unitPriceVnd: l.lineTotal / BigInt(l.qty),
          lineTotalVnd: l.lineTotal,
        })),
      },
    },
  });
}

describe('back-office overview aggregates', () => {
  it('sales: per-day Vietnamese buckets, excludes test/cancelled/returned, previous window for the delta', async () => {
    const buyer = await newCustomer(t);
    const { variant } = await newSku(t, { sku: 'DASH-SALES' });
    const today = vnDayStart(t.clock.now());
    const line = (n: bigint) => [{ variantId: variant.id, qty: 1, lineTotal: n }];

    await seedOrder({
      userId: buyer.userId,
      at: new Date(today.getTime() + HOUR),
      lines: line(50_000n),
    });
    await seedOrder({
      userId: buyer.userId,
      at: new Date(today.getTime() + 2 * HOUR),
      status: 'DELIVERED',
      lines: line(30_000n),
    });
    await seedOrder({
      userId: buyer.userId,
      at: new Date(today.getTime() - 12 * HOUR),
      lines: line(20_000n),
    });
    // never counted
    await seedOrder({
      userId: buyer.userId,
      at: new Date(today.getTime() + HOUR),
      isTest: true,
      lines: line(900_000n),
    });
    for (const status of ['CANCELLED', 'RETURNED', 'FAILED', 'DRAFT'] as const) {
      await seedOrder({
        userId: buyer.userId,
        at: new Date(today.getTime() + HOUR),
        status,
        lines: line(900_000n),
      });
    }
    // previous 7-day window (10 days ago) and outside both windows (30 days ago)
    await seedOrder({
      userId: buyer.userId,
      at: new Date(today.getTime() - 10 * DAY + 6 * HOUR),
      lines: line(70_000n),
    });
    await seedOrder({
      userId: buyer.userId,
      at: new Date(today.getTime() - 30 * DAY),
      lines: line(5_000_000n),
    });

    const owner = await ownerSession(t);
    const res = await request(t.server)
      .get('/v1/admin/dashboard/sales?days=7')
      .set('Authorization', owner.auth);
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.days).toHaveLength(7);
    expect(d.days[6].date).toBe(new Date(today.getTime() + 7 * HOUR).toISOString().slice(0, 10));
    expect(d.days[6]).toMatchObject({ orders: 2, totalVnd: 80_000 });
    expect(d.days[5]).toMatchObject({ orders: 1, totalVnd: 20_000 });
    expect(d.days.slice(0, 5).every((x: { totalVnd: number }) => x.totalVnd === 0)).toBe(true);
    expect(d.orderCount).toBe(3);
    expect(d.totalVnd).toBe(100_000);
    expect(d.previousTotalVnd).toBe(70_000);
    // money-sensitive keys must never leak into an overview payload
    const keys = [...allKeys(res.body)].map((k) => k.toLowerCase());
    for (const banned of ['cost', 'margin', 'supplier', 'userid', 'contact']) {
      expect(keys.some((k) => k.includes(banned))).toBe(false);
    }
  });

  it('days with no orders still return a zero-filled series (UI renders its empty state)', async () => {
    const owner = await ownerSession(t);
    const res = await request(t.server)
      .get('/v1/admin/dashboard/sales?days=3')
      .set('Authorization', owner.auth);
    expect(res.status).toBe(200);
    expect(res.body.data.days).toHaveLength(3);
  });

  it('top products: by units sold, grouped per product, ignores excluded orders', async () => {
    const buyer = await newCustomer(t);
    const a = await newSku(t, { sku: 'DASH-TOP-A', productSourceName: 'Bột nếp' });
    const other = await t.prisma.product.findFirstOrThrow({
      where: { sourceName: { not: 'Bột nếp' } },
    });
    const b = await newSku(t, { sku: 'DASH-TOP-B', productSourceName: other.sourceName });
    const today = vnDayStart(t.clock.now());
    const at = new Date(today.getTime() + HOUR);

    await seedOrder({
      userId: buyer.userId,
      at,
      lines: [{ variantId: a.variant.id, qty: 3, lineTotal: 30_000n }],
    });
    await seedOrder({
      userId: buyer.userId,
      at,
      status: 'COMPLETED',
      lines: [
        { variantId: a.variant.id, qty: 2, lineTotal: 20_000n },
        { variantId: b.variant.id, qty: 9, lineTotal: 90_000n },
      ],
    });
    await seedOrder({
      userId: buyer.userId,
      at,
      isTest: true,
      lines: [{ variantId: a.variant.id, qty: 100, lineTotal: 1n }],
    });
    await seedOrder({
      userId: buyer.userId,
      at,
      status: 'CANCELLED',
      lines: [{ variantId: a.variant.id, qty: 100, lineTotal: 1n }],
    });

    const owner = await ownerSession(t);
    const res = await request(t.server)
      .get('/v1/admin/dashboard/top-products?days=30&limit=5')
      .set('Authorization', owner.auth);
    expect(res.status).toBe(200);
    const rows = res.body.data as {
      productId: string;
      name: string;
      quantity: number;
      revenueVnd: number;
    }[];
    const mine = rows.filter((r) => [other.id, a.variant.productId].includes(r.productId));
    expect(mine.map((r) => [r.productId, r.quantity, r.revenueVnd])).toEqual([
      [other.id, 9, 90_000],
      [a.variant.productId, 5, 50_000],
    ]);
    expect(rows.length).toBeLessThanOrEqual(5);
  });

  it('is permissioned: anonymous and customer-realm tokens 401, staff without order:read:all 403', async () => {
    const anon = await request(t.server).get('/v1/admin/dashboard/sales');
    expect(anon.status).toBe(401);

    const customer = await newCustomer(t);
    const asCustomer = await request(t.server)
      .get('/v1/admin/dashboard/sales')
      .set('Authorization', customer.auth);
    expect(asCustomer.status).toBe(401);

    const identity = 'warehouse-dash@example.test';
    const userId = await t.createUser({ identity, password: PW, roles: ['WAREHOUSE'] });
    const tokens = await t.app
      .get(SessionService)
      .create(userId, 'ADMIN', { ipHash: null, uaHash: null }, { mfaVerifiedAt: t.clock.now() });
    const auth = `Bearer ${tokens.accessToken}`;
    for (const path of ['sales', 'top-products']) {
      const r = await request(t.server)
        .get(`/v1/admin/dashboard/${path}`)
        .set('Authorization', auth);
      expect(r.status).toBe(403);
    }
  });

  it('validates the window', async () => {
    const owner = await ownerSession(t);
    for (const qs of ['days=0', 'days=32', 'days=abc']) {
      const r = await request(t.server)
        .get(`/v1/admin/dashboard/sales?${qs}`)
        .set('Authorization', owner.auth);
      expect(r.status).toBe(400);
    }
    const r = await request(t.server)
      .get('/v1/admin/dashboard/top-products?limit=11')
      .set('Authorization', owner.auth);
    expect(r.status).toBe(400);
  });
});
