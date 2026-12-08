import request from 'supertest';
import type { OrderStatus } from '@bizgo/shared';
import { SessionService } from '../../src/auth/session.service';
import { vnDayStart } from '../../src/commerce/dashboard.service';
import { createTestApp, type TestApp } from '../helpers/app';
import { PW, newCustomer, newSku, ownerSession } from '../helpers/commerce';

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
  await t.prisma.orderFinancial.deleteMany();
  await t.prisma.orderItem.deleteMany();
  await t.prisma.order.deleteMany();
});

let seq = 0;
async function seedOrder(o: {
  userId: string;
  at: Date;
  variantId: string;
  lineTotal: bigint;
  /** Supplier cost of the whole line; omit = cost unknown (no cost snapshot). */
  cost?: bigint;
  discount?: bigint;
  status?: OrderStatus;
  channel?: 'RETAIL' | 'WHOLESALE';
  isTest?: boolean;
}) {
  const discount = o.discount ?? 0n;
  const order = await t.prisma.order.create({
    data: {
      orderNumber: `REV-${++seq}`,
      userId: o.userId,
      status: o.status ?? 'CONFIRMED',
      channel: o.channel ?? 'RETAIL',
      paymentMethod: 'COD',
      contactSnapshot: {},
      shipAddressSnapshot: {},
      subtotalVnd: o.lineTotal,
      discountVnd: discount,
      // A shipping fee must never be treated as revenue.
      shippingFeeVnd: 30_000n,
      totalVnd: o.lineTotal - discount + 30_000n,
      isTest: o.isTest ?? false,
      createdAt: o.at,
      items: {
        create: [
          {
            variantId: o.variantId,
            skuSnap: 'SNAP',
            nameSnap: 'SNAP',
            packLabelSnap: 'SNAP',
            qty: 1,
            unitPriceVnd: o.lineTotal,
            lineTotalVnd: o.lineTotal,
            ...(o.cost !== undefined ? { supplierCostVnd: o.cost } : {}),
          },
        ],
      },
    },
  });
  await t.prisma.orderFinancial.create({
    data: {
      orderId: order.id,
      revenueNetVnd: o.lineTotal,
      costSnapshotVnd: o.cost ?? null,
      expectedMarginVnd: o.cost === undefined ? null : o.lineTotal - o.cost,
    },
  });
  return order;
}

const ymd = (d: Date) => new Date(d.getTime() + 7 * HOUR).toISOString().slice(0, 10);

async function seedScenario() {
  const buyer = await newCustomer(t);
  const a = await newSku(t, { sku: `REV-A-${++seq}`, productSourceName: 'Bột nếp' });
  const other = await t.prisma.product.findFirstOrThrow({
    where: { sourceName: { not: 'Bột nếp' } },
  });
  const b = await newSku(t, { sku: `REV-B-${++seq}`, productSourceName: other.sourceName });
  const today = vnDayStart(t.clock.now());
  const base = { userId: buyer.userId };

  // today: costed retail with a discount, and an uncosted wholesale order
  await seedOrder({
    ...base,
    at: new Date(today.getTime() + HOUR),
    variantId: a.variant.id,
    lineTotal: 100_000n,
    cost: 60_000n,
    discount: 10_000n,
  });
  await seedOrder({
    ...base,
    at: new Date(today.getTime() + 2 * HOUR),
    variantId: b.variant.id,
    lineTotal: 50_000n,
    channel: 'WHOLESALE',
  });
  // yesterday: costed retail
  await seedOrder({
    ...base,
    at: new Date(today.getTime() - 12 * HOUR),
    variantId: a.variant.id,
    lineTotal: 200_000n,
    cost: 120_000n,
    status: 'DELIVERED',
  });
  // returned order: a deduction, not revenue
  await seedOrder({
    ...base,
    at: new Date(today.getTime() + 3 * HOUR),
    variantId: a.variant.id,
    lineTotal: 40_000n,
    status: 'RETURNED',
  });
  // never counted
  await seedOrder({
    ...base,
    at: new Date(today.getTime() + HOUR),
    variantId: a.variant.id,
    lineTotal: 900_000n,
    isTest: true,
  });
  for (const status of ['CANCELLED', 'FAILED', 'DRAFT'] as const) {
    await seedOrder({
      ...base,
      at: new Date(today.getTime() + HOUR),
      variantId: a.variant.id,
      lineTotal: 900_000n,
      status,
    });
  }
  // previous 7-day window (10 days ago) and far outside both
  await seedOrder({
    ...base,
    at: new Date(today.getTime() - 10 * DAY + 6 * HOUR),
    variantId: a.variant.id,
    lineTotal: 70_000n,
  });
  await seedOrder({
    ...base,
    at: new Date(today.getTime() - 60 * DAY),
    variantId: a.variant.id,
    lineTotal: 5_000_000n,
  });
  return { today, a, b, other };
}

