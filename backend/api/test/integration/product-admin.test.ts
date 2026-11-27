import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { SessionService } from '../../src/auth/session.service';
import { vnDayStart } from '../../src/commerce/dashboard.service';
import { createTestApp, type TestApp } from '../helpers/app';
import { PW, allKeys, newCustomer, newSku, ownerSession } from '../helpers/commerce';

const HOUR = 3_600_000;

// 1x1 transparent PNG / minimal JPEG and WebP signatures: only the magic bytes matter to the sniffer.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const JPG = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  Buffer.from('JFIF-test-image-1'),
]);
const WEBP = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([0x10, 0, 0, 0]),
  Buffer.from('WEBPVP8 '),
  Buffer.from('webp-test-payload'),
]);
/** distinct valid-looking JPEGs so each upload has a different content hash */
const jpg = (n: number) => Buffer.concat([JPG, Buffer.from(`#${n}`)]);

let t: TestApp;
let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'bizgo-media-'));
  t = await createTestApp({ MEDIA_DIR: dir });
});
afterAll(async () => {
  await t.close();
  await rm(dir, { recursive: true, force: true });
});

async function staffSession(role: 'SALES_CS' | 'WAREHOUSE' | 'ACCOUNTANT') {
  const identity = `${role.toLowerCase()}-pa@example.test`;
  const existing = await t.prisma.identity.findUnique({
    where: { type_valueNorm: { type: 'EMAIL', valueNorm: identity } },
  });
  const userId =
    existing?.userId ??
    (await t.createUser({
      identity,
      password: PW,
      roles: [role],
      displayName: `Nhân viên ${role}`,
    }));
  const tokens = await t.app
    .get(SessionService)
    .create(userId, 'ADMIN', { ipHash: null, uaHash: null }, { mfaVerifiedAt: t.clock.now() });
  return `Bearer ${tokens.accessToken}`;
}

/** An untouched source item (DRAFT, no SKU). `clearMedia` strips the seeded illustration for upload tests. */
async function freshProduct(opts: { clearMedia?: boolean; last?: boolean } = {}) {
  const base = await t.prisma.product.findFirstOrThrow({
    where: { status: 'DRAFT', variants: { none: {} } },
    orderBy: { sourceIndex: opts.last ? 'desc' : 'asc' },
  });
  if (opts.clearMedia) await t.prisma.productMedia.deleteMany({ where: { productId: base.id } });
  return base;
}

const upload = (productId: string, auth: string, buf: Buffer, name = 'a.png', type = 'image/png') =>
  request(t.server)
    .post(`/v1/admin/products/${productId}/media`)
    .set('Authorization', auth)
    .attach('file', buf, { filename: name, contentType: type });

describe('admin product list / detail enrichment', () => {
  it('reports SKU count, live price range and sellable stock; summary counts', async () => {
    const owner = await ownerSession(t);
    const a = await newSku(t, { sku: 'PA-ENRICH-A', priceVnd: 50_000n, stock: 10n });
    const productId = a.variant.productId;

    const one = await request(t.server)
      .get(`/v1/admin/products/${productId}`)
      .set('Authorization', owner.auth)
      .expect(200);
    expect(one.body.data.variantCount).toBeGreaterThanOrEqual(1);
    expect(one.body.data.priceFromVnd).toBeLessThanOrEqual(50_000);
    expect(one.body.data.priceToVnd).toBeGreaterThanOrEqual(50_000);
    expect(one.body.data.availableQty).toBeGreaterThanOrEqual(10);

    const untouched = await freshProduct();
    const bare = await request(t.server)
      .get(`/v1/admin/products/${untouched.id}`)
      .set('Authorization', owner.auth)
      .expect(200);
    expect(bare.body.data).toMatchObject({
      variantCount: 0,
      priceFromVnd: null,
      priceToVnd: null,
      availableQty: 0,
    });

    const sum = await request(t.server)
      .get('/v1/admin/products/summary')
      .set('Authorization', owner.auth)
      .expect(200);
    const s = sum.body.data;
    expect(s.total).toBeGreaterThanOrEqual(82);
    expect(s.active + s.draft + s.other).toBe(s.total);
    expect(s.withoutImage).toBeLessThanOrEqual(s.total);
  });

  it('variants list carries price and stock', async () => {
    const owner = await ownerSession(t);
    const a = await newSku(t, { sku: 'PA-VARIANT-LIST', priceVnd: 72_000n, stock: 7n });
    const res = await request(t.server)
      .get(`/v1/admin/products/${a.variant.productId}/variants`)
      .set('Authorization', owner.auth)
      .expect(200);
    const row = res.body.data.find((v: { sku: string }) => v.sku === 'TEST-PA-VARIANT-LIST');
    expect(row, JSON.stringify(res.body.data.map((v: { sku: string }) => v.sku))).toBeDefined();
    expect(row).toMatchObject({ priceVnd: 72_000, availableQty: 7 });
  });
});

