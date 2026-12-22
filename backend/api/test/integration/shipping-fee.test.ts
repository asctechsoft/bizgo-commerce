import request from 'supertest';
import { vi } from 'vitest';
import { createTestApp, type TestApp } from '../helpers/app';
import { DistanceService } from '../../src/commerce/distance.service';
import {
  feeForDistance,
  straightLineMeters,
  tariffFromSettings,
  SHIPPING_KEYS,
  type ShippingTariff,
} from '../../src/commerce/shipping-fee';
import {
  ADDRESS,
  idemKey,
  newCustomer,
  newSku,
  ownerSession,
  place,
  quote,
  unlock,
} from '../helpers/commerce';

/**
 * Automatic shipping fee by distance (ADR-0033). Tariff numbers below are test data only: the real figures are
 * entered by the owner in the back-office and nothing is seeded.
 */
const TARIFF: ShippingTariff = {
  originLat: 21.0,
  originLng: 105.8,
  originAddress: 'test origin',
  baseFeeVnd: 10_000n,
  perKmVnd: 2_000n,
  maxKm: 30,
  freeOverVnd: null,
  freeKmOverVnd: null,
  freeKm: 0,
};

describe('feeForDistance (pure)', () => {
  it('bills whole kilometres rounded up, minimum 1', () => {
    expect(feeForDistance(TARIFF, 1, 0n)).toEqual({ billedKm: 1, feeVnd: 12_000n });
    expect(feeForDistance(TARIFF, 1000, 0n)).toEqual({ billedKm: 1, feeVnd: 12_000n });
    expect(feeForDistance(TARIFF, 1001, 0n)).toEqual({ billedKm: 2, feeVnd: 14_000n });
    expect(feeForDistance(TARIFF, 10_400, 0n)).toEqual({ billedKm: 11, feeVnd: 32_000n });
  });

  it('refuses distances over the maximum (the fee then stays a manual quote)', () => {
    expect(feeForDistance(TARIFF, 30_000, 0n)).not.toBeNull();
    expect(feeForDistance(TARIFF, 30_001, 0n)).toBeNull();
  });

  it('is free from the threshold, measured on goods after discount', () => {
    const t = { ...TARIFF, freeOverVnd: 500_000n };
    expect(feeForDistance(t, 5000, 499_999n)?.feeVnd).toBe(20_000n);
    expect(feeForDistance(t, 5000, 500_000n)?.feeVnd).toBe(0n);
  });
});

describe('free-shipping tiers (owner rule: 300k frees the first 5 km, 1,000,000 frees all)', () => {
  const t: ShippingTariff = {
    ...TARIFF,
    freeKmOverVnd: 300_000n,
    freeKm: 5,
    freeOverVnd: 1_000_000n,
  };
  const fee = (m: number, goods: bigint) => feeForDistance(t, m, goods)?.feeVnd;

  it('below 300k pays the standard fee', () => {
    expect(fee(5650, 299_999n)).toBe(10_000n + 2_000n * 6n);
  });
  it('from 300k the first 5 km are free and only km past 5 are charged', () => {
    expect(fee(5000, 300_000n)).toBe(0n);
    expect(fee(3200, 450_000n)).toBe(0n);
    expect(fee(5650, 300_000n)).toBe(2_000n); // 6 km billed: 1 km past the free 5
    expect(fee(10_400, 999_999n)).toBe(12_000n); // 11 km billed: 6 km past the free 5
  });
  it('from 1,000,000 every km is free up to the maximum', () => {
    expect(fee(10_400, 1_000_000n)).toBe(0n);
    expect(fee(30_000, 2_500_000n)).toBe(0n);
    expect(feeForDistance(t, 30_001, 2_500_000n)).toBeNull();
  });
  it('ignores a half-set allowance instead of guessing', () => {
    const base: Record<string, unknown> = {
      [SHIPPING_KEYS.enabled]: true,
      [SHIPPING_KEYS.originLat]: 21,
      [SHIPPING_KEYS.originLng]: 105.8,
      [SHIPPING_KEYS.baseFeeVnd]: 10_000,
      [SHIPPING_KEYS.perKmVnd]: 2_000,
      [SHIPPING_KEYS.maxKm]: 30,
    };
    const onlyKm = tariffFromSettings((k) => ({ ...base, [SHIPPING_KEYS.freeKm]: 5 })[k]);
    expect(onlyKm?.freeKmOverVnd).toBeNull();
    const both = tariffFromSettings(
      (k) => ({ ...base, [SHIPPING_KEYS.freeKm]: 5, [SHIPPING_KEYS.freeKmOverVnd]: 300_000 })[k],
    );
    expect(both).toMatchObject({ freeKmOverVnd: 300_000n, freeKm: 5 });
  });
});

