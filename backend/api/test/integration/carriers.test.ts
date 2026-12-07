import request from 'supertest';
import { SessionService } from '../../src/auth/session.service';
import { createTestApp, type TestApp } from '../helpers/app';
import {
  idemKey,
  newCustomer,
  newSku,
  ownerSession,
  PW,
  place,
  quote,
  unlock,
  type Customer,
} from '../helpers/commerce';

let t: TestApp;
let owner: { auth: string };
let customer: Customer;
beforeAll(async () => {
  t = await createTestApp();
  await unlock(t);
  owner = await ownerSession(t);
  customer = await newCustomer(t);
});
afterAll(async () => {
  await t.close();
});

const api = (method: 'get' | 'post' | 'patch', path: string, auth = owner.auth) =>
  request(t.server)[method](path).set('Authorization', auth);

async function readyOrder(sku: string): Promise<string> {
  const { variant } = await newSku(t, { sku, stock: 20n });
  const q = (await quote(t, customer, [{ variantId: variant.id, quantity: 1 }])).body.data;
  const o = await place(t, customer, { quoteId: q.quoteId, version: q.version });
  expect(o.status).toBe(201);
  const id = o.body.data.id as string;
  for (const step of ['confirm', 'pack', 'ready']) {
    await request(t.server)
      .post(`/v1/admin/orders/${id}/${step}`)
      .set('Authorization', owner.auth)
      .set('Idempotency-Key', idemKey())
      .send({})
      .expect(200);
  }
  return id;
}
const ship = (id: string, body: object) =>
  request(t.server)
    .post(`/v1/admin/orders/${id}/ship`)
    .set('Authorization', owner.auth)
    .set('Idempotency-Key', idemKey())
    .send(body);

describe('shipping carriers (owner-configured, never seeded)', () => {
  it('starts empty: BizGo does not invent carriers', async () => {
    const res = await api('get', '/v1/admin/carriers').expect(200);
    expect(res.body.data).toEqual([]);
  });

  it('without any carrier configured, shipping still accepts a typed carrier name', async () => {
    const id = await readyOrder('CAR-FREE');
    const r = await ship(id, { carrier: 'Xe khách A', trackingCode: 'FREE123' });
    expect(r.status).toBe(200);
  });

  it('creates, lists, de-duplicates by name ignoring case/spacing, and audits', async () => {
    const created = await api('post', '/v1/admin/carriers')
      .send({ name: '  Giao  Hàng Nhanh ', phone: '0900000000', note: 'Lấy hàng 16h' })
      .expect(201);
    expect(created.body.data).toMatchObject({
      name: 'Giao Hàng Nhanh',
      phone: '0900000000',
      note: 'Lấy hàng 16h',
      isActive: true,
      shipmentCount: 0,
    });
    const dup = await api('post', '/v1/admin/carriers').send({ name: 'giao hàng nhanh' });
    expect(dup.status).toBe(400);
    const list = await api('get', '/v1/admin/carriers').expect(200);
    expect(list.body.data).toHaveLength(1);
    const audit = await t.prisma.auditLog.findFirst({ where: { action: 'carrier.created' } });
    expect(audit?.entityId).toBe(created.body.data.id);
  });

  it('once a carrier is active, shipping must use the list; the shipment keeps a name snapshot', async () => {
    const list = await api('get', '/v1/admin/carriers?activeOnly=true').expect(200);
    const carrier = list.body.data[0] as { id: string };

    const typed = await ship(await readyOrder('CAR-TYPED'), {
      carrier: 'Ai đó',
      trackingCode: 'TYPED1',
    });
    expect(typed.status).toBe(400);

    const id = await readyOrder('CAR-LISTED');
    const ok = await ship(id, { carrierId: carrier.id, trackingCode: 'GHN-LIST-1' });
    expect(ok.status).toBe(200);
    const sh = await t.prisma.shipment.findFirstOrThrow({ where: { orderId: id } });
    expect(sh).toMatchObject({ carrier: 'Giao Hàng Nhanh', carrierId: carrier.id });

    // renaming later does not rewrite history
    await api('patch', `/v1/admin/carriers/${carrier.id}`)
      .send({ name: 'GHN Express' })
      .expect(200);
    const again = await t.prisma.shipment.findFirstOrThrow({ where: { orderId: id } });
    expect(again.carrier).toBe('Giao Hàng Nhanh');
    const after = await api('get', '/v1/admin/carriers').expect(200);
    expect(after.body.data[0]).toMatchObject({ name: 'GHN Express', shipmentCount: 1 });
  });

  it('a deactivated carrier is hidden from the picker and rejected on ship; can be re-enabled', async () => {
    const created = await api('post', '/v1/admin/carriers').send({ name: 'Nhà xe B' }).expect(201);
    const cid = created.body.data.id as string;
    await api('patch', `/v1/admin/carriers/${cid}`).send({ isActive: false }).expect(200);
    const active = await api('get', '/v1/admin/carriers?activeOnly=true').expect(200);
    expect(active.body.data.map((c: { id: string }) => c.id)).not.toContain(cid);
    const all = await api('get', '/v1/admin/carriers').expect(200);
    expect(all.body.data.map((c: { id: string }) => c.id)).toContain(cid);

    const r = await ship(await readyOrder('CAR-OFF'), { carrierId: cid, trackingCode: 'OFF1' });
    expect(r.status).toBe(400);

    await api('patch', `/v1/admin/carriers/${cid}`).send({ isActive: true }).expect(200);
    const ok = await ship(await readyOrder('CAR-ON'), { carrierId: cid, trackingCode: 'ON1' });
    expect(ok.status).toBe(200);
  });

  it('roles without shipment:manage can read the list but not change it', async () => {
    const userId = await t.createUser({
      identity: 'accountant-carriers@example.test',
      password: PW,
      roles: ['ACCOUNTANT'],
    });
    const tokens = await t.app
      .get(SessionService)
      .create(userId, 'ADMIN', { ipHash: null, uaHash: null }, { mfaVerifiedAt: t.clock.now() });
    const auth = `Bearer ${tokens.accessToken}`;
    await api('get', '/v1/admin/carriers', auth).expect(200);
    await api('post', '/v1/admin/carriers', auth).send({ name: 'Kế toán thêm' }).expect(403);
    const any = (await api('get', '/v1/admin/carriers')).body.data[0] as { id: string };
    await api('patch', `/v1/admin/carriers/${any.id}`, auth).send({ isActive: false }).expect(403);
  });

  it('validates input and unknown ids', async () => {
    await api('post', '/v1/admin/carriers').send({ name: 'x' }).expect(400);
    await api('patch', '/v1/admin/carriers/00000000-0000-4000-8000-000000000000')
      .send({ name: 'Zed' })
      .expect(404);
  });

  it('customer sessions are rejected by the admin realm (read and write)', async () => {
    await request(t.server)
      .get('/v1/admin/carriers')
      .set('Authorization', customer.auth)
      .expect(401);
    await request(t.server)
      .post('/v1/admin/carriers')
      .set('Authorization', customer.auth)
      .send({ name: 'Hack' })
      .expect(401);
  });
});
