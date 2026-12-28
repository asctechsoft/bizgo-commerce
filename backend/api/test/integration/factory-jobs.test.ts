import request from 'supertest';
import { createTestApp, type TestApp } from '../helpers/app';
import {
  PW,
  allKeys,
  idemKey,
  newCustomer,
  newSku,
  ownerSession,
  place,
  quote,
  unlock,
  type Customer,
} from '../helpers/commerce';

/**
 * DP-017 / ADR-0034: partner factory jobs. Fixtures carry non-zero prices and costs on purpose, so a leaking
 * mapper would show up in the key scan below.
 */

let t: TestApp;
let owner: { auth: string; userId: string };
let whA: string;
let whB: string;
let factoryA: string;
let factoryB: string;
let fmA: { auth: string; userId: string };
let fsA: { auth: string; userId: string };
let fmB: { auth: string; userId: string };

const FORBIDDEN_KEY_PARTS = [
  'price',
  'cost',
  'margin',
  'discount',
  'total',
  'payment',
  'email',
  'amount',
  'vnd',
  'fee',
  'revenue',
  'subtotal',
];

async function factoryUser(identity: string, role: 'FACTORY_MANAGER' | 'FACTORY_STAFF') {
  const userId = await t.createUser({ identity, password: PW, roles: [role] });
  const l = await t.login(identity, PW, 'FACTORY');
  expect(l.status).toBe(200);
  return { auth: l.auth, userId };
}

beforeAll(async () => {
  t = await createTestApp();
  await unlock(t);
  owner = await ownerSession(t);

  // two warehouses: the default TEST one and a second one for mismatch checks
  await newSku(t, { sku: 'WH-SEED-A', stock: 1n }); // creates the default test warehouse
  whA = (await t.prisma.warehouse.findFirstOrThrow({ where: { code: 'TEST-WH' } })).id;
  whB = (
    await t.prisma.warehouse.create({ data: { code: 'TEST-B', name: 'TEST kho B', isTest: true } })
  ).id;

  const mk = async (code: string, warehouseId: string) =>
    (
      await request(t.server)
        .post('/v1/admin/factories')
        .set('Authorization', owner.auth)
        .send({ code, name: `Xưởng ${code}`, warehouseId })
        .expect(201)
    ).body.data.id as string;
  factoryA = await mk('fa', whA);
  factoryB = await mk('fb', whB);

  fmA = await factoryUser('fm-a@example.test', 'FACTORY_MANAGER');
  fsA = await factoryUser('fs-a@example.test', 'FACTORY_STAFF');
  fmB = await factoryUser('fm-b@example.test', 'FACTORY_MANAGER');
  for (const [f, u] of [
    [factoryA, fmA],
    [factoryA, fsA],
    [factoryB, fmB],
  ] as const) {
    await request(t.server)
      .put(`/v1/admin/factories/${f}/users/${u.userId}`)
      .set('Authorization', owner.auth)
      .expect(200);
  }
});
afterAll(async () => {
  await t.close();
});

let n = 0;
async function newOrder(opts: { confirm?: boolean; qty?: number } = {}) {
  const c = await newCustomer(t);
  const { variant } = await newSku(t, { sku: `FJ-${++n}`, stock: 20n });
  const q = (await quote(t, c, [{ variantId: variant.id, quantity: opts.qty ?? 2 }])).body.data;
  const o = await place(t, c, { quoteId: q.quoteId, version: q.version });
  expect(o.status).toBe(201);
  const id = o.body.data.id as string;
  if (opts.confirm !== false) expect((await admin(id, 'confirm')).status).toBe(200);
  return { c, id, variant };
}

const admin = (id: string, action: string, body: object = {}, who = owner) =>
  request(t.server)
    .post(`/v1/admin/orders/${id}/${action}`)
    .set('Authorization', who.auth)
    .set('Idempotency-Key', idemKey())
    .send(body);

const assign = (orderId: string, factoryId: string, key = idemKey()) =>
  request(t.server)
    .post(`/v1/admin/orders/${orderId}/assign-factory`)
    .set('Authorization', owner.auth)
    .set('Idempotency-Key', key)
    .send({ factoryId });

const fact = (who: { auth: string }, jobId: string, action: string, body: object = {}) =>
  request(t.server)
    .post(`/v1/factory/jobs/${jobId}/${action}`)
    .set('Authorization', who.auth)
    .set('Idempotency-Key', idemKey())
    .send(body);