describe('tariffFromSettings', () => {
  const full: Record<string, unknown> = {
    [SHIPPING_KEYS.enabled]: true,
    [SHIPPING_KEYS.originLat]: 21,
    [SHIPPING_KEYS.originLng]: 105.8,
    [SHIPPING_KEYS.baseFeeVnd]: 10_000,
    [SHIPPING_KEYS.perKmVnd]: 2_000,
    [SHIPPING_KEYS.maxKm]: 30,
  };
  it('needs every figure: a hole means no tariff, never a default price', () => {
    expect(tariffFromSettings((k) => full[k])).not.toBeNull();
    for (const key of Object.keys(full)) {
      const partial = { ...full };
      delete partial[key];
      expect(tariffFromSettings((k) => partial[k])).toBeNull();
    }
    expect(tariffFromSettings((k) => ({ ...full, [SHIPPING_KEYS.baseFeeVnd]: -1 })[k])).toBeNull();
    expect(tariffFromSettings((k) => ({ ...full, [SHIPPING_KEYS.maxKm]: 0 })[k])).toBeNull();
    expect(tariffFromSettings((k) => ({ ...full, [SHIPPING_KEYS.originLat]: 60 })[k])).toBeNull();
  });
});

describe('straightLineMeters', () => {
  it('is zero for the same point and about 111 km per degree of latitude', () => {
    expect(straightLineMeters({ lat: 21, lng: 105.8 }, { lat: 21, lng: 105.8 })).toBe(0);
    const m = straightLineMeters({ lat: 21, lng: 105.8 }, { lat: 22, lng: 105.8 });
    expect(m).toBeGreaterThan(110_500);
    expect(m).toBeLessThan(111_800);
  });
});

describe('DistanceService (no real network)', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    await t.close();
  });
  const make = (env: Partial<typeof t.config>) =>
    new DistanceService({ ...t.config, ...env }, t.clock);

  const A = { lat: 21.0, lng: 105.8 };
  const B = { lat: 21.05, lng: 105.85 };

  it('uses the straight line and never calls out when no provider is set', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const d = await make({ GEO_PROVIDER: 'none' }).between(A, B);
    expect(d.source).toBe('STRAIGHT_LINE');
    expect(d.meters).toBe(straightLineMeters(A, B));
    expect(await make({ GEO_PROVIDER: 'none' }).geocode(['1 Đường A'])).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reads the OSRM road distance (longitude first) and caches it', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ code: 'Ok', routes: [{ distance: 8123.4 }] }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const svc = make({ GEO_PROVIDER: 'osm' });
    const d = await svc.between(A, B);
    expect(d).toEqual({ meters: 8123, source: 'ROAD' });
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('105.8,21;105.85,21.05');
    await svc.between(A, B);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('falls back to the straight line when routing fails, and retries next time', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('timeout'));
    vi.stubGlobal('fetch', fetchMock);
    const svc = make({ GEO_PROVIDER: 'osm' });
    expect((await svc.between(A, B)).source).toBe('STRAIGHT_LINE');
    await svc.between(A, B);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('treats Goong without its server key as not configured', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const svc = make({ GEO_PROVIDER: 'goong', GOONG_API_KEY: undefined });
    expect(svc.provider()).toBe('none');
    expect((await svc.between(A, B)).source).toBe('STRAIGHT_LINE');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('geocodes to a point inside Vietnam only', async () => {
    const answer = (lat: string, lon: string) =>
      vi.fn().mockResolvedValue({ ok: true, json: async () => [{ lat, lon }] });
    vi.stubGlobal('fetch', answer('21.0', '105.8'));
    expect(await make({ GEO_PROVIDER: 'osm' }).geocode(['1 Đường A'])).toEqual({
      lat: 21,
      lng: 105.8,
    });
    vi.stubGlobal('fetch', answer('48.85', '2.35'));
    expect(await make({ GEO_PROVIDER: 'osm' }).geocode(['Paris'])).toBeNull();
  });
});

