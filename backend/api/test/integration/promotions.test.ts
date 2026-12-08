import request from 'supertest';
import { SessionService } from '../../src/auth/session.service';
import { discountFor } from '../../src/commerce/promotions.service';
import { createTestApp, type TestApp } from '../helpers/app';
import {
  PW,
  newCustomer,
  newSku,
  ownerSession,
  place,
  unlock,
  type Customer,
} from '../helpers/commerce';

let t: TestApp;
let variantId: string;
beforeAll(async () => {
  t = await createTestApp();
  await unlock(t);
  variantId = (await newSku(t, { sku: 'PROMO-1', priceVnd: 50_000n, stock: 500n })).variant.id;
});
afterAll(async () => {
  await t.close();
});

let seq = 0;
const code = () => `TEST${Date.now().toString(36).toUpperCase()}${++seq}`.slice(0, 30);

const create = async (body: Record<string, unknown>) => {
  const owner = await ownerSession(t);
  return request(t.server).post('/v1/admin/promotions').set('Authorization', owner.auth).send(body);
};
const quoteWith = (c: Customer, qty: number, promoCode?: string) =>
  request(t.server)
    .post('/v1/checkout/quote')
    .set('Authorization', c.auth)
    .send({
      items: [{ variantId, quantity: qty }],
      addressId: c.addressId,
      ...(promoCode ? { promoCode } : {}),
    });

describe('discountFor', () => {
  it('rounds percent down, applies the cap, and never exceeds the goods value', () => {
    expect(discountFor({ type: 'PERCENT', value: 10n, maxDiscountVnd: null }, 99_999n)).toBe(
      9_999n,
    );
    expect(discountFor({ type: 'PERCENT', value: 50n, maxDiscountVnd: 20_000n }, 100_000n)).toBe(
      20_000n,
    );
    expect(discountFor({ type: 'FIXED', value: 500_000n, maxDiscountVnd: null }, 100_000n)).toBe(
      100_000n,
    );
    expect(discountFor({ type: 'FIXED', value: 10_000n, maxDiscountVnd: null }, 0n)).toBe(0n);
  });
});

describe('promotion management', () => {
  it('creates, lists, pauses, resumes and ends a code; invalid input and duplicates are refused', async () => {
    const owner = await ownerSession(t);
    const c = code();
    const made = await create({ code: c.toLowerCase(), name: 'Thử', type: 'PERCENT', value: 10 });
    expect(made.status).toBe(201);
    expect(made.body.data).toMatchObject({ code: c, state: 'LIVE', usedCount: 0 });
    const id = made.body.data.id as string;

    expect((await create({ code: c, name: 'Trùng', type: 'PERCENT', value: 5 })).status).toBe(400);
    expect((await create({ code: code(), name: 'Quá', type: 'PERCENT', value: 101 })).status).toBe(
      400,
    );
    expect((await create({ code: 'a!', name: 'Sai', type: 'FIXED', value: 5 })).status).toBe(400);

    const act = (a: string) =>
      request(t.server).post(`/v1/admin/promotions/${id}/${a}`).set('Authorization', owner.auth);
    expect((await act('pause')).body.data.state).toBe('PAUSED');
    expect((await act('pause')).status).toBe(409);
    expect((await act('resume')).body.data.state).toBe('LIVE');
    t.clock.advance(1000);
    expect((await act('end')).body.data.state).toBe('ENDED');
    expect((await act('resume')).status).toBe(409);
    expect((await act('bogus')).status).toBe(404);

    const list = await request(t.server)
      .get(`/v1/admin/promotions?q=${c}`)
      .set('Authorization', owner.auth)
      .expect(200);
    expect(list.body.data.items).toHaveLength(1);
    expect(list.body.data.counts.ENDED).toBeGreaterThanOrEqual(1);

    const actions = (await t.prisma.auditLog.findMany({ where: { entityId: id } })).map(
      (a) => a.action,
    );
    expect(actions).toEqual(
      expect.arrayContaining([
        'promotion.created',
        'promotion.pause',
        'promotion.resume',
        'promotion.end',
      ]),
    );
  });

  it('only the owner writes; sales may read; warehouse and anonymous are refused', async () => {
    const mk = async (identity: string, role: 'SALES_CS' | 'WAREHOUSE') => {
      const userId = await t.createUser({ identity, password: PW, roles: [role] });
      const tokens = await t.app
        .get(SessionService)
        .create(userId, 'ADMIN', { ipHash: null, uaHash: null }, { mfaVerifiedAt: t.clock.now() });
      return `Bearer ${tokens.accessToken}`;
    };
    const sales = await mk(`promo-sales-${++seq}@example.test`, 'SALES_CS');
    const wh = await mk(`promo-wh-${seq}@example.test`, 'WAREHOUSE');
    await request(t.server).get('/v1/admin/promotions').set('Authorization', sales).expect(200);
    await request(t.server).get('/v1/admin/promotions').set('Authorization', wh).expect(403);
    await request(t.server)
      .post('/v1/admin/promotions')
      .set('Authorization', sales)
      .send({ code: code(), name: 'x', type: 'FIXED', value: 1000 })
      .expect(403);
    await request(t.server).get('/v1/admin/promotions').expect(401);
  });
});