const getJob = (who: { auth: string }, jobId: string) =>
  request(t.server).get(`/v1/factory/jobs/${jobId}`).set('Authorization', who.auth);

const orderStatus = async (id: string) =>
  (await t.prisma.order.findUniqueOrThrow({ where: { id } })).status;
const jobStatus = async (id: string) =>
  (await t.prisma.fulfillmentJob.findUniqueOrThrow({ where: { id } })).status;

async function assigned(opts: { qty?: number; factory?: string } = {}) {
  const o = await newOrder(opts);
  const r = await assign(o.id, opts.factory ?? factoryA);
  expect(r.status).toBe(201);
  return { ...o, jobId: r.body.data.id as string };
}

function expectNoMoneyOrContactKeys(envelope: unknown, customer?: Customer) {
  // the envelope's `meta` is pagination (page/limit/total of ROWS), not money: scan the payload
  const body = (envelope as { data?: unknown }).data ?? envelope;
  const keys = [...allKeys(body)].map((k) => k.toLowerCase());
  for (const part of FORBIDDEN_KEY_PARTS) {
    expect(
      keys.filter((k) => k.includes(part)),
      `key containing "${part}"`,
    ).toEqual([]);
  }
  const text = JSON.stringify(body);
  if (customer) expect(text).not.toContain(customer.identity);
}

describe('happy path: assign → accept → stock-confirm → pack → ready → staff ship', () => {
  it('works end to end, stock is dispatched exactly once and no money reaches the factory', async () => {
    const { c, id, variant, jobId } = await assigned({ qty: 3 });
    expect(await orderStatus(id)).toBe('CONFIRMED'); // assigning does not move the order

    // while the job is active, staff cannot do the factory's packing steps
    const staffPack = await admin(id, 'pack');
    expect(staffPack.status).toBe(409);

    const list = await request(t.server)
      .get('/v1/factory/jobs?open=true')
      .set('Authorization', fmA.auth)
      .expect(200);
    expect(list.body.data.map((j: { id: string }) => j.id)).toContain(jobId);
    expectNoMoneyOrContactKeys(list.body, c);

    let job = (await getJob(fmA, jobId).expect(200)).body.data;
    expect(job.status).toBe('QUEUED');
    expect(job.shipLabel).toBeNull(); // no receiver details before packing
    expect(job.actions.sort()).toEqual(['ACCEPT', 'REJECT']);
    expect(job.items[0]).toEqual(expect.objectContaining({ sku: variant.sku, quantity: 3 }));
    expectNoMoneyOrContactKeys(job, c);

    // reading as a factory STAFF user: no accept/reject offered
    expect((await getJob(fsA, jobId).expect(200)).body.data.actions).toEqual([]);

    expect((await fact(fmA, jobId, 'accept')).body.data.status).toBe('ACCEPTED');
    expect((await fact(fsA, jobId, 'stock-confirm')).body.data.status).toBe('STOCK_CONFIRMED');
    expect(await orderStatus(id)).toBe('CONFIRMED');
    expect((await fact(fsA, jobId, 'start-packing')).body.data.status).toBe('PACKING');
    expect(await orderStatus(id)).toBe('PACKING');

    job = (await getJob(fsA, jobId).expect(200)).body.data;
    expect(job.shipLabel).toEqual({
      receiverName: 'Nguyễn Văn A',
      phone: '0912345678',
      addressLines: expect.any(Array),
    });
    expect(job.shipLabel.addressLines.join(' ')).toContain('Hà Nội');
    expectNoMoneyOrContactKeys(job, c);

    expect((await fact(fsA, jobId, 'ready')).body.data.status).toBe('READY_FOR_HANDOVER');
    expect(await orderStatus(id)).toBe('READY_TO_SHIP');
    // the factory cannot hand over or ship: that is the staff SHIP action
    expect((await fact(fmA, jobId, 'ship')).status).toBe(404);

    const before = await t.prisma.stockMovement.count({
      where: { variantId: variant.id, type: 'DISPATCH' },
    });
    expect(before).toBe(0);
    const shipped = await admin(id, 'ship', { carrier: 'GHN', trackingCode: 'GHN999000' });
    expect(shipped.body.data.status).toBe('SHIPPED');
    expect(await jobStatus(jobId)).toBe('HANDED_OVER');
    expect(
      await t.prisma.stockMovement.count({ where: { variantId: variant.id, type: 'DISPATCH' } }),
    ).toBe(1);
    const bal = await t.prisma.inventoryBalance.findFirstOrThrow({
      where: { variantId: variant.id },
    });
    expect(bal.onHand).toBe(17n);
    expect(bal.reserved).toBe(0n);

    // history is kept, in order
    const events = await t.prisma.fulfillmentJobEvent.findMany({
      where: { jobId },
      orderBy: { occurredAt: 'asc' },
    });
    expect(events.map((e) => e.toStatus)).toEqual([
      'QUEUED',
      'ACCEPTED',
      'STOCK_CONFIRMED',
      'PACKING',
      'READY_FOR_HANDOVER',
      'HANDED_OVER',
    ]);
    // a finished job takes no more actions
    expect((await fact(fmA, jobId, 'accept')).status).toBe(409);
  });

  it('writes audit rows for assignment and job steps', async () => {
    const { jobId } = await assigned();
    await fact(fmA, jobId, 'accept').expect(200);
    const rows = await t.prisma.auditLog.findMany({
      where: { entityType: 'fulfillment_job', entityId: jobId },
      orderBy: { occurredAt: 'asc' },
    });
    expect(rows.map((r) => r.action)).toEqual([
      'fulfillment.job_assigned',
      'fulfillment.job_accept',
    ]);
  });

  it('replaying the same request does not repeat the step', async () => {
    const { jobId } = await assigned();
    const key = idemKey();
    const send = () =>
      request(t.server)
        .post(`/v1/factory/jobs/${jobId}/accept`)
        .set('Authorization', fmA.auth)
        .set('Idempotency-Key', key)
        .send({});
    const a = await send();
    const b = await send();
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(
      await t.prisma.fulfillmentJobEvent.count({ where: { jobId, toStatus: 'ACCEPTED' } }),
    ).toBe(1);
  });
});