describe('permissions', () => {
  it('anonymous 401; warehouse (no catalogue read) 403; sales/CS reads but cannot write', async () => {
    const p = await freshProduct();
    const paths = [
      ['get', `/v1/admin/products/summary`],
      ['get', `/v1/admin/products/${p.id}/history`],
    ] as const;
    for (const [, url] of paths) expect((await request(t.server).get(url)).status).toBe(401);

    const wh = await staffSession('WAREHOUSE');
    for (const [, url] of paths) {
      expect((await request(t.server).get(url).set('Authorization', wh)).status).toBe(403);
    }

    const cs = await staffSession('SALES_CS');
    for (const [, url] of paths) {
      expect((await request(t.server).get(url).set('Authorization', cs)).status).toBe(200);
    }
    // read-only role: every write is refused
    expect(
      (
        await request(t.server)
          .patch(`/v1/admin/products/${p.id}`)
          .set('Authorization', cs)
          .send({ displayNote: 'x' })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(t.server)
          .post(`/v1/admin/products/${p.id}/status`)
          .set('Authorization', cs)
          .send({ status: 'ARCHIVED' })
      ).status,
    ).toBe(403);
    expect((await upload(p.id, cs, PNG)).status).toBe(403);
    // cost is for cost:read only
    expect(
      (await request(t.server).get(`/v1/admin/products/${p.id}/costs`).set('Authorization', cs))
        .status,
    ).toBe(403);
  });

  it('customer-realm token cannot reach admin product routes', async () => {
    const c = await newCustomer(t);
    const p = await freshProduct();
    const r = await request(t.server)
      .patch(`/v1/admin/products/${p.id}`)
      .set('Authorization', c.auth)
      .send({ displayNote: 'x' });
    expect(r.status).toBe(401);
  });
});

describe('edit product', () => {
  it('updates name/note, keeps provenance, refreshes search, audits, and is a no-op when nothing changes', async () => {
    const owner = await ownerSession(t);
    const p = await freshProduct();
    const res = await request(t.server)
      .patch(`/v1/admin/products/${p.id}`)
      .set('Authorization', owner.auth)
      .send({ displayName: '  Tên Mới Thử Nghiệm  ', displayNote: 'Ghi chú mới' })
      .expect(200);
    expect(res.body.data).toMatchObject({
      displayName: 'Tên Mới Thử Nghiệm',
      displayNote: 'Ghi chú mới',
      category: { id: p.categoryId },
    });

    // admin search uses the normalised column: the new name is findable, the source name still is too
    const found = await request(t.server)
      .get('/v1/admin/products?search=ten%20moi%20thu%20nghiem')
      .set('Authorization', owner.auth)
      .expect(200);
    expect(found.body.data.map((x: { id: string }) => x.id)).toContain(p.id);
    const bySource = await request(t.server)
      .get(`/v1/admin/products?search=${encodeURIComponent(p.sourceName)}`)
      .set('Authorization', owner.auth)
      .expect(200);
    expect(bySource.body.data.map((x: { id: string }) => x.id)).toContain(p.id);

    const audit = await t.prisma.auditLog.findMany({
      where: { entityType: 'product', entityId: p.id, action: 'product.updated' },
    });
    expect(audit).toHaveLength(1);
    expect(audit[0]?.actorId).toBe(owner.userId);

    // same payload again: nothing to write, no second audit row
    await request(t.server)
      .patch(`/v1/admin/products/${p.id}`)
      .set('Authorization', owner.auth)
      .send({ displayName: 'Tên Mới Thử Nghiệm', displayNote: 'Ghi chú mới' })
      .expect(200);
    expect(
      await t.prisma.auditLog.count({
        where: { entityType: 'product', entityId: p.id, action: 'product.updated' },
      }),
    ).toBe(1);

    // restore so later tests still see a normal product
    await request(t.server)
      .patch(`/v1/admin/products/${p.id}`)
      .set('Authorization', owner.auth)
      .send({ displayName: p.displayName, displayNote: p.displayNote })
      .expect(200);
  });

  it('rejects category change, too-short name and unknown fields', async () => {
    const owner = await ownerSession(t);
    const p = await freshProduct();
    const patch = (b: object) =>
      request(t.server)
        .patch(`/v1/admin/products/${p.id}`)
        .set('Authorization', owner.auth)
        .send(b);
    expect((await patch({ categoryId: '00000000-0000-4000-8000-000000000000' })).status).toBe(400); // locked by ADR-0009
    expect((await patch({ displayName: 'a' })).status).toBe(400);
    expect((await patch({ status: 'ACTIVE' })).status).toBe(400); // status is not editable here
    expect((await patch({ slug: 'x' })).status).toBe(400);
  });
});

