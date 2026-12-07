import request from 'supertest';
import { SessionService } from '../../src/auth/session.service';
import { maskEmail, maskPhone } from '../../src/admin/customers.service';
import { createTestApp, type TestApp } from '../helpers/app';
import { PW, allKeys, newCustomer, newSku, ownerSession } from '../helpers/commerce';

const DAY = 86_400_000;

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});

let seq = 0;
async function account(opts: {
  name: string;
  ageDays: number;
  roles?: ('CUSTOMER' | 'WHOLESALE_CUSTOMER' | 'SALES_CS')[];
  status?: 'ACTIVE' | 'PENDING_VERIFICATION' | 'SUSPENDED';
}) {
  const userId = await t.createUser({
    identity: `seg${++seq}-${Date.now()}@example.test`,
    password: PW,
    roles: opts.roles ?? ['CUSTOMER'],
    displayName: opts.name,
  });
  await t.prisma.user.update({
    where: { id: userId },
    data: {
      createdAt: new Date(t.clock.now().getTime() - opts.ageDays * DAY),
      ...(opts.status ? { status: opts.status } : {}),
    },
  });
  return userId;
}

let orderSeq = 0;
async function order(
  userId: string,
  variantId: string,
  o: {
    status?: 'CONFIRMED' | 'CANCELLED' | 'DRAFT' | 'DELIVERED';
    isTest?: boolean;
    total: bigint;
  },
) {
  return t.prisma.order.create({
    data: {
      orderNumber: `SEG-${++orderSeq}`,
      userId,
      status: o.status ?? 'CONFIRMED',
      paymentMethod: 'COD',
      contactSnapshot: {},
      shipAddressSnapshot: {},
      subtotalVnd: o.total,
      totalVnd: o.total,
      isTest: o.isTest ?? false,
      items: {
        create: [
          {
            variantId,
            skuSnap: 'SNAP',
            nameSnap: 'SNAP',
            packLabelSnap: 'SNAP',
            qty: 1,
            unitPriceVnd: o.total,
            lineTotalVnd: o.total,
          },
        ],
      },
    },
  });
}

const get = (auth: string, path: string) =>
  request(t.server).get(`/v1/admin/customers${path}`).set('Authorization', auth);