describe('isolation and permissions', () => {
  it('a job of another factory is 404 for reads and actions, and absent from its list', async () => {
    const { jobId } = await assigned();
    expect((await getJob(fmB, jobId)).status).toBe(404);
    expect((await fact(fmB, jobId, 'accept')).status).toBe(404);
    const list = await request(t.server)
      .get('/v1/factory/jobs')
      .set('Authorization', fmB.auth)
      .expect(200);
    expect(list.body.data.map((j: { id: string }) => j.id)).not.toContain(jobId);
    expect(await jobStatus(jobId)).toBe('QUEUED');
  });

  it('only a factory manager accepts or rejects; staff do the rest', async () => {
    const { jobId } = await assigned();
    expect((await fact(fsA, jobId, 'accept')).status).toBe(403);
    expect((await fact(fsA, jobId, 'reject', { reasonCode: 'CAPACITY' })).status).toBe(403);
    expect(await jobStatus(jobId)).toBe('QUEUED');
    await fact(fmA, jobId, 'accept').expect(200);
    expect((await fact(fsA, jobId, 'stock-confirm')).status).toBe(200);
  });

  it('wrong realms and unassigned accounts are refused', async () => {
    const { id, jobId } = await assigned();
    const c = await newCustomer(t);
    for (const who of [c, owner]) {
      expect(
        (await request(t.server).get('/v1/factory/jobs').set('Authorization', who.auth)).status,
      ).toBe(401);
    }
    for (const path of ['/v1/admin/orders', `/v1/admin/orders/${id}`, '/v1/admin/factories']) {
      expect((await request(t.server).get(path).set('Authorization', fmA.auth)).status, path).toBe(
        401,
      );
    }
    expect(
      (
        await request(t.server)
          .post(`/v1/admin/orders/${id}/assign-factory`)
          .set('Authorization', fmA.auth)
          .set('Idempotency-Key', idemKey())
          .send({ factoryId: factoryA })
      ).status,
    ).toBe(401);
    // a factory account that nobody assigned to a factory sees nothing
    const lone = await factoryUser('lone-fm@example.test', 'FACTORY_MANAGER');
    const empty = await request(t.server).get('/v1/factory/jobs').set('Authorization', lone.auth);
    expect(empty.status).toBe(200);
    expect(empty.body.data).toEqual([]);
    expect((await getJob(lone, jobId)).status).toBe(404);
    expect((await fact(lone, jobId, 'accept')).status).toBe(404);
    const me = await request(t.server)
      .get('/v1/factory/me')
      .set('Authorization', lone.auth)
      .expect(200);
    expect(me.body.data.factory).toBeNull();
  });

  it('back-office roles without the assign permission cannot give or take work', async () => {
    const { id, jobId } = await assigned();
    await t.createUser({ identity: 'wh-fj@example.test', password: PW, roles: ['WAREHOUSE'] });
    const wh = await t.login('wh-fj@example.test', PW, 'ADMIN');
    expect(
      (
        await request(t.server)
          .post(`/v1/admin/orders/${id}/assign-factory`)
          .set('Authorization', wh.auth)
          .set('Idempotency-Key', idemKey())
          .send({ factoryId: factoryA })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(t.server)
          .post(`/v1/admin/fulfillment/jobs/${jobId}/withdraw`)
          .set('Authorization', wh.auth)
          .set('Idempotency-Key', idemKey())
          .send({})
      ).status,
    ).toBe(403);
  });

  it('only a factory-role account can be put to work for a factory', async () => {
    const cust = await newCustomer(t);
    const r = await request(t.server)
      .put(`/v1/admin/factories/${factoryA}/users/${cust.userId}`)
      .set('Authorization', owner.auth);
    expect(r.status).toBe(400);
  });
});