describe('product status', () => {
  it('never activates through the status endpoint without a sellable SKU; pause/resume/archive/restore work', async () => {
    const owner = await ownerSession(t);
    const set = (id: string, status: string) =>
      request(t.server)
        .post(`/v1/admin/products/${id}/status`)
        .set('Authorization', owner.auth)
        .send({ status });

    const draft = await freshProduct();
    // DRAFT -> ACTIVE would bypass the SKU gate
    expect((await set(draft.id, 'ACTIVE')).status).toBe(409);
    expect((await set(draft.id, 'PAUSED')).status).toBe(409);
    expect((await set(draft.id, 'ARCHIVED')).status).toBe(200);
    expect((await set(draft.id, 'DRAFT')).status).toBe(200);
    const after = await t.prisma.product.findUniqueOrThrow({ where: { id: draft.id } });
    expect(after.status).toBe('DRAFT');
    expect((await set(draft.id, 'BOGUS')).status).toBe(400);

    const live = await newSku(t, { sku: 'PA-STATUS' });
    const pid = live.variant.productId;
    const before = await t.prisma.product.findUniqueOrThrow({ where: { id: pid } });
    expect(before.status).toBe('ACTIVE');
    expect((await set(pid, 'ARCHIVED')).status).toBe(409); // pause first
    expect((await set(pid, 'PAUSED')).status).toBe(200);
    expect((await set(pid, 'ACTIVE')).status).toBe(200);
    expect(
      await t.prisma.auditLog.count({
        where: { entityType: 'product', entityId: pid, action: 'product.status' },
      }),
    ).toBe(2);

    // resume is refused once no SKU is live
    await set(pid, 'PAUSED').expect(200);
    await t.prisma.productVariant.updateMany({
      where: { productId: pid },
      data: { status: 'PAUSED' },
    });
    expect((await set(pid, 'ACTIVE')).status).toBe(422);
  });
});

