import request from 'supertest';
import { createTestApp, type TestApp } from '../helpers/app';
import { idemKey, newCustomer, newSku, unlock } from '../helpers/commerce';

/**
 * Guest cart (ADR-0032): signed-out visitors keep lines in the browser; the API only prices/stock-checks
 * them (public, stateless) and folds them into the account cart after sign-in.
 */
let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
  await unlock(t);
});
afterAll(async () => {
  await t.close();
});

const preview = (lines: unknown) =>
  request(t.server).post('/v1/guest-cart/preview').send({ lines });

describe('POST /v1/guest-cart/preview (public)', () => {
  it('prices lines for a visitor with no session and no CSRF cookie, storing nothing', async () => {
    const a = (await newSku(t, { sku: 'GC-A', priceVnd: 50_000n, stock: 100n })).variant;
    const carts = await t.prisma.cart.count();
    const res = await preview([{ variantId: a.id, quantity: 3 }]);
    expect(res.status).toBe(200);
    expect(res.body.data.note).toBe('ESTIMATE_ONLY');
    expect(res.body.data.missingVariantIds).toEqual([]);
    expect(res.body.data.items).toEqual([
      expect.objectContaining({
        id: a.id,
        variantId: a.id,
        quantity: 3,
        unitPriceVnd: 50_000,
        available: true,
      }),
    ]);
    expect(await t.prisma.cart.count()).toBe(carts);
  });

  it('merges duplicate lines, flags insufficient stock, and reports unsellable variants as missing', async () => {
    const low = (await newSku(t, { sku: 'GC-LOW', priceVnd: 10_000n, stock: 2n })).variant;
    const draft = (await newSku(t, { sku: 'GC-DRAFT', active: false })).variant;
    const ghost = '00000000-0000-4000-8000-000000000001';
    const res = await preview([
      { variantId: low.id, quantity: 1 },
      { variantId: low.id, quantity: 2 },
      { variantId: draft.id, quantity: 1 },
      { variantId: ghost, quantity: 1 },
    ]);
    expect(res.status).toBe(200);
    expect(res.body.data.items).toEqual([
      expect.objectContaining({ variantId: low.id, quantity: 3, available: false }),
    ]);
    expect(res.body.data.missingVariantIds.sort()).toEqual([draft.id, ghost].sort());
  });

  it('rejects malformed or oversized input and never trusts client prices', async () => {
    expect((await preview([{ variantId: 'nope', quantity: 1 }])).status).toBe(400);
    expect(
      (await preview([{ variantId: '00000000-0000-4000-8000-000000000001', quantity: 0 }])).status,
    ).toBe(400);
    const many = Array.from({ length: 51 }, (_, i) => ({
      variantId: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      quantity: 1,
    }));
    expect((await preview(many)).status).toBe(400);
    const v = (await newSku(t, { sku: 'GC-PRICE', priceVnd: 70_000n, stock: 5n })).variant;
    const res = await request(t.server)
      .post('/v1/guest-cart/preview')
      .send({ lines: [{ variantId: v.id, quantity: 1, unitPriceVnd: 1 }] });
    // unknown fields are rejected by the whitelist validator or ignored; either way the price is the server's
    if (res.status === 200) expect(res.body.data.items[0].unitPriceVnd).toBe(70_000);
    else expect(res.status).toBe(400);
  });
});

describe('POST /v1/cart/merge (signed-in)', () => {
  it('requires a customer session', async () => {
    const v = (await newSku(t, { sku: 'GC-AUTH', priceVnd: 5_000n, stock: 5n })).variant;
    const res = await request(t.server)
      .post('/v1/cart/merge')
      .set('Idempotency-Key', idemKey())
      .send({ lines: [{ variantId: v.id, quantity: 1 }] });
    expect(res.status).toBe(401);
  });

  it('adds guest quantities to the account cart and skips lines that cannot be sold', async () => {
    const ok = (await newSku(t, { sku: 'GC-M1', priceVnd: 20_000n, stock: 50n })).variant;
    const draft = (await newSku(t, { sku: 'GC-M2', active: false })).variant;
    const c = await newCustomer(t);
    await request(t.server)
      .post('/v1/cart/items')
      .set('Authorization', c.auth)
      .send({ variantId: ok.id, quantity: 2 })
      .expect(201);

    const res = await request(t.server)
      .post('/v1/cart/merge')
      .set('Authorization', c.auth)
      .set('Idempotency-Key', idemKey())
      .send({
        lines: [
          { variantId: ok.id, quantity: 3 },
          { variantId: draft.id, quantity: 1 },
        ],
      });
    expect(res.status).toBe(200);
    expect(res.body.data.merged).toBe(1);
    expect(res.body.data.skipped).toEqual([
      expect.objectContaining({ variantId: draft.id, message: expect.any(String) }),
    ]);
    expect(res.body.data.cart.items).toEqual([
      expect.objectContaining({ variantId: ok.id, quantity: 5, unitPriceVnd: 20_000 }),
    ]);
  });

  it('is idempotent: replaying the same key does not double the quantities', async () => {
    const v = (await newSku(t, { sku: 'GC-IDEM', priceVnd: 20_000n, stock: 50n })).variant;
    const c = await newCustomer(t);
    const key = idemKey();
    const send = () =>
      request(t.server)
        .post('/v1/cart/merge')
        .set('Authorization', c.auth)
        .set('Idempotency-Key', key)
        .send({ lines: [{ variantId: v.id, quantity: 4 }] });
    const first = await send();
    const second = await send();
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    const cart = await request(t.server).get('/v1/cart').set('Authorization', c.auth).expect(200);
    expect(cart.body.data.items).toEqual([expect.objectContaining({ quantity: 4 })]);
  });

  it('needs an Idempotency-Key', async () => {
    const v = (await newSku(t, { sku: 'GC-NOKEY', priceVnd: 5_000n, stock: 5n })).variant;
    const c = await newCustomer(t);
    const res = await request(t.server)
      .post('/v1/cart/merge')
      .set('Authorization', c.auth)
      .send({ lines: [{ variantId: v.id, quantity: 1 }] });
    expect(res.status).toBe(400);
  });

  it("never touches another customer's cart", async () => {
    const v = (await newSku(t, { sku: 'GC-SCOPE', priceVnd: 5_000n, stock: 5n })).variant;
    const a = await newCustomer(t);
    const b = await newCustomer(t);
    await request(t.server)
      .post('/v1/cart/merge')
      .set('Authorization', a.auth)
      .set('Idempotency-Key', idemKey())
      .send({ lines: [{ variantId: v.id, quantity: 2 }] })
      .expect(200);
    const other = await request(t.server).get('/v1/cart').set('Authorization', b.auth).expect(200);
    expect(other.body.data.items).toEqual([]);
  });
});