describe('back-office customers', () => {
  it('splits registered customers by purchase status and account age; excludes staff and unverified', async () => {
    const owner = await ownerSession(t);
    const { variant } = await newSku(t, { sku: 'SEG-SKU' });
    const before = (await get(owner.auth, '/summary').expect(200)).body.data;

    const loyal = await account({ name: 'Segx Lâu Mua', ageDays: 40 });
    const fresh = await account({ name: 'Segx Mới Chưa Mua', ageDays: 3 });
    const noSale = await account({ name: 'Segx Lâu Chưa Mua', ageDays: 45 });
    const wholesale = await account({
      name: 'Segx Sỉ Mới Mua',
      ageDays: 5,
      roles: ['WHOLESALE_CUSTOMER'],
    });
    await account({ name: 'Segx Nhân Viên', ageDays: 50, roles: ['SALES_CS'] });
    await account({ name: 'Segx Chưa Xác Minh', ageDays: 2, status: 'PENDING_VERIFICATION' });

    await order(loyal, variant.id, { total: 100_000n });
    await order(loyal, variant.id, { total: 50_000n, status: 'DELIVERED' });
    // never counted as a purchase
    await order(loyal, variant.id, { total: 900_000n, status: 'CANCELLED' });
    await order(loyal, variant.id, { total: 900_000n, isTest: true });
    await order(noSale, variant.id, { total: 700_000n, status: 'CANCELLED' });
    await order(noSale, variant.id, { total: 700_000n, status: 'DRAFT' });
    await order(wholesale, variant.id, { total: 2_000_000n });

    const after = (await get(owner.auth, '/summary').expect(200)).body.data;
    expect(after.total - before.total).toBe(4);
    expect(after.purchased - before.purchased).toBe(2); // loyal, wholesale
    expect(after.notPurchased - before.notPurchased).toBe(2); // fresh, noSale
    expect(after.newCustomers - before.newCustomers).toBe(2); // fresh, wholesale
    expect(after.established - before.established).toBe(2); // loyal, noSale
    expect(after.wholesale - before.wholesale).toBe(1);
    expect(after.newDays).toBe(30);

    const names = async (q: string) =>
      (
        (await get(owner.auth, `?search=Segx&limit=100${q}`).expect(200)).body.data as {
          displayName: string;
        }[]
      )
        .map((c) => c.displayName)
        .sort();

    expect(await names('')).toEqual(
      ['Segx Lâu Chưa Mua', 'Segx Lâu Mua', 'Segx Mới Chưa Mua', 'Segx Sỉ Mới Mua'].sort(),
    );
    expect(await names('&tab=purchased')).toEqual(['Segx Lâu Mua', 'Segx Sỉ Mới Mua'].sort());
    expect(await names('&tab=not_purchased')).toEqual(
      ['Segx Lâu Chưa Mua', 'Segx Mới Chưa Mua'].sort(),
    );
    expect(await names('&tab=new')).toEqual(['Segx Mới Chưa Mua', 'Segx Sỉ Mới Mua'].sort());
    expect(await names('&tab=established')).toEqual(['Segx Lâu Chưa Mua', 'Segx Lâu Mua'].sort());
    expect(await names('&type=WHOLESALE')).toEqual(['Segx Sỉ Mới Mua']);
    expect(await names('&type=RETAIL')).toHaveLength(3);

    const rows = (await get(owner.auth, '?search=Segx&limit=100').expect(200)).body.data as {
      id: string;
      displayName: string;
      orderCount: number;
      totalSpentVnd: number;
      purchased: boolean;
      isNew: boolean;
      customerType: string;
    }[];
    const by = (n: string) => rows.find((r) => r.displayName === n)!;
    expect(by('Segx Lâu Mua')).toMatchObject({
      orderCount: 2,
      totalSpentVnd: 150_000,
      purchased: true,
      isNew: false,
      customerType: 'RETAIL',
    });
    expect(by('Segx Lâu Chưa Mua')).toMatchObject({
      orderCount: 0,
      totalSpentVnd: 0,
      purchased: false,
      isNew: false,
    });
    expect(by('Segx Mới Chưa Mua')).toMatchObject({ purchased: false, isNew: true });
    expect(by('Segx Sỉ Mới Mua')).toMatchObject({
      orderCount: 1,
      totalSpentVnd: 2_000_000,
      isNew: true,
      customerType: 'WHOLESALE',
    });

    // pagination metadata
    const paged = await get(owner.auth, '?search=Segx&limit=2&page=2').expect(200);
    expect(paged.body.data).toHaveLength(2);
    expect(paged.body.meta.total).toBe(4);

    // detail: latest orders of every status (cancelled/test flagged), nothing money-internal
    const detail = await get(owner.auth, `/${loyal}`).expect(200);
    expect(detail.body.data.recentOrders).toHaveLength(4);
    expect(detail.body.data.recentOrders.some((o: { isTest: boolean }) => o.isTest)).toBe(true);
    const keys = [...allKeys(detail.body)].map((k) => k.toLowerCase());
    for (const banned of ['cost', 'margin', 'supplier', 'password', 'hash']) {
      expect(keys.some((k) => k.includes(banned))).toBe(false);
    }

    void fresh;
  });

  it('detail: unknown id and staff accounts are 404; bad tab is a validation error', async () => {
    const owner = await ownerSession(t);
    const staff = await account({ name: 'Segy Staff', ageDays: 9, roles: ['SALES_CS'] });
    await get(owner.auth, `/${staff}`).expect(404);
    await get(owner.auth, '/00000000-0000-4000-8000-000000000000').expect(404);
    await get(owner.auth, '?tab=bogus').expect(400);
  });

  it('needs order:read:all and an admin session', async () => {
    const customer = await newCustomer(t);
    await get(customer.auth, '').expect(401); // customer realm token on an admin route

    const wh = await t.createUser({
      identity: `wh-${Date.now()}@example.test`,
      password: PW,
      roles: ['WAREHOUSE'],
    });
    const tokens = await t.app
      .get(SessionService)
      .create(wh, 'ADMIN', { ipHash: null, uaHash: null }, { mfaVerifiedAt: t.clock.now() });
    await get(`Bearer ${tokens.accessToken}`, '').expect(403);
    await get(`Bearer ${tokens.accessToken}`, '/summary').expect(403);
  });

  it('contact details are masked helpers (used when the caller lacks pii:read)', () => {
    expect(maskEmail('nguyenvana@example.com')).toBe('ng***@example.com');
    expect(maskPhone('0903123456')).toBe('090****456');
    expect(maskPhone('12345')).toBe('****');
    expect(maskEmail('weird')).toBe('***');
  });
});