describe('product images', () => {
  it('uploads, validates the real file type, orders, flags and deletes', async () => {
    const owner = await ownerSession(t);
    const p = await freshProduct({ clearMedia: true });
    const url = (suffix = '') => `/v1/admin/products/${p.id}/media${suffix}`;

    // not an image, even when it claims to be
    const fake = await upload(
      p.id,
      owner.auth,
      Buffer.from('<?php echo 1; ?>'),
      'x.png',
      'image/png',
    );
    expect(fake.status).toBe(400);
    const empty = await upload(p.id, owner.auth, Buffer.alloc(0));
    expect([400]).toContain(empty.status);
    const noFile = await request(t.server).post(url()).set('Authorization', owner.auth);
    expect(noFile.status).toBe(400);

    const a = await upload(p.id, owner.auth, PNG).expect(201);
    const b = await upload(p.id, owner.auth, jpg(1), 'b.jpg', 'image/jpeg').expect(201);
    const c = await upload(p.id, owner.auth, WEBP, 'c.webp', 'image/webp').expect(201);
    expect(a.body.data).toMatchObject({ isIllustrative: false, verified: false, sortOrder: 0 });
    expect(b.body.data.sortOrder).toBe(1);
    expect(a.body.data.url).toMatch(/^\/media\/[a-f0-9]{64}\.png$/);
    expect(b.body.data.url).toMatch(/\.jpg$/);
    expect(c.body.data.url).toMatch(/\.webp$/);

    // the same bytes cannot be attached twice to one product
    expect((await upload(p.id, owner.auth, PNG)).status).toBe(400);

    // served publicly, immutable, nosniff, correct type
    const file = a.body.data.url.replace('/media/', '');
    const served = await request(t.server).get(`/v1/media/${file}`).expect(200);
    expect(served.headers['content-type']).toBe('image/png');
    expect(served.headers['cache-control']).toContain('immutable');
    expect(served.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.compare(served.body as Buffer, PNG)).toBe(0);
    for (const bad of [
      '..%2F..%2Fetc%2Fpasswd',
      'notahash.png',
      `${'0'.repeat(64)}.png`,
      `${'a'.repeat(64)}.svg`,
    ]) {
      expect((await request(t.server).get(`/v1/media/${bad}`)).status).toBe(404);
    }

    // order: must list every image exactly once; the first becomes primary
    const ids = [a, b, c].map((x) => x.body.data.id as string);
    expect(
      (
        await request(t.server)
          .put(url('/order'))
          .set('Authorization', owner.auth)
          .send({ ids: [ids[0]] })
      ).status,
    ).toBe(400);
    const re = await request(t.server)
      .put(url('/order'))
      .set('Authorization', owner.auth)
      .send({ ids: [ids[2], ids[0], ids[1]] })
      .expect(200);
    expect(re.body.data.map((x: { id: string }) => x.id)).toEqual([ids[2], ids[0], ids[1]]);
    const detail = await request(t.server)
      .get(`/v1/admin/products/${p.id}`)
      .set('Authorization', owner.auth)
      .expect(200);
    expect(detail.body.data.media[0].id).toBe(ids[2]);
    // the storefront shows the primary image
    const pub = await request(t.server).get(`/v1/products/${p.slug}`).expect(200);
    expect(pub.body.data.image.url).toBe(c.body.data.url);

    // flags: verified real photo vs illustrative are mutually exclusive
    const flag = (id: string, body: object) =>
      request(t.server)
        .patch(url(`/${id}`))
        .set('Authorization', owner.auth)
        .send(body);
    const ver = await flag(ids[0] as string, { verified: true }).expect(200);
    expect(ver.body.data).toMatchObject({ verified: true, isIllustrative: false });
    const ill = await flag(ids[0] as string, { isIllustrative: true }).expect(200);
    expect(ill.body.data).toMatchObject({ verified: false, isIllustrative: true });
    expect((await flag(ids[0] as string, { verified: true })).status).toBe(400);
    expect((await flag(ids[0] as string, { verified: true, isIllustrative: true })).status).toBe(
      400,
    );
    expect((await flag('00000000-0000-4000-8000-000000000000', { verified: true })).status).toBe(
      404,
    );

    // delete removes the row and the file once nothing references it
    await request(t.server)
      .delete(url(`/${ids[0]}`))
      .set('Authorization', owner.auth)
      .expect(200);
    expect((await request(t.server).get(`/v1/media/${file}`)).status).toBe(404);
    expect(
      (
        await request(t.server)
          .delete(url(`/${ids[0]}`))
          .set('Authorization', owner.auth)
      ).status,
    ).toBe(404);

    // a media id from another product is not addressable through this one
    const other = await t.prisma.product.findFirstOrThrow({
      where: { id: { not: p.id }, media: { some: {} } },
      include: { media: true },
    });
    expect(
      (
        await request(t.server)
          .delete(url(`/${other.media[0]?.id}`))
          .set('Authorization', owner.auth)
      ).status,
    ).toBe(404);
  });

  it('caps images per product and the upload size', async () => {
    const owner = await ownerSession(t);
    const p = await freshProduct({ clearMedia: true, last: true });
    for (let i = 0; i < 8; i++)
      await upload(p.id, owner.auth, jpg(100 + i), 'x.jpg', 'image/jpeg').expect(201);
    expect((await upload(p.id, owner.auth, jpg(999), 'x.jpg', 'image/jpeg')).status).toBe(400);

    const big = Buffer.concat([JPG, Buffer.alloc(5 * 1024 * 1024 + 10, 1)]);
    const r = await upload(p.id, owner.auth, big, 'big.jpg', 'image/jpeg');
    expect([400, 413]).toContain(r.status);
  });
});