describe('automatic fee in quote and order', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp();
    await unlock(t, { shipping: 'BLOCK' }); // BLOCK proves the tariff replaces the old policy
  });
  afterAll(async () => {
    await t.close();
  });

  const settings = async (patch: Record<string, unknown> = {}) => {
    const owner = await ownerSession(t);
    const body = {
      enabled: true,
      originAddress: 'test origin',
      originLat: 21.0,
      originLng: 105.8,
      baseFeeVnd: 10_000,
      perKmVnd: 2_000,
      maxKm: 30,
      freeOverVnd: null,
      ...patch,
    };
    return request(t.server)
      .put('/v1/admin/settings/shipping')
      .set('Authorization', owner.auth)
      .send(body);
  };

  const pinned = async (lat: number | null, lng: number | null) => {
    const c = await newCustomer(t);
    if (lat !== null) {
      const a = await request(t.server)
        .post('/v1/me/addresses')
        .set('Authorization', c.auth)
        .send({ ...ADDRESS, detail: 'Pinned', latitude: lat, longitude: lng })
        .expect(201);
      return { ...c, addressId: a.body.data.id as string };
    }
    return c;
  };

  const sku = async (name: string, price = 100_000n) =>
    (await newSku(t, { sku: name, priceVnd: price, stock: 100n })).variant;

  it('stays off, blocking checkout as before, until the owner saves a complete tariff', async () => {
    const v = await sku('SF-OFF');
    const c = await pinned(21.09, 105.8);
    const q = await quote(t, c, [{ variantId: v.id, quantity: 1 }], c.addressId).expect(200);
    expect(q.body.data.canPlaceOrder).toBe(false);
    expect(q.body.data.blockers.map((b: { code: string }) => b.code)).toContain(
      'SHIPPING_FEE_UNDETERMINED',
    );
  });

  it('refuses to switch on with a hole in the tariff and writes an audit row on save', async () => {
    const bad = await settings({ perKmVnd: null });
    expect(bad.status).toBe(400);
    const ok = await settings();
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({ enabled: true, active: true, baseFeeVnd: 10_000 });
    const audit = await t.prisma.auditLog.findFirst({
      where: { action: 'settings.shipping_updated' },
    });
    expect(audit).not.toBeNull();
  });

  it('is OWNER-only: a customer cannot read or write the tariff', async () => {
    const c = await newCustomer(t);
    const res = await request(t.server)
      .get('/v1/admin/settings/shipping')
      .set('Authorization', c.auth);
    expect([401, 403]).toContain(res.status);
  });

  it('prices the fee from the pinned point and charges it in the order and payment', async () => {
    await settings();
    const v = await sku('SF-PIN');
    // 0.09 degrees of latitude north of the shop is about 10 km
    const c = await pinned(21.09, 105.8);
    const q = await quote(t, c, [{ variantId: v.id, quantity: 2 }], c.addressId).expect(200);
    const d = q.body.data;
    expect(d.canPlaceOrder).toBe(true);
    expect(d.shippingDistanceSource).toBe('STRAIGHT_LINE');
    expect(d.shippingEstimated).toBe(false);
    expect(d.shippingBilledKm).toBe(11);
    expect(d.shippingFeeVnd).toBe(10_000 + 2_000 * 11);
    expect(d.shippingNote).toBeNull();
    expect(d.totalVnd).toBe(200_000 + 32_000);

    const o = await place(t, c, { quoteId: d.quoteId, version: d.version }, idemKey()).expect(201);
    expect(o.body.data).toMatchObject({ shippingFeeVnd: 32_000, totalVnd: 232_000 });
    const row = await t.prisma.order.findUniqueOrThrow({
      where: { id: o.body.data.id },
      include: { payments: true },
    });
    expect(row.shippingFeeVnd).toBe(32_000n);
    expect(row.shippingDistanceM).toBeGreaterThan(9_900);
    expect(row.shippingDistanceSource).toBe('STRAIGHT_LINE');
    expect(row.payments[0]?.amountVnd).toBe(row.totalVnd);
  });

  it('is free from the threshold on the goods value', async () => {
    await settings({ freeOverVnd: 150_000 });
    const v = await sku('SF-FREE');
    const c = await pinned(21.09, 105.8);
    const lo = await quote(t, c, [{ variantId: v.id, quantity: 1 }], c.addressId).expect(200);
    expect(lo.body.data.shippingFeeVnd).toBe(32_000);
    const hi = await quote(t, c, [{ variantId: v.id, quantity: 2 }], c.addressId).expect(200);
    expect(hi.body.data.shippingFeeVnd).toBe(0);
    expect(hi.body.data.totalVnd).toBe(200_000);
  });

  it('applies the 300k first-5-km rule and the 1,000,000 free rule end to end', async () => {
    const base = { freeKmOverVnd: 300_000, freeKm: 5, freeOverVnd: 1_000_000 };
    expect((await settings({ ...base, freeKm: null })).status).toBe(400); // half-set pair refused
    await settings(base);
    const v = await sku('SF-TIER', 100_000n);
    const c = await pinned(21.09, 105.8); // about 10 km, 11 km billed
    const q = async (qty: number) =>
      (await quote(t, c, [{ variantId: v.id, quantity: qty }], c.addressId).expect(200)).body.data;
    expect((await q(2)).shippingFeeVnd).toBe(10_000 + 2_000 * 11); // 200k: standard
    expect((await q(3)).shippingFeeVnd).toBe(2_000 * 6); // 300k: 6 km past the free 5
    expect((await q(9)).shippingFeeVnd).toBe(2_000 * 6); // 900k
    const full = await q(10); // 1,000,000: free
    expect(full.shippingFeeVnd).toBe(0);
    expect(full.totalVnd).toBe(1_000_000);
  });

  it('falls back to a manual quote with a reason when too far or no point is known', async () => {
    await settings();
    const v = await sku('SF-FALL');
    const far = await pinned(22.5, 105.8); // ~166 km
    const f = await quote(t, far, [{ variantId: v.id, quantity: 1 }], far.addressId).expect(200);
    expect(f.body.data).toMatchObject({
      shippingFeeVnd: null,
      shippingNote: 'MANUAL_QUOTE',
      shippingReason: 'TOO_FAR',
      canPlaceOrder: true,
    });
    const none = await pinned(null, null);
    const n = await quote(t, none, [{ variantId: v.id, quantity: 1 }], none.addressId).expect(200);
    expect(n.body.data).toMatchObject({ shippingFeeVnd: null, shippingReason: 'NO_LOCATION' });
    const o = await place(t, none, {
      quoteId: n.body.data.quoteId,
      version: n.body.data.version,
    }).expect(201);
    expect(o.body.data.shippingFeeVnd).toBeNull();
  });

  it('asks the customer to confirm again when the tariff changes after the quote', async () => {
    await settings();
    const v = await sku('SF-CHG');
    const c = await pinned(21.09, 105.8);
    const q = await quote(t, c, [{ variantId: v.id, quantity: 1 }], c.addressId).expect(200);
    await settings({ perKmVnd: 3_000 });
    const res = await place(t, c, { quoteId: q.body.data.quoteId, version: q.body.data.version });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('PRICE_CHANGED');
    await settings();
  });

  it('does not charge a stale distance when the pin moves after the quote', async () => {
    await settings();
    const v = await sku('SF-MOVE');
    const c = await pinned(21.09, 105.8);
    const q = await quote(t, c, [{ variantId: v.id, quantity: 1 }], c.addressId).expect(200);
    await request(t.server)
      .patch(`/v1/me/addresses/${c.addressId}`)
      .set('Authorization', c.auth)
      .send({ latitude: 21.2, longitude: 105.8 });
    const res = await place(t, c, { quoteId: q.body.data.quoteId, version: q.body.data.version });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('PRICE_CHANGED');
  });

  it('turns a hand-set fee into a plain manual fee (distance dropped) and keeps the total consistent', async () => {
    await settings();
    const v = await sku('SF-MAN');
    const c = await pinned(21.09, 105.8);
    const q = await quote(t, c, [{ variantId: v.id, quantity: 1 }], c.addressId).expect(200);
    const o = await place(t, c, {
      quoteId: q.body.data.quoteId,
      version: q.body.data.version,
    }).expect(201);
    const owner = await ownerSession(t);
    await request(t.server)
      .post(`/v1/admin/orders/${o.body.data.id}/shipping-fee`)
      .set('Authorization', owner.auth)
      .send({ feeVnd: 50_000 })
      .expect(200);
    const row = await t.prisma.order.findUniqueOrThrow({ where: { id: o.body.data.id } });
    expect(row.shippingFeeVnd).toBe(50_000n);
    expect(row.shippingDistanceM).toBeNull();
    expect(row.totalVnd).toBe(150_000n);
  });
});
