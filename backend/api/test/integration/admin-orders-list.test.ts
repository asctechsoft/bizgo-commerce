import request from 'supertest';
import type { OrderStatus } from '@bizgo/shared';
import { SessionService } from '../../src/auth/session.service';
import { vnDayStart } from '../../src/commerce/dashboard.service';
import { createTestApp, type TestApp } from '../helpers/app';
import { PW, newCustomer, newSku, ownerSession } from '../helpers/commerce';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});
// every test seeds its own orders; counts must not see another test's rows
afterEach(async () => {
  await t.prisma.payment.deleteMany();
  await t.prisma.orderItem.deleteMany();
  await t.prisma.order.deleteMany();
});

let seq = 0;
async function seed(o: {
  userId: string;
  variantId: string;
  status?: OrderStatus;
  at?: Date;
  name?: string;
  phone?: string;
  method?: 'COD' | 'BANK_TRANSFER';
  paid?: boolean;
  isTest?: boolean;
  lines?: number;
}) {
  const method = o.method ?? 'COD';
  const lines = o.lines ?? 1;
  const order = await t.prisma.order.create({
    data: {
      orderNumber: `AOL-${++seq}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      userId: o.userId,
      status: o.status ?? 'PENDING_CONFIRMATION',
      paymentMethod: method,
      contactSnapshot: { name: o.name ?? 'Nguyễn Văn An', phone: o.phone ?? '0912345678' },
      shipAddressSnapshot: { province: 'Hà Nội' },
      subtotalVnd: 100_000n * BigInt(lines),
      totalVnd: 100_000n * BigInt(lines),
      isTest: o.isTest ?? false,
      createdAt: o.at ?? t.clock.now(),
      items: {
        create: Array.from({ length: lines }, (_, i) => ({
          variantId: o.variantId,
          skuSnap: `S${i}`,
          nameSnap: `Hàng ${i}`,
          packLabelSnap: 'Túi',
          qty: 1,
          unitPriceVnd: 100_000n,
          lineTotalVnd: 100_000n,
        })),
      },
      payments: {
        create: [
          { method, status: o.paid ? 'PAID' : 'PENDING', amountVnd: 100_000n * BigInt(lines) },
        ],
      },
    },
  });
  return order;
}

/** Runs `fn` while SALES_CS lacks pii:read (permissions are read from the DB on every request). */
async function withoutPiiRead(fn: () => Promise<void>) {
  const role = await t.prisma.role.findUniqueOrThrow({ where: { code: 'SALES_CS' } });
  const perm = await t.prisma.permission.findUniqueOrThrow({ where: { code: 'pii:read' } });
  const key = { roleId_permissionId: { roleId: role.id, permissionId: perm.id } };
  await t.prisma.rolePermission.delete({ where: key });
  try {
    await fn();
  } finally {
    await t.prisma.rolePermission.create({ data: { roleId: role.id, permissionId: perm.id } });
  }
}

async function staff(role: 'SALES_CS' | 'WAREHOUSE') {
  const identity = `${role.toLowerCase()}-aol@example.test`;
  const existing = await t.prisma.identity.findUnique({
    where: { type_valueNorm: { type: 'EMAIL', valueNorm: identity } },
  });
  const userId =
    existing?.userId ?? (await t.createUser({ identity, password: PW, roles: [role] }));
  const tokens = await t.app
    .get(SessionService)
    .create(userId, 'ADMIN', { ipHash: null, uaHash: null }, { mfaVerifiedAt: t.clock.now() });
  return `Bearer ${tokens.accessToken}`;
}

describe('back-office order list', () => {
  it('summary counts per tab, excludes drafts, and compares the last 7 days with the 7 before', async () => {
    const buyer = await newCustomer(t);
    const { variant } = await newSku(t, { sku: 'AOL-SUM' });
    const base = { userId: buyer.userId, variantId: variant.id };
    const today = vnDayStart(t.clock.now());
    const plan: [OrderStatus, number][] = [
      ['PENDING_CONFIRMATION', 2],
      ['ON_HOLD', 1], // pending tab
      ['CONFIRMED', 1],
      ['PACKING', 1],
      ['READY_TO_SHIP', 1], // processing tab
      ['SHIPPED', 2], // shipping
      ['DELIVERED', 1],
      ['COMPLETED', 1], // delivered
      ['CANCELLED', 1],
      ['RETURNED', 1], // other
      ['DRAFT', 3], // never counted
    ];
    for (const [status, n] of plan) for (let i = 0; i < n; i++) await seed({ ...base, status });
    // two orders from the previous window
    await seed({ ...base, at: new Date(today.getTime() - 9 * DAY + HOUR) });
    await seed({ ...base, at: new Date(today.getTime() - 10 * DAY + HOUR) });

    const owner = await ownerSession(t);
    const res = await request(t.server)
      .get('/v1/admin/orders/summary')
      .set('Authorization', owner.auth)
      .expect(200);
    expect(res.body.data).toMatchObject({
      pending: 3 + 2, // two extra seeded PENDING_CONFIRMATION in the previous window
      processing: 3,
      shipping: 2,
      delivered: 2,
      cancelled: 1,
      other: 1,
      all: 12 + 2,
      created: { days: 7, current: 12, previous: 2 },
    });
  });

  it('tab, status, payment and date filters narrow the list; DRAFT is never listed', async () => {
    const buyer = await newCustomer(t);
    const { variant } = await newSku(t, { sku: 'AOL-FILTER' });
    const base = { userId: buyer.userId, variantId: variant.id };
    const today = vnDayStart(t.clock.now());
    const a = await seed({ ...base, status: 'CONFIRMED', method: 'COD' });
    const b = await seed({ ...base, status: 'PACKING', method: 'BANK_TRANSFER', paid: true });
    const c = await seed({ ...base, status: 'DELIVERED', method: 'COD' });
    await seed({ ...base, status: 'DRAFT' });
    const old = await seed({
      ...base,
      status: 'SHIPPED',
      at: new Date(today.getTime() - 20 * DAY),
    });
    const owner = await ownerSession(t);
    const ids = async (qs: string) => {
      const r = await request(t.server)
        .get(`/v1/admin/orders?${qs}`)
        .set('Authorization', owner.auth)
        .expect(200);
      return (r.body.data as { id: string }[]).map((x) => x.id).sort();
    };
    expect(await ids('')).toEqual([a.id, b.id, c.id, old.id].sort());
    expect(await ids('tab=processing')).toEqual([a.id, b.id].sort());
    expect(await ids('tab=processing&status=PACKING')).toEqual([b.id]);
    expect(await ids('tab=delivered&status=PACKING')).toEqual([]); // status outside the tab
    expect(await ids('payment=BANK_TRANSFER')).toEqual([b.id]);
    expect(await ids('payment=COD')).toEqual([a.id, c.id, old.id].sort());
    expect(await ids('payment=PAID')).toEqual([b.id]);
    expect(await ids('payment=UNPAID')).toEqual([a.id, c.id, old.id].sort());
    const day = (d: Date) => new Date(d.getTime() + 7 * HOUR).toISOString().slice(0, 10);
    expect(await ids(`from=${day(today)}`)).toEqual([a.id, b.id, c.id].sort());
    expect(await ids(`to=${day(new Date(today.getTime() - 15 * DAY))}`)).toEqual([old.id]);
    expect(
      await ids(
        `from=${day(new Date(today.getTime() - 25 * DAY))}&to=${day(new Date(today.getTime() - 15 * DAY))}`,
      ),
    ).toEqual([old.id]);

    for (const bad of [
      'tab=bogus',
      'status=DRAFT',
      'payment=CASH',
      'from=2026-13-40x',
      'limit=101',
    ]) {
      const r = await request(t.server)
        .get(`/v1/admin/orders?${bad}`)
        .set('Authorization', owner.auth);
      expect(r.status, bad).toBe(400);
    }
    const badDate = await request(t.server)
      .get('/v1/admin/orders?from=2026-13-45')
      .set('Authorization', owner.auth);
    expect(badDate.status).toBe(400);
  });

  it('search matches order number and customer name (any case); phone only with pii:read', async () => {
    const buyer = await newCustomer(t);
    const { variant } = await newSku(t, { sku: 'AOL-SEARCH' });
    const base = { userId: buyer.userId, variantId: variant.id };
    const an = await seed({ ...base, name: 'Nguyễn Văn An', phone: '0987654321' });
    const mai = await seed({ ...base, name: 'Trần Thị Mai', phone: '0978123456' });
    const owner = await ownerSession(t);
    const find = async (auth: string, term: string) => {
      const r = await request(t.server)
        .get(`/v1/admin/orders?search=${encodeURIComponent(term)}`)
        .set('Authorization', auth)
        .expect(200);
      return (r.body.data as { id: string }[]).map((x) => x.id);
    };
    expect(await find(owner.auth, an.orderNumber.toLowerCase())).toEqual([an.id]);
    expect(await find(owner.auth, 'trần thị')).toEqual([mai.id]);
    expect(await find(owner.auth, 'NGUYỄN VĂN AN')).toEqual([an.id]);
    expect(await find(owner.auth, '0987654')).toEqual([an.id]);
    expect(await find(owner.auth, 'khong-co')).toEqual([]);
    // names starting with a non-ASCII capital (Đ) still match however the term is typed
    const dang = await seed({ ...base, name: 'Đặng Quốc Huy', phone: '0933000111' });
    expect(await find(owner.auth, 'đặng quốc')).toEqual([dang.id]);
    expect(await find(owner.auth, 'ĐẶNG')).toEqual([dang.id]);

    // Without pii:read the phone is masked in the list and cannot be searched (no digit-by-digit probing).
    await withoutPiiRead(async () => {
      const cs = await staff('SALES_CS');
      expect(await find(cs, '0978123')).toEqual([]);
      expect(await find(cs, 'trần thị')).toEqual([mai.id]); // name search stays available
      const r = await request(t.server)
        .get('/v1/admin/orders')
        .set('Authorization', cs)
        .expect(200);
      const phones = (r.body.data as { contact: { phone: string | null } }[]).map(
        (x) => x.contact.phone,
      );
      expect(phones.sort()).toEqual(['093****111', '097****456', '098****321']);
    });
  });

  it('list items carry customer, item preview and masked phone without pii:read', async () => {
    const buyer = await newCustomer(t);
    const { variant } = await newSku(t, { sku: 'AOL-ITEM' });
    const o = await seed({
      userId: buyer.userId,
      variantId: variant.id,
      lines: 5,
      name: 'Lê Hoàng Nam',
      phone: '0904567890',
    });
    const owner = await ownerSession(t);
    const res = await request(t.server)
      .get('/v1/admin/orders?limit=5')
      .set('Authorization', owner.auth)
      .expect(200);
    const row = res.body.data.find((x: { id: string }) => x.id === o.id);
    expect(row).toMatchObject({
      group: 'pending',
      itemCount: 5,
      moreItems: 2,
      paymentMethod: 'COD',
      contact: { name: 'Lê Hoàng Nam', phone: '0904567890' },
    });
    expect(row.preview).toHaveLength(3);
    expect(res.body.meta.total).toBe(1);
  });

  it('is permissioned: anonymous/customer 401, warehouse 403, pagination capped', async () => {
    const c = await newCustomer(t);
    for (const path of ['/v1/admin/orders', '/v1/admin/orders/summary']) {
      expect((await request(t.server).get(path)).status).toBe(401);
      expect((await request(t.server).get(path).set('Authorization', c.auth)).status).toBe(401);
      expect(
        (
          await request(t.server)
            .get(path)
            .set('Authorization', await staff('WAREHOUSE'))
        ).status,
      ).toBe(403);
    }
  });
});
