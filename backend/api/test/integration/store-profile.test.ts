import request from 'supertest';
import { createTestApp, type TestApp } from '../helpers/app';
import { PW, ownerSession } from '../helpers/commerce';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});

const ENDPOINT = '/v1/admin/settings/store';
const get = (auth: string) => request(t.server).get(ENDPOINT).set('Authorization', auth);
const put = (auth: string, body: unknown) =>
  request(t.server)
    .put(ENDPOINT)
    .set('Authorization', auth)
    .send(body as object);

describe('shop profile (settings:write, OWNER only)', () => {
  it('starts without invented contact data and keeps what the owner saves', async () => {
    const owner = await ownerSession(t);
    const first = await get(owner.auth).expect(200);
    expect(first.body.data).toEqual({
      name: 'BizGo',
      shortName: '',
      description: '',
      phone: '',
      email: '',
      address: '',
      website: '',
    });

    const body = {
      name: '  BizGo  ',
      shortName: 'BG',
      description: 'Nguyên liệu nấu chè',
      phone: '0900 000 000',
      email: 'Hello@Example.Test',
      address: 'Địa chỉ do chủ cửa hàng nhập',
      website: 'https://example.test',
    };
    const saved = await put(owner.auth, body).expect(200);
    expect(saved.body.data).toMatchObject({
      name: 'BizGo',
      shortName: 'BG',
      email: 'hello@example.test',
      phone: '0900 000 000',
    });
    const again = await get(owner.auth).expect(200);
    expect(again.body.data).toEqual(saved.body.data);

    // clearing an optional field is allowed
    const cleared = await put(owner.auth, { ...body, phone: '', website: '' }).expect(200);
    expect(cleared.body.data).toMatchObject({ phone: '', website: '' });
  });

  it('audits the changed field names only, never the contact values', async () => {
    const owner = await ownerSession(t);
    await put(owner.auth, { name: 'BizGo', email: 'secret-owner@example.test' }).expect(200);
    const rows = await t.prisma.auditLog.findMany({
      where: { action: 'settings.store_updated', actorId: owner.userId },
      orderBy: { id: 'desc' },
      take: 1,
    });
    expect(rows).toHaveLength(1);
    const text = JSON.stringify({ ...rows[0], id: undefined });
    expect(text).toContain('email');
    expect(text).not.toContain('secret-owner@example.test');
  });

  it('writes nothing and logs nothing when nothing changed', async () => {
    const owner = await ownerSession(t);
    await put(owner.auth, { name: 'BizGo' }).expect(200);
    const count = () => t.prisma.auditLog.count({ where: { action: 'settings.store_updated' } });
    const before = await count();
    await put(owner.auth, { name: 'BizGo' }).expect(200);
    expect(await count()).toBe(before);
  });

  it('rejects invalid values with 400 and changes nothing', async () => {
    const owner = await ownerSession(t);
    const base = { name: 'BizGo' };
    for (const bad of [
      { ...base, name: 'B' },
      { ...base, email: 'not-an-email' },
      { ...base, phone: 'abc' },
      { ...base, website: 'javascript:alert(1)' },
      { ...base, website: 'example.test' },
      { ...base, description: 'x'.repeat(201) },
      { ...base, address: 'x'.repeat(201) },
    ]) {
      const res = await put(owner.auth, bad);
      expect(res.status).toBe(400);
    }
    const now = await get(owner.auth).expect(200);
    expect(now.body.data.name).toBe('BizGo');
  });

  it('is closed to every other role and to visitors', async () => {
    for (const role of ['SALES_CS', 'ACCOUNTANT', 'WAREHOUSE'] as const) {
      const identity = `store-${role.toLowerCase()}-${Math.random().toString(36).slice(2, 6)}@example.test`;
      await t.createUser({ identity, password: PW, roles: [role] });
      const login = await t.login(identity, PW, 'ADMIN');
      const mfa = login.auth;
      expect([401, 403]).toContain((await get(mfa)).status);
      expect([401, 403]).toContain((await put(mfa, { name: 'Hacked' })).status);
    }
    await request(t.server).get(ENDPOINT).expect(401);
    await request(t.server).put(ENDPOINT).send({ name: 'Hacked' }).expect(401);
    const owner = await ownerSession(t);
    expect((await get(owner.auth)).body.data.name).toBe('BizGo');
  });
});