describe('history, stats and cost', () => {
  it('history lists who did what with whitelisted fields only (no cost values)', async () => {
    const owner = await ownerSession(t);
    const a = await newSku(t, { sku: 'PA-HISTORY', priceVnd: 41_000n, costVnd: 23_456n });
    const pid = a.variant.productId;
    // a new price must not overlap the fixture's open-ended rule: close it, then set the new one
    const now = t.clock.now();
    await t.prisma.priceRule.updateMany({
      where: { variantId: a.variant.id, validTo: null },
      data: { validTo: now },
    });
    await request(t.server)
      .post('/v1/admin/prices')
      .set('Authorization', owner.auth)
      .send({ variantId: a.variant.id, unitPriceVnd: 45_000, validFrom: now })
      .expect(201);
    await request(t.server)
      .post('/v1/admin/costs')
      .set('Authorization', owner.auth)
      .send({ variantId: a.variant.id, costVnd: 24_000, validFrom: new Date(now.getTime() + HOUR) })
      .expect(201);
    await upload(pid, owner.auth, jpg(555), 'h.jpg', 'image/jpeg').expect(201);

    const cs = await staffSession('SALES_CS');
    const res = await request(t.server)
      .get(`/v1/admin/products/${pid}/history?limit=50`)
      .set('Authorization', cs)
      .expect(200);
    const rows = res.body.data as {
      action: string;
      actor: string | null;
      target: { type: string; label: string };
      changes: { field: string; after: unknown }[];
    }[];
    const actions = rows.map((r) => r.action);
    expect(actions).toContain('price.set');
    expect(actions).toContain('product.media.added');
    expect(actions).not.toContain('cost.set');
    const price = rows.find((r) => r.action === 'price.set');
    expect(price?.target).toEqual({ type: 'variant', label: 'TEST-PA-HISTORY' });
    expect(price?.changes.find((c) => c.field === 'unitPriceVnd')?.after).toBe(45_000);
    expect(rows.find((r) => r.action === 'product.media.added')?.actor).toBeTruthy();
    // no cost or internal ids anywhere in the payload
    const blob = JSON.stringify(res.body);
    expect(blob).not.toContain('24000');
    expect(blob).not.toContain('23456');
    const keys = [...allKeys(res.body)].map((k) => k.toLowerCase());
    for (const banned of ['cost', 'costrule', 'actorid', 'iphash', 'requestid_']) {
      expect(keys.some((k) => k.includes(banned))).toBe(false);
    }
  });

  it('per-product sales exclude test/cancelled orders; cost needs cost:read', async () => {
    const owner = await ownerSession(t);
    const buyer = await newCustomer(t);
    const a = await newSku(t, { sku: 'PA-STATS', priceVnd: 10_000n, costVnd: 6_000n });
    const at = new Date(vnDayStart(t.clock.now()).getTime() + HOUR);
    const mk = (n: string, status: 'CONFIRMED' | 'CANCELLED', isTest: boolean, qty: number) =>
      t.prisma.order.create({
        data: {
          orderNumber: `PA-${n}`,
          userId: buyer.userId,
          status,
          paymentMethod: 'COD',
          contactSnapshot: {},
          shipAddressSnapshot: {},
          subtotalVnd: BigInt(qty) * 10_000n,
          totalVnd: BigInt(qty) * 10_000n,
          isTest,
          createdAt: at,
          items: {
            create: [
              {
                variantId: a.variant.id,
                skuSnap: 'S',
                nameSnap: 'S',
                packLabelSnap: 'S',
                qty,
                unitPriceVnd: 10_000n,
                lineTotalVnd: BigInt(qty) * 10_000n,
              },
            ],
          },
        },
      });
    await mk('1', 'CONFIRMED', false, 3);
    await mk('2', 'CONFIRMED', true, 50);
    await mk('3', 'CANCELLED', false, 50);

    const res = await request(t.server)
      .get(`/v1/admin/products/${a.variant.productId}/stats?days=7`)
      .set('Authorization', owner.auth)
      .expect(200);
    expect(res.body.data).toMatchObject({
      days: 7,
      quantity: 3,
      revenueVnd: 30_000,
      previousQuantity: 0,
      previousRevenueVnd: 0,
    });
    expect(
      (
        await request(t.server)
          .get(`/v1/admin/products/${a.variant.productId}/stats?days=40`)
          .set('Authorization', owner.auth)
      ).status,
    ).toBe(400);
    // catalogue-only staff cannot see sales numbers
    const wh = await staffSession('WAREHOUSE');
    expect(
      (
        await request(t.server)
          .get(`/v1/admin/products/${a.variant.productId}/stats`)
          .set('Authorization', wh)
      ).status,
    ).toBe(403);

    const cost = await request(t.server)
      .get(`/v1/admin/products/${a.variant.productId}/costs`)
      .set('Authorization', owner.auth)
      .expect(200);
    expect(cost.body.data).toContainEqual({ variantId: a.variant.id, costVnd: 6_000 });
    // only this product's SKUs, one current cost each
    const ids = cost.body.data.map((c: { variantId: string }) => c.variantId);
    expect(new Set(ids).size).toBe(ids.length);
    const acct = await staffSession('ACCOUNTANT');
    // an accountant holds cost:read but not catalog:read:all, so the product screen stays closed
    expect(
      (
        await request(t.server)
          .get(`/v1/admin/products/${a.variant.productId}/costs`)
          .set('Authorization', acct)
      ).status,
    ).toBe(403);
  });
});
