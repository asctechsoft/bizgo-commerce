import request from 'supertest';
import { createTestApp, type TestApp } from '../helpers/app';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});

const PW = 'Correct-Horse-Battery-9';
let seq = 0;

async function customer() {
  const identity = `diachi${++seq}@example.test`;
  await t.createUser({ identity, password: PW, roles: ['CUSTOMER'] });
  const login = await t.login(identity, PW);
  return login.auth;
}

const BASE = {
  receiverName: 'Bạch Hà',
  phone: '0987654321',
  province: 'Hà Nội',
  district: 'Quận Thanh Xuân',
  ward: 'Phường Thanh Xuân Trung',
  detail: '128 Nguyễn Trãi',
};

const post = (auth: string, body: Record<string, unknown>) =>
  request(t.server).post('/v1/me/addresses').set('Authorization', auth).send(body);
const patch = (auth: string, id: string, body: Record<string, unknown>) =>
  request(t.server).patch(`/v1/me/addresses/${id}`).set('Authorization', auth).send(body);
const list = async (auth: string) =>
  (await request(t.server).get('/v1/me/addresses').set('Authorization', auth).expect(200)).body
    .data as Array<Record<string, unknown>>;

describe('customer addresses', () => {
  it('stores the extra details and the map pin, and returns them', async () => {
    const auth = await customer();
    const res = await post(auth, {
      ...BASE,
      label: 'Nhà riêng',
      building: 'Royal City, Tòa R6, Căn hộ 1205',
      deliveryNote: 'Giao giờ hành chính, gọi trước khi giao',
      allowCall: false,
      latitude: 20.99924,
      longitude: 105.80981,
    }).expect(201);
    expect(res.body.data).toMatchObject({
      label: 'Nhà riêng',
      building: 'Royal City, Tòa R6, Căn hộ 1205',
      deliveryNote: 'Giao giờ hành chính, gọi trước khi giao',
      allowCall: false,
      latitude: 20.99924,
      longitude: 105.80981,
      isDefault: true,
    });
  });

  it('keeps old clients working: no extras means no pin and calls allowed', async () => {
    const auth = await customer();
    const res = await post(auth, BASE).expect(201);
    expect(res.body.data).toMatchObject({
      label: null,
      building: null,
      deliveryNote: null,
      allowCall: true,
      latitude: null,
      longitude: null,
    });
  });

  it('rejects a half pin and a pin outside Vietnam', async () => {
    const auth = await customer();
    const half = await post(auth, { ...BASE, latitude: 21.0 }).expect(400);
    expect(half.body.code).toBe('VALIDATION_ERROR');
    const london = await post(auth, { ...BASE, latitude: 51.5, longitude: -0.12 }).expect(400);
    expect(london.body.code).toBe('VALIDATION_ERROR');
    await post(auth, { ...BASE, latitude: 120, longitude: 105 }).expect(400);
    expect(await list(auth)).toHaveLength(0);
  });

  it('first address is the default; choosing another makes exactly one default', async () => {
    const auth = await customer();
    const a = (await post(auth, { ...BASE, label: 'A' }).expect(201)).body.data;
    const b = (await post(auth, { ...BASE, label: 'B' }).expect(201)).body.data;
    expect([a.isDefault, b.isDefault]).toEqual([true, false]);
    await patch(auth, b.id, { isDefault: true }).expect(200);
    const rows = await list(auth);
    expect(rows.filter((r) => r.isDefault)).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: b.id, isDefault: true });
  });

  it('the default cannot be switched off, only replaced', async () => {
    const auth = await customer();
    const a = (await post(auth, BASE).expect(201)).body.data;
    await patch(auth, a.id, { isDefault: false }).expect(200);
    expect((await list(auth))[0]).toMatchObject({ id: a.id, isDefault: true });
  });

  it('edits fields, clears optional text and moves or removes the pin', async () => {
    const auth = await customer();
    const a = (
      await post(auth, {
        ...BASE,
        label: 'Cũ',
        deliveryNote: 'ghi chú',
        latitude: 21,
        longitude: 105.8,
      }).expect(201)
    ).body.data;
    const res = await patch(auth, a.id, {
      label: '',
      deliveryNote: null,
      detail: '130 Nguyễn Trãi',
      latitude: null,
      longitude: null,
    }).expect(200);
    expect(res.body.data).toMatchObject({
      label: null,
      deliveryNote: null,
      detail: '130 Nguyễn Trãi',
      latitude: null,
      longitude: null,
    });
  });

  it("never lets one customer read, edit or delete another's address (NOT_FOUND)", async () => {
    const mine = await customer();
    const theirs = await customer();
    const a = (await post(mine, BASE).expect(201)).body.data;
    expect(await list(theirs)).toHaveLength(0);
    expect((await patch(theirs, a.id, { detail: 'hack' }).expect(404)).body.code).toBe('NOT_FOUND');
    await request(t.server)
      .delete(`/v1/me/addresses/${a.id}`)
      .set('Authorization', theirs)
      .expect(404);
    expect((await list(mine))[0]).toMatchObject({ detail: BASE.detail });
  });

  it('deleting the default promotes the most recent remaining address', async () => {
    const auth = await customer();
    const a = (await post(auth, { ...BASE, label: 'A' }).expect(201)).body.data;
    await post(auth, { ...BASE, label: 'B' }).expect(201);
    await request(t.server)
      .delete(`/v1/me/addresses/${a.id}`)
      .set('Authorization', auth)
      .expect(200);
    const rows = await list(auth);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ label: 'B', isDefault: true });
  });

  it('persists the pin as exact decimals and keeps calls allowed by default', async () => {
    const auth = await customer();
    const a = (
      await post(auth, {
        ...BASE,
        building: 'Tòa R6',
        deliveryNote: 'Gọi trước',
        latitude: 21,
        longitude: 105.8,
      }).expect(201)
    ).body.data;
    const row = await t.prisma.address.findUniqueOrThrow({ where: { id: a.id } });
    expect(row.latitude?.toNumber()).toBe(21);
    expect(row.allowCall).toBe(true);
  });
});
