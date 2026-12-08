import request from 'supertest';
import { SessionService } from '../../src/auth/session.service';
import { createTestApp, type TestApp } from '../helpers/app';
import { PW, newSku, ownerSession } from '../helpers/commerce';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});

let seq = 0;
const sessionFor = async (identity: string, role: 'SALES_CS' | 'WAREHOUSE') => {
  const userId = await t.createUser({ identity, password: PW, roles: [role] });
  const tokens = await t.app
    .get(SessionService)
    .create(userId, 'ADMIN', { ipHash: null, uaHash: null }, { mfaVerifiedAt: t.clock.now() });
  return `Bearer ${tokens.accessToken}`;
};

describe('wholesale price tiers (management)', () => {
  it('sets, lists, replaces and ends a tier; retail price is untouched', async () => {
    const owner = await ownerSession(t);
    const sku = await newSku(t, { sku: `WS-A-${++seq}`, priceVnd: 50_000n });
    const post = (body: Record<string, unknown>) =>
      request(t.server)
        .post('/v1/admin/wholesale-prices')
        .set('Authorization', owner.auth)
        .send({ variantId: sku.variant.id, ...body });

    const first = await post({ minQty: 10, unitPriceVnd: 42_000 });
    expect(first.status).toBe(201);

    const list = await request(t.server)
      .get(`/v1/admin/wholesale-prices?q=${sku.variant.sku}`)
      .set('Authorization', owner.auth)
      .expect(200);
    expect(list.body.data.items).toHaveLength(1);
    expect(list.body.data.items[0]).toMatchObject({
      sku: sku.variant.sku,
      minQty: 10,
      unitPriceVnd: 42_000,
      retailPriceVnd: 50_000,
      state: 'LIVE',
    });

    // a later price for the same break closes the old one: one live rule, history kept
    t.clock.advance(60_000);
    const second = await post({ minQty: 10, unitPriceVnd: 40_000 });
    expect(second.status).toBe(201);
    const rules = await t.prisma.priceRule.findMany({
      where: { variantId: sku.variant.id, channel: 'WHOLESALE' },
      orderBy: { validFrom: 'asc' },
    });
    expect(rules).toHaveLength(2);
    expect(rules[0]!.validTo).not.toBeNull();
    expect(rules[1]!.validTo).toBeNull();

    // retail rules were not touched
    const retail = await t.prisma.priceRule.findMany({
      where: { variantId: sku.variant.id, channel: 'RETAIL' },
    });
    expect(retail.every((r) => r.unitPriceVnd === 50_000n)).toBe(true);

    // end it: closed, not deleted; ending twice is refused
    const id = second.body.data.id as string;
    t.clock.advance(60_000);
    await request(t.server)
      .post(`/v1/admin/wholesale-prices/${id}/end`)
      .set('Authorization', owner.auth)
      .expect(201);
    const again = await request(t.server)
      .post(`/v1/admin/wholesale-prices/${id}/end`)
      .set('Authorization', owner.auth);
    expect(again.status).toBe(409);
    expect(await t.prisma.priceRule.count({ where: { id } })).toBe(1);

    const actions = (await t.prisma.auditLog.findMany({ where: { entityId: sku.variant.id } })).map(
      (a) => a.action,
    );
    expect(actions).toEqual(
      expect.arrayContaining(['wholesale_price.set', 'wholesale_price.ended']),
    );
  });

  it('rejects a tier at or above retail, below 2 units, or without a retail price', async () => {
    const owner = await ownerSession(t);
    const sku = await newSku(t, { sku: `WS-B-${++seq}`, priceVnd: 50_000n });
    const post = (body: Record<string, unknown>) =>
      request(t.server)
        .post('/v1/admin/wholesale-prices')
        .set('Authorization', owner.auth)
        .send({ variantId: sku.variant.id, ...body });

    expect((await post({ minQty: 10, unitPriceVnd: 50_000 })).status).toBe(400);
    expect((await post({ minQty: 10, unitPriceVnd: 60_000 })).status).toBe(400);
    expect((await post({ minQty: 1, unitPriceVnd: 40_000 })).status).toBe(400);
    expect((await post({ minQty: 10, unitPriceVnd: 0 })).status).toBe(400);

    const bare = await newSku(t, { sku: `WS-C-${++seq}` });
    await t.prisma.priceRule.deleteMany({ where: { variantId: bare.variant.id } });
    const noRetail = await request(t.server)
      .post('/v1/admin/wholesale-prices')
      .set('Authorization', owner.auth)
      .send({ variantId: bare.variant.id, minQty: 5, unitPriceVnd: 1_000 });
    expect(noRetail.status).toBe(400);
  });

  it('is permission scoped: sales can read tiers but not write; warehouse sees nothing', async () => {
    const owner = await ownerSession(t);
    const sku = await newSku(t, { sku: `WS-D-${++seq}`, priceVnd: 50_000n });
    const sales = await sessionFor(`ws-sales-${seq}@example.test`, 'SALES_CS');
    const warehouse = await sessionFor(`ws-wh-${seq}@example.test`, 'WAREHOUSE');

    await request(t.server)
      .get('/v1/admin/wholesale-prices')
      .set('Authorization', sales)
      .expect(200);
    await request(t.server)
      .get('/v1/admin/wholesale-prices')
      .set('Authorization', warehouse)
      .expect(403);
    await request(t.server)
      .post('/v1/admin/wholesale-prices')
      .set('Authorization', sales)
      .send({ variantId: sku.variant.id, minQty: 10, unitPriceVnd: 40_000 })
      .expect(403);
    await request(t.server).get('/v1/admin/wholesale-prices').expect(401);
    void owner;
  });

  it('does not change what checkout charges: retail pricing stays in force', async () => {
    const owner = await ownerSession(t);
    const sku = await newSku(t, { sku: `WS-E-${++seq}`, priceVnd: 50_000n });
    await request(t.server)
      .post('/v1/admin/wholesale-prices')
      .set('Authorization', owner.auth)
      .send({ variantId: sku.variant.id, minQty: 2, unitPriceVnd: 10_000 })
      .expect(201);
    const pub = await request(t.server).get('/v1/products').query({ limit: 100 }).expect(200);
    expect(JSON.stringify(pub.body)).not.toMatch(/:10000[,}]/);
  });
});
