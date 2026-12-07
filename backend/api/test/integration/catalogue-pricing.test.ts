import request from 'supertest';
import { createTestApp, type TestApp } from '../helpers/app';
import { newSku, ownerSession, PW } from '../helpers/commerce';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});

interface Listed {
  slug: string;
  name: string;
  sellable: boolean;
  inStock: boolean;
  quickAdd: null | { variantId: string; quantity: number; packLabel: string };
  pricing: null | {
    fromVnd: number;
    hasPriceRange: boolean;
    compareAtVnd: number | null;
    discountPercent: number | null;
    unitLabel: string;
  };
}

async function listed(name: string): Promise<Listed[]> {
  const res = await request(t.server)
    .get('/v1/products')
    .query({ search: name, limit: 100 })
    .expect(200);
  return res.body.data as Listed[];
}

describe('storefront catalogue prices come from back-office price rules (ADR-0020)', () => {
  it('a DRAFT source item shows no price and is not in stock', async () => {
    const rows = await listed('Bột năng');
    const draft = rows.find((r) => !r.sellable);
    expect(draft).toBeDefined();
    expect(draft?.pricing).toBeNull();
    expect(draft?.inStock).toBe(false);
    expect(draft?.quickAdd).toBeNull();
  });

  it('a sellable item shows its live price and no discount without an original price', async () => {
    const { variant: v } = await newSku(t, {
      sku: 'CP-PLAIN',
      productSourceName: 'Bột mịn',
      priceVnd: 33_000n,
      stock: 5n,
    });
    const item = (await listed('Bột mịn')).find((r) => r.sellable);
    // one-tap add targets the advertised (cheapest priced) in-stock variant
    expect(item?.quickAdd).toEqual({ variantId: v.id, quantity: v.minQty, packLabel: v.packLabel });
    expect(item?.pricing).toMatchObject({
      fromVnd: 33_000,
      compareAtVnd: null,
      discountPercent: null,
      hasPriceRange: false,
    });
    expect(item?.inStock).toBe(true);
  });

  it('owner sets a lower price with an original price: percent is derived server-side, rounded down', async () => {
    const owner = await ownerSession(t);
    const { variant } = await newSku(t, {
      sku: 'CP-SALE',
      productSourceName: 'Bột nếp',
      priceVnd: 60_000n,
      stock: 5n,
    });
    const set = await request(t.server)
      .post('/v1/admin/prices')
      .set('Authorization', owner.auth)
      .send({ variantId: variant.id, unitPriceVnd: 51_000, compareAtVnd: 60_000 })
      .expect(201);
    expect(set.body.data).toMatchObject({ unitPriceVnd: 51_000, compareAtVnd: 60_000 });

    const item = (await listed('Bột nếp')).find((r) => r.pricing?.compareAtVnd === 60_000);
    expect(item?.pricing).toMatchObject({
      fromVnd: 51_000,
      compareAtVnd: 60_000,
      discountPercent: 15,
    });

    t.clock.advance(1000); // a price takes effect from "now"; the replaced rule must start earlier
    // 49.999 / 60.000 -> 16.668% -> shown as 16, never rounded up to 17
    await request(t.server)
      .post('/v1/admin/prices')
      .set('Authorization', owner.auth)
      .send({ variantId: variant.id, unitPriceVnd: 49_999, compareAtVnd: 60_000 })
      .expect(201);
    const again = (await listed('Bột nếp')).find((r) => r.pricing?.fromVnd === 49_999);
    expect(again?.pricing?.discountPercent).toBe(16);

    // the PDP carries the same numbers per variant
    const detail = await request(t.server).get(`/v1/products/${again?.slug}`).expect(200);
    const v = detail.body.data.variants.find((x: { sku: string }) => x.sku === 'TEST-CP-SALE');
    expect(v).toMatchObject({ unitPriceVnd: 49_999, compareAtVnd: 60_000, discountPercent: 16 });
  });

  it('changing the price replaces the one in force: old rule kept as history, no gap, discount can end', async () => {
    const owner = await ownerSession(t);
    const { variant } = await newSku(t, {
      sku: 'CP-REPL',
      productSourceName: 'Bột báng',
      priceVnd: 45_000n,
      stock: 5n,
    });
    await request(t.server)
      .post('/v1/admin/prices')
      .set('Authorization', owner.auth)
      .send({ variantId: variant.id, unitPriceVnd: 40_000, compareAtVnd: 45_000 })
      .expect(201);
    const rules = await t.prisma.priceRule.findMany({
      where: { variantId: variant.id },
      orderBy: { validFrom: 'asc' },
    });
    expect(rules).toHaveLength(2);
    expect(rules[0]?.validTo?.getTime()).toBe(rules[1]?.validFrom.getTime());
    expect(rules[1]?.validTo).toBeNull();

    t.clock.advance(1000);
    // ending the discount: price back up, no original price -> the badge disappears
    await request(t.server)
      .post('/v1/admin/prices')
      .set('Authorization', owner.auth)
      .send({ variantId: variant.id, unitPriceVnd: 45_000 })
      .expect(201);
    const item = (await listed('Bột báng')).find((r) => r.sellable);
    expect(item?.pricing).toMatchObject({
      fromVnd: 45_000,
      compareAtVnd: null,
      discountPercent: null,
    });
  });

  it('shows "from" only when variants of a product are priced differently', async () => {
    await newSku(t, {
      sku: 'CP-RNG-A',
      productSourceName: 'Bột agar (túi aga)',
      priceVnd: 54_000n,
      stock: 5n,
    });
    await newSku(t, {
      sku: 'CP-RNG-B',
      productSourceName: 'Bột agar (túi aga)',
      priceVnd: 54_000n,
      stock: 5n,
    });
    const same = (await listed('Bột agar')).find((r) => r.sellable);
    expect(same?.pricing).toMatchObject({ fromVnd: 54_000, hasPriceRange: false });

    await newSku(t, {
      sku: 'CP-RNG-C',
      productSourceName: 'Bột agar (túi aga)',
      priceVnd: 99_000n,
      stock: 5n,
    });
    const differs = (await listed('Bột agar')).find((r) => r.sellable);
    expect(differs?.pricing).toMatchObject({ fromVnd: 54_000, hasPriceRange: true });
  });

  it('rejects an original price that is not higher than the price (API and database)', async () => {
    const owner = await ownerSession(t);
    const { variant } = await newSku(t, {
      sku: 'CP-BAD',
      productSourceName: 'Bột viên',
      priceVnd: 10_000n,
    });
    for (const compareAtVnd of [10_000, 9_000]) {
      const res = await request(t.server)
        .post('/v1/admin/prices')
        .set('Authorization', owner.auth)
        .send({ variantId: variant.id, unitPriceVnd: 10_000, compareAtVnd });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    }
    await expect(
      t.prisma.priceRule.create({
        data: {
          variantId: variant.id,
          unitPriceVnd: 5_000n,
          compareAtVnd: 5_000n,
          minQty: 7,
          validFrom: new Date(),
        },
      }),
    ).rejects.toThrow(/price_rules_compare_at_ck/);
  });

  it('only price:write may set it; the original price never becomes the charged price', async () => {
    const { variant } = await newSku(t, {
      sku: 'CP-PERM',
      productSourceName: 'Bột tẻ',
      priceVnd: 25_000n,
      stock: 5n,
    });
    await t.createUser({ identity: 'sales-cp@example.test', password: PW, roles: ['SALES_CS'] });
    const sales = await t.login('sales-cp@example.test', PW, 'ADMIN');
    const denied = await request(t.server)
      .post('/v1/admin/prices')
      .set('Authorization', sales.auth)
      .send({ variantId: variant.id, unitPriceVnd: 20_000, compareAtVnd: 25_000 });
    expect(denied.status).toBe(403);

    const owner = await ownerSession(t);
    await request(t.server)
      .post('/v1/admin/prices')
      .set('Authorization', owner.auth)
      .send({ variantId: variant.id, unitPriceVnd: 20_000, compareAtVnd: 99_999 })
      .expect(201);
    const current = await t.prisma.priceRule.findFirstOrThrow({
      where: { variantId: variant.id, validTo: null },
    });
    // checkout/quote read unit_price_vnd only; compare_at_vnd is display-only
    expect(current.unitPriceVnd).toBe(20_000n);
  });

  it('public responses never leak cost or margin fields', async () => {
    const res = await request(t.server).get('/v1/products').query({ limit: 100 }).expect(200);
    expect(JSON.stringify(res.body).toLowerCase()).not.toMatch(/cost|margin|supplier/);
  });
});