describe('assignment rules', () => {
  it('needs a CONFIRMED order, an active factory, the right warehouse and no other active job', async () => {
    const pending = await newOrder({ confirm: false });
    expect((await assign(pending.id, factoryA)).status).toBe(409);

    const o = await newOrder();
    // factory B packs from another warehouse than the one holding the goods
    expect((await assign(o.id, factoryB)).status).toBe(409);

    await request(t.server)
      .patch(`/v1/admin/factories/${factoryA}`)
      .set('Authorization', owner.auth)
      .send({ isActive: false })
      .expect(200);
    expect((await assign(o.id, factoryA)).status).toBe(409);
    await request(t.server)
      .patch(`/v1/admin/factories/${factoryA}`)
      .set('Authorization', owner.auth)
      .send({ isActive: true })
      .expect(200);

    expect((await assign(o.id, factoryA)).status).toBe(201);
    expect((await assign(o.id, factoryA)).status).toBe(409); // already has an active job
    expect(await t.prisma.fulfillmentJob.count({ where: { orderId: o.id } })).toBe(1);
  });

  it('two staff assigning at the same moment create one job', async () => {
    const o = await newOrder();
    const [a, b] = await Promise.all([assign(o.id, factoryA), assign(o.id, factoryA)]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect(await t.prisma.fulfillmentJob.count({ where: { orderId: o.id } })).toBe(1);
  });

  it('a rejected job frees the order for another assignment', async () => {
    const { id, jobId } = await assigned();
    expect((await fact(fmA, jobId, 'reject', { reasonCode: 'NOPE' })).status).toBe(400);
    expect((await fact(fmA, jobId, 'reject', {})).status).toBe(400);
    expect((await fact(fmA, jobId, 'reject', { reasonCode: 'OTHER' })).status).toBe(400); // note needed
    const rej = await fact(fmA, jobId, 'reject', { reasonCode: 'CAPACITY' });
    expect(rej.body.data.status).toBe('REJECTED');
    expect(await orderStatus(id)).toBe('CONFIRMED');
    expect((await fact(fmA, jobId, 'accept')).status).toBe(409);

    // the second job is for a factory that can pack from the same warehouse: put B on A's warehouse for this check
    await t.prisma.factory.update({ where: { id: factoryB }, data: { warehouseId: whA } });
    try {
      const again = await assign(id, factoryB);
      expect(again.status).toBe(201);
      expect(again.body.data.jobCode).toMatch(/-2$/);
    } finally {
      await t.prisma.factory.update({ where: { id: factoryB }, data: { warehouseId: whB } });
    }
  });
});

describe('shortage and staff decisions', () => {
  it('a blocked job waits for staff, who resume it or withdraw it', async () => {
    const { id, jobId } = await assigned();
    await fact(fmA, jobId, 'accept').expect(200);
    expect((await fact(fsA, jobId, 'block', { reasonCode: 'WHATEVER' })).status).toBe(400);
    const blocked = await fact(fsA, jobId, 'block', {
      reasonCode: 'SHORTAGE',
      note: 'Thiếu 1 gói',
    });
    expect(blocked.body.data.status).toBe('BLOCKED');
    expect((await fact(fsA, jobId, 'stock-confirm')).status).toBe(409); // stuck until staff decide
    expect((await getJob(fmA, jobId)).body.data.reason).toEqual({
      code: 'SHORTAGE',
      note: 'Thiếu 1 gói',
    });

    const resume = await request(t.server)
      .post(`/v1/admin/fulfillment/jobs/${jobId}/resume`)
      .set('Authorization', owner.auth)
      .set('Idempotency-Key', idemKey())
      .send({});
    expect(resume.body.data.status).toBe('ACCEPTED');
    await fact(fsA, jobId, 'stock-confirm').expect(200);

    const withdraw = await request(t.server)
      .post(`/v1/admin/fulfillment/jobs/${jobId}/withdraw`)
      .set('Authorization', owner.auth)
      .set('Idempotency-Key', idemKey())
      .send({});
    expect(withdraw.body.data.status).toBe('CANCELLED');
    expect(await orderStatus(id)).toBe('CONFIRMED');
    expect((await assign(id, factoryA)).status).toBe(201); // free again
  });

  it('staff cannot withdraw a job once packing started', async () => {
    const { jobId } = await assigned();
    await fact(fmA, jobId, 'accept').expect(200);
    await fact(fsA, jobId, 'stock-confirm').expect(200);
    await fact(fsA, jobId, 'start-packing').expect(200);
    const r = await request(t.server)
      .post(`/v1/admin/fulfillment/jobs/${jobId}/withdraw`)
      .set('Authorization', owner.auth)
      .set('Idempotency-Key', idemKey())
      .send({});
    expect(r.status).toBe(409);
  });

  it('stock-confirm fails when the goods are no longer held in the factory warehouse', async () => {
    const { id, jobId } = await assigned();
    await fact(fmA, jobId, 'accept').expect(200);
    await t.prisma.inventoryReservation.updateMany({
      where: { orderId: id },
      data: { warehouseId: whB },
    });
    const r = await fact(fsA, jobId, 'stock-confirm');
    expect(r.status).toBe(409);
    expect(r.body.error?.code ?? r.body.code).toBe('INSUFFICIENT_STOCK');
    await t.prisma.inventoryReservation.updateMany({
      where: { orderId: id },
      data: { warehouseId: whA },
    });
  });
});

describe('the order moving on takes the job with it', () => {
  it('cancelling the order cancels a queued job and the factory can no longer act on it', async () => {
    const { id, jobId } = await assigned();
    expect((await admin(id, 'cancel', { reason: 'STAFF_DECISION' })).status).toBe(200);
    expect(await jobStatus(jobId)).toBe('CANCELLED');
    expect(
      (await t.prisma.fulfillmentJob.findUniqueOrThrow({ where: { id: jobId } })).reasonCode,
    ).toBe('ORDER_CANCELLED');
    expect((await fact(fmA, jobId, 'accept')).status).toBe(409);
  });

  it('cancelling during packing cancels the job and releases the stock once', async () => {
    const { id, variant, jobId } = await assigned({ qty: 4 });
    await fact(fmA, jobId, 'accept').expect(200);
    await fact(fsA, jobId, 'stock-confirm').expect(200);
    await fact(fsA, jobId, 'start-packing').expect(200);
    expect((await admin(id, 'cancel', { reason: 'STAFF_DECISION' })).status).toBe(200);
    expect(await jobStatus(jobId)).toBe('CANCELLED');
    const bal = await t.prisma.inventoryBalance.findFirstOrThrow({
      where: { variantId: variant.id },
    });
    expect(bal.reserved).toBe(0n);
    expect(bal.onHand).toBe(20n);
  });

  it('putting the order on hold cancels the job so it must be assigned again', async () => {
    const { id, jobId } = await assigned();
    expect((await admin(id, 'hold')).status).toBe(200);
    expect(await jobStatus(jobId)).toBe('CANCELLED');
  });

  it('a customer cancel request freezes the factory until staff decide', async () => {
    const { c, id, jobId } = await assigned();
    await fact(fmA, jobId, 'accept').expect(200);
    const req = await request(t.server)
      .post(`/v1/me/orders/${id}/cancel`)
      .set('Authorization', c.auth)
      .set('Idempotency-Key', idemKey())
      .send({});
    expect(req.status).toBe(200);
    expect(await orderStatus(id)).toBe('CANCEL_REQUESTED');
    const view = (await getJob(fsA, jobId)).body.data;
    expect(view.frozen).toBe(true);
    expect(view.actions).toEqual([]);
    expect((await fact(fsA, jobId, 'stock-confirm')).status).toBe(409);

    expect((await admin(id, 'reject-cancel')).status).toBe(200);
    expect((await fact(fsA, jobId, 'stock-confirm')).status).toBe(200);
  });

  it('approving the customer cancel request cancels the job', async () => {
    const { c, id, jobId } = await assigned();
    await request(t.server)
      .post(`/v1/me/orders/${id}/cancel`)
      .set('Authorization', c.auth)
      .set('Idempotency-Key', idemKey())
      .send({})
      .expect(200);
    expect((await admin(id, 'cancel')).status).toBe(200);
    expect(await orderStatus(id)).toBe('CANCELLED');
    expect(await jobStatus(jobId)).toBe('CANCELLED');
  });
});

describe('concurrency', () => {
  it('two accepts of one job have one winner', async () => {
    const { jobId } = await assigned();
    const [a, b] = await Promise.all([fact(fmA, jobId, 'accept'), fact(fmA, jobId, 'accept')]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(
      await t.prisma.fulfillmentJobEvent.count({ where: { jobId, toStatus: 'ACCEPTED' } }),
    ).toBe(1);
  });

  it('cancel racing accept leaves the order and the job cancelled, never a live job on a dead order', async () => {
    for (let i = 0; i < 4; i++) {
      const { id, jobId } = await assigned();
      const results = await Promise.all([
        admin(id, 'cancel', { reason: 'STAFF_DECISION' }),
        fact(fmA, jobId, 'accept'),
      ]);
      expect(results[0].status).toBe(200);
      expect([200, 409]).toContain(results[1].status);
      expect(await orderStatus(id)).toBe('CANCELLED');
      expect(await jobStatus(jobId)).toBe('CANCELLED');
    }
  });

  it('start-packing racing a staff cancel ends consistent', async () => {
    const { id, jobId } = await assigned();
    await fact(fmA, jobId, 'accept').expect(200);
    await fact(fsA, jobId, 'stock-confirm').expect(200);
    const [a, b] = await Promise.all([
      fact(fsA, jobId, 'start-packing'),
      admin(id, 'cancel', { reason: 'STAFF_DECISION' }),
    ]);
    expect([200, 409]).toContain(a.status);
    expect([200, 409]).toContain(b.status);
    // whatever won, order and job agree
    const o = await orderStatus(id);
    const j = await jobStatus(jobId);
    if (o === 'CANCELLED') expect(j).toBe('CANCELLED');
    else expect(['PACKING']).toContain(o);
  });
});

describe('back-office reads', () => {
  it('lists factories with their users and the jobs of an order', async () => {
    const { id, jobId } = await assigned();
    const factories = await request(t.server)
      .get('/v1/admin/factories')
      .set('Authorization', owner.auth)
      .expect(200);
    const a = factories.body.data.find((f: { id: string }) => f.id === factoryA);
    expect(a.users.map((u: { userId: string }) => u.userId).sort()).toEqual(
      [fmA.userId, fsA.userId].sort(),
    );
    const jobs = await request(t.server)
      .get(`/v1/admin/orders/${id}/fulfillment`)
      .set('Authorization', owner.auth)
      .expect(200);
    expect(jobs.body.data[0]).toEqual(
      expect.objectContaining({ id: jobId, status: 'QUEUED', factoryName: 'Xưởng fa' }),
    );
  });

  it('a duplicate factory code is refused and removing a user takes their access away', async () => {
    const dup = await request(t.server)
      .post('/v1/admin/factories')
      .set('Authorization', owner.auth)
      .send({ code: 'FA', name: 'Trùng', warehouseId: whA });
    expect(dup.status).toBe(400);

    const u = await factoryUser('temp-fm@example.test', 'FACTORY_MANAGER');
    await request(t.server)
      .put(`/v1/admin/factories/${factoryA}/users/${u.userId}`)
      .set('Authorization', owner.auth)
      .expect(200);
    expect(
      (await request(t.server).get('/v1/factory/jobs').set('Authorization', u.auth)).status,
    ).toBe(200);
    await request(t.server)
      .delete(`/v1/admin/factories/${factoryA}/users/${u.userId}`)
      .set('Authorization', owner.auth)
      .expect(200);
    const after = await request(t.server).get('/v1/factory/jobs').set('Authorization', u.auth);
    expect(after.body.data).toEqual([]);
    expect(
      (await request(t.server).get('/v1/factory/me').set('Authorization', u.auth)).body.data
        .factory,
    ).toBeNull();
  });
});

describe('append-only history', () => {
  it('job events cannot be edited or deleted', async () => {
    const { jobId } = await assigned();
    await expect(
      t.prisma.fulfillmentJobEvent.updateMany({ where: { jobId }, data: { note: 'x' } }),
    ).rejects.toThrow();
    await expect(t.prisma.fulfillmentJobEvent.deleteMany({ where: { jobId } })).rejects.toThrow();
  });
});
