import request from 'supertest';
import { createTestApp, type TestApp } from '../helpers/app';
import { newCustomer, ownerSession, PW } from '../helpers/commerce';
import { SessionService } from '../../src/auth/session.service';

let t: TestApp;
let owner: { auth: string };
beforeAll(async () => {
  t = await createTestApp();
  owner = await ownerSession(t);
});
afterAll(async () => {
  await t.close();
});

const api = (method: 'get' | 'post' | 'patch', path: string, auth = owner.auth) =>
  request(t.server)[method](path).set('Authorization', auth);

describe('staff add categories and products', () => {
  let categoryId: string;

  it('creates a category: unique slug, appended order, audited, visible to staff', async () => {
    const res = await api('post', '/v1/admin/categories')
      .send({ name: '  Nguyên liệu   mới ' })
      .expect(201);
    expect(res.body.data).toMatchObject({
      displayName: 'Nguyên liệu mới',
      slug: 'nguyen-lieu-moi',
      status: 'ACTIVE',
      productCount: 0,
    });
    categoryId = res.body.data.id as string;
    const all = await api('get', '/v1/admin/categories').expect(200);
    const mine = all.body.data.find((c: { id: string }) => c.id === categoryId);
    const maxOther = Math.max(
      ...all.body.data
        .filter((c: { id: string }) => c.id !== categoryId)
        .map((c: { sortOrder: number }) => c.sortOrder),
    );
    expect(mine.sortOrder).toBeGreaterThan(maxOther);
    expect(await t.prisma.auditLog.count({ where: { action: 'category.created' } })).toBe(1);
  });

  it('rejects duplicate (case-insensitive) and too-short category names; slug collisions get a suffix', async () => {
    await api('post', '/v1/admin/categories').send({ name: 'NGUYÊN LIỆU MỚI' }).expect(400);
    await api('post', '/v1/admin/categories').send({ name: 'x' }).expect(400);
    const other = await api('post', '/v1/admin/categories')
      .send({ name: 'Nguyên liệu mới!' })
      .expect(201);
    expect(other.body.data.slug).toBe('nguyen-lieu-moi-2');
  });

  it('renames/hides a category; hidden category leaves the public list', async () => {
    await api('patch', `/v1/admin/categories/${categoryId}`)
      .send({ displayName: 'Nguyên liệu hot', status: 'PAUSED' })
      .expect(200);
    const pub = await request(t.server).get('/v1/categories').expect(200);
    expect(pub.body.data.map((c: { slug: string }) => c.slug)).not.toContain('nguyen-lieu-moi');
    await api('patch', `/v1/admin/categories/${categoryId}`).send({ status: 'ACTIVE' }).expect(200);
    const pub2 = await request(t.server).get('/v1/categories').expect(200);
    const row = pub2.body.data.find((c: { slug: string }) => c.slug === 'nguyen-lieu-moi');
    expect(row.name).toBe('Nguyên liệu hot'); // slug unchanged by rename
    await api('patch', '/v1/admin/categories/00000000-0000-4000-8000-000000000000')
      .send({ status: 'PAUSED' })
      .expect(404);
    await api('patch', `/v1/admin/categories/${categoryId}`).send({ status: 'DRAFT' }).expect(400);
  });

  it('creates a DRAFT product: not sellable, no variants, numbered from 1001, searchable by staff', async () => {
    const res = await api('post', '/v1/admin/products')
      .send({ categoryId, displayName: 'Bột thử nghiệm Alpha', displayNote: 'Hàng mới' })
      .expect(201);
    expect(res.body.data).toMatchObject({
      displayName: 'Bột thử nghiệm Alpha',
      status: 'DRAFT',
      slug: 'bot-thu-nghiem-alpha',
      sourceIndex: 1001,
      variantCount: 0,
      originType: 'UNVERIFIED',
    });
    const second = await api('post', '/v1/admin/products')
      .send({ categoryId, displayName: 'Bột thử nghiệm Alpha' })
      .expect(201);
    expect(second.body.data.slug).toBe('bot-thu-nghiem-alpha-2');
    expect(second.body.data.sourceIndex).toBe(1002);
    const found = await api('get', '/v1/admin/products?search=bot%20thu%20nghiem%20alpha').expect(
      200,
    );
    expect(found.body.data.length).toBeGreaterThanOrEqual(2);
    // browsable but never sellable until packaging + price pass the SKU gate
    const pdp = await request(t.server).get('/v1/products/bot-thu-nghiem-alpha').expect(200);
    expect(pdp.body.data).toMatchObject({ sellable: false, variants: [] });
    expect(await t.prisma.auditLog.count({ where: { action: 'product.created' } })).toBe(2);
  });

  it('refuses to activate a new product that has no sellable SKU', async () => {
    const list = await api('get', '/v1/admin/products?search=bot%20thu%20nghiem%20alpha').expect(
      200,
    );
    const id = list.body.data[0].id as string;
    await api('post', `/v1/admin/products/${id}/status`).send({ status: 'ACTIVE' }).expect(409);
  });

  it('validates product input', async () => {
    await api('post', '/v1/admin/products').send({ categoryId, displayName: 'a' }).expect(400);
    await api('post', '/v1/admin/products')
      .send({ categoryId: '00000000-0000-4000-8000-000000000000', displayName: 'Hợp lệ' })
      .expect(400);
  });

  it('needs catalog:write; customers are rejected by the admin realm', async () => {
    const userId = await t.createUser({
      identity: 'accountant-catalog@example.test',
      password: PW,
      roles: ['ACCOUNTANT'],
    });
    const tokens = await t.app
      .get(SessionService)
      .create(userId, 'ADMIN', { ipHash: null, uaHash: null }, { mfaVerifiedAt: t.clock.now() });
    const auth = `Bearer ${tokens.accessToken}`;
    await api('post', '/v1/admin/categories', auth).send({ name: 'Kế toán thêm' }).expect(403);
    await api('post', '/v1/admin/products', auth)
      .send({ categoryId, displayName: 'Kế toán thêm' })
      .expect(403);
    const c = await newCustomer(t);
    await api('post', '/v1/admin/products', c.auth)
      .send({ categoryId, displayName: 'Khách thêm' })
      .expect(401);
  });
});