const range = (today: Date, days: number) =>
  `from=${ymd(new Date(today.getTime() - (days - 1) * DAY))}&to=${ymd(today)}`;

describe('revenue & profit report', () => {
  it('aggregates revenue, profit, deductions and the previous window; excludes non-sales orders', async () => {
    const { today, a, b, other } = await seedScenario();
    const owner = await ownerSession(t);
    const res = await request(t.server)
      .get(`/v1/admin/revenue/report?${range(today, 7)}`)
      .set('Authorization', owner.auth);
    expect(res.status).toBe(200);
    const d = res.body.data;

    expect(d).toMatchObject({ days: 7, channel: null, profitVisible: true, to: ymd(today) });
    // net revenue = subtotal - discount (shipping fee excluded); profit only over costed orders
    expect(d.current).toMatchObject({
      revenueVnd: 340_000,
      orders: 3,
      avgOrderVnd: 113_333,
      grossProfitVnd: 110_000,
      marginPct: 37.9,
      costedOrders: 2,
    });
    expect(d.previous).toMatchObject({
      revenueVnd: 70_000,
      orders: 1,
      grossProfitVnd: null,
      marginPct: null,
      costedOrders: 0,
    });

    expect(d.series).toHaveLength(7);
    expect(d.series[6]).toMatchObject({
      date: ymd(today),
      orders: 2,
      revenueVnd: 140_000,
      costVnd: 60_000,
      profitVnd: 30_000,
      marginPct: 33.3,
    });
    expect(d.series[5]).toMatchObject({
      orders: 1,
      revenueVnd: 200_000,
      costVnd: 120_000,
      profitVnd: 80_000,
      marginPct: 40,
    });
    // empty days are zero-filled, never missing, and have no invented profit
    expect(d.series[0]).toMatchObject({
      orders: 0,
      revenueVnd: 0,
      profitVnd: null,
      marginPct: null,
    });

    expect(d.deductions).toEqual({
      costOfGoodsVnd: 180_000,
      discountVnd: 10_000,
      returnsVnd: 40_000,
      returnedOrders: 1,
    });

    // per product: ordered by profit; an uncosted line has no profit
    expect(d.topProducts.map((p: { productId: string }) => p.productId)).toEqual([
      a.variant.productId,
      other.id,
    ]);
    expect(d.topProducts[0]).toMatchObject({
      revenueVnd: 300_000,
      profitVnd: 120_000,
      marginPct: 40,
    });
    expect(d.topProducts[1]).toMatchObject({
      revenueVnd: 50_000,
      profitVnd: null,
      marginPct: null,
    });
    expect(b.variant.productId).toBe(other.id);

    // by group: totals the order lines of counted orders
    const groupTotal = d.byCategory.reduce(
      (s: number, c: { revenueVnd: number }) => s + c.revenueVnd,
      0,
    );
    expect(groupTotal).toBe(350_000);
  });

  it('filters by sales channel', async () => {
    const { today } = await seedScenario();
    const owner = await ownerSession(t);
    const get = (q: string) =>
      request(t.server)
        .get(`/v1/admin/revenue/report?${range(today, 7)}&${q}`)
        .set('Authorization', owner.auth);

    const wholesale = await get('channel=WHOLESALE');
    expect(wholesale.status).toBe(200);
    expect(wholesale.body.data).toMatchObject({ channel: 'WHOLESALE' });
    expect(wholesale.body.data.current).toMatchObject({
      revenueVnd: 50_000,
      orders: 1,
      grossProfitVnd: null,
    });
    expect(wholesale.body.data.deductions.returnedOrders).toBe(0);

    const retail = await get('channel=RETAIL');
    expect(retail.body.data.current).toMatchObject({ revenueVnd: 290_000, orders: 2 });
    expect(retail.body.data.deductions.returnedOrders).toBe(1);

    expect((await get('channel=ONLINE')).status).toBe(400);
  });

  it('an empty range returns zeros and no profit (the UI shows its empty state)', async () => {
    const owner = await ownerSession(t);
    const res = await request(t.server)
      .get('/v1/admin/revenue/report?from=2020-01-01&to=2020-01-03')
      .set('Authorization', owner.auth);
    expect(res.status).toBe(200);
    expect(res.body.data.series).toHaveLength(3);
    expect(res.body.data.current).toMatchObject({
      revenueVnd: 0,
      orders: 0,
      avgOrderVnd: 0,
      grossProfitVnd: null,
      marginPct: null,
    });
    expect(res.body.data.byCategory).toEqual([]);
    expect(res.body.data.topProducts).toEqual([]);
  });

  it('defaults to the last 30 days and rejects bad ranges', async () => {
    const owner = await ownerSession(t);
    const get = (q: string) =>
      request(t.server).get(`/v1/admin/revenue/report${q}`).set('Authorization', owner.auth);

    const def = await get('');
    expect(def.status).toBe(200);
    expect(def.body.data.days).toBe(30);
    expect(def.body.data.to).toBe(ymd(vnDayStart(t.clock.now())));

    expect((await get('?from=2026-12-10&to=2026-12-01')).status).toBe(400);
    expect((await get('?from=2024-01-01&to=2026-01-01')).status).toBe(400);
    expect((await get('?from=01/12/2026&to=30/12/2026')).status).toBe(400);
    expect((await get('?from=2026-02-31&to=2026-03-02')).status).toBe(400);
  });

  it('hides cost, profit and margin without margin:read; is permissioned', async () => {
    const { today } = await seedScenario();
    const q = range(today, 7);

    const anon = await request(t.server).get(`/v1/admin/revenue/report?${q}`);
    expect(anon.status).toBe(401);
    const customer = await newCustomer(t);
    const asCustomer = await request(t.server)
      .get(`/v1/admin/revenue/report?${q}`)
      .set('Authorization', customer.auth);
    expect(asCustomer.status).toBe(401);

    const sessionFor = async (identity: string, role: 'SALES_CS' | 'WAREHOUSE') => {
      const userId = await t.createUser({ identity, password: PW, roles: [role] });
      const tokens = await t.app
        .get(SessionService)
        .create(userId, 'ADMIN', { ipHash: null, uaHash: null }, { mfaVerifiedAt: t.clock.now() });
      return `Bearer ${tokens.accessToken}`;
    };

    const warehouse = await request(t.server)
      .get(`/v1/admin/revenue/report?${q}`)
      .set('Authorization', await sessionFor('warehouse-rev@example.test', 'WAREHOUSE'));
    expect(warehouse.status).toBe(403);

    // SALES_CS reads orders but not margins: revenue yes, every cost/profit/margin field null
    const sales = await request(t.server)
      .get(`/v1/admin/revenue/report?${q}`)
      .set('Authorization', await sessionFor('sales-rev@example.test', 'SALES_CS'));
    expect(sales.status).toBe(200);
    const d = sales.body.data;
    expect(d.profitVisible).toBe(false);
    expect(d.current).toMatchObject({ revenueVnd: 340_000, grossProfitVnd: null, marginPct: null });
    expect(d.deductions.costOfGoodsVnd).toBeNull();
    expect(
      d.series.every(
        (x: { costVnd: unknown; profitVnd: unknown }) => x.costVnd === null && x.profitVnd === null,
      ),
    ).toBe(true);
    expect(d.topProducts.every((x: { profitVnd: unknown }) => x.profitVnd === null)).toBe(true);
  });
});