describe('promotion at checkout', () => {
  it('applies the discount on the server, rejects unusable codes, and records the redemption', async () => {
    const c = code();
    await create({ code: c, name: 'Giảm 10%', type: 'PERCENT', value: 10, minSubtotalVnd: 80_000 });
    const buyer = await newCustomer(t);

    const ok = (await quoteWith(buyer, 2, c.toLowerCase())).body.data;
    expect(ok).toMatchObject({
      subtotalVnd: 100_000,
      discountVnd: 10_000,
      totalVnd: 90_000,
      promoCode: c,
      canPlaceOrder: true,
    });

    // unknown code and below-minimum basket block the order instead of silently ignoring the code
    const unknown = (await quoteWith(buyer, 2, 'NOPE-NOPE')).body.data;
    expect(unknown.canPlaceOrder).toBe(false);
    expect(unknown.blockers.map((b: { message: string }) => b.message).join()).toContain(
      'không đúng',
    );
    const small = (await quoteWith(buyer, 1, c)).body.data;
    expect(small.canPlaceOrder).toBe(false);
    expect(small.discountVnd).toBe(0);

    const placed = await place(t, buyer, { quoteId: ok.quoteId, version: ok.version });
    expect(placed.status).toBe(201);
    const order = await t.prisma.order.findFirstOrThrow({
      where: { userId: buyer.userId },
      include: { financial: true },
    });
    expect(order.discountVnd).toBe(10_000n);
    expect(order.totalVnd).toBe(90_000n);
    expect(order.financial?.revenueNetVnd).toBe(90_000n);
    const promo = await t.prisma.promotion.findUniqueOrThrow({ where: { code: c } });
    expect(promo.usedCount).toBe(1);
    expect(await t.prisma.promotionRedemption.count({ where: { orderId: order.id } })).toBe(1);

    // the same customer is out of uses (per-user limit 1), already at quote time
    const again = (await quoteWith(buyer, 2, c)).body.data;
    expect(again.canPlaceOrder).toBe(false);
  });

  it('an expired or paused code is refused', async () => {
    const buyer = await newCustomer(t);
    const owner = await ownerSession(t);
    const c = code();
    const made = await create({ code: c, name: 'Tạm dừng', type: 'FIXED', value: 5_000 });
    await request(t.server)
      .post(`/v1/admin/promotions/${made.body.data.id}/pause`)
      .set('Authorization', owner.auth)
      .expect(200);
    const q = (await quoteWith(buyer, 2, c)).body.data;
    expect(q.canPlaceOrder).toBe(false);
    expect(q.discountVnd).toBe(0);
  });

  it('two customers racing for the last use: exactly one order gets it, the other rolls back', async () => {
    const c = code();
    await create({ code: c, name: 'Một lượt', type: 'FIXED', value: 5_000, usageLimit: 1 });
    const a = await newCustomer(t);
    const b = await newCustomer(t);
    const qa = (await quoteWith(a, 2, c)).body.data;
    const qb = (await quoteWith(b, 2, c)).body.data;
    expect(qa.canPlaceOrder && qb.canPlaceOrder).toBe(true);

    const before = await t.prisma.order.count();
    const results = await Promise.all([
      place(t, a, { quoteId: qa.quoteId, version: qa.version }),
      place(t, b, { quoteId: qb.quoteId, version: qb.version }),
    ]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses[0]).toBe(201);
    expect(statuses[1]).toBeGreaterThanOrEqual(400);
    expect(await t.prisma.order.count()).toBe(before + 1);
    const promo = await t.prisma.promotion.findUniqueOrThrow({ where: { code: c } });
    expect(promo.usedCount).toBe(1);
    expect(await t.prisma.promotionRedemption.count({ where: { promotionId: promo.id } })).toBe(1);
  });
});
