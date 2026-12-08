import request from 'supertest';
import { createTestApp, type TestApp } from '../helpers/app';
import { ownerSession } from '../helpers/commerce';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});

const NEW_PW = 'Fresh-Staff-Pass-7788';
let seq = 0;
const email = () => `nhanvien-${++seq}-${Math.random().toString(36).slice(2, 6)}@example.test`;

/** Owner creates a staff account; returns the one-time password the owner would hand over. */
async function createStaff(
  roleCode: string,
  displayName = 'Nhân viên thử',
): Promise<{ id: string; email: string; temp: string; owner: { auth: string; userId: string } }> {
  const owner = await ownerSession(t);
  const addr = email();
  const res = await request(t.server)
    .post('/v1/admin/users')
    .set('Authorization', owner.auth)
    .send({ email: addr, displayName, roleCode })
    .expect(201);
  return {
    id: res.body.data.user.id as string,
    email: addr,
    temp: res.body.data.temporaryPassword as string,
    owner,
  };
}

describe('create staff with a temporary password', () => {
  it('returns the temporary password once, stores only a hash, audits without it', async () => {
    const s = await createStaff('SALES_CS', 'Chăm sóc khách');
    expect(s.temp).toMatch(/^[A-Za-z0-9]{16}$/);

    const list = await request(t.server)
      .get('/v1/admin/users')
      .set('Authorization', s.owner.auth)
      .expect(200);
    const row = (list.body.data as Array<Record<string, unknown>>).find((u) => u.id === s.id);
    expect(row).toMatchObject({
      email: s.email,
      role: 'SALES_CS',
      status: 'ACTIVE',
      mustChangePassword: true,
      mfaEnrolled: false,
    });
    expect(JSON.stringify(list.body)).not.toContain(s.temp);

    const cred = await t.prisma.passwordCredential.findUniqueOrThrow({ where: { userId: s.id } });
    expect(cred.hash).toMatch(/^\$argon2id\$/);
    expect(cred.hash).not.toContain(s.temp);

    const audits = await t.prisma.auditLog.findMany({ where: { entityId: s.id } });
    expect(audits.map((a) => a.action)).toContain('staff.created');
    expect(
      JSON.stringify(audits, (_, v) => (typeof v === 'bigint' ? v.toString() : v)),
    ).not.toContain(s.temp);
  });

  it('rejects duplicates, customer roles and malformed input', async () => {
    const s = await createStaff('WAREHOUSE');
    const owner = s.owner;
    const dup = await request(t.server)
      .post('/v1/admin/users')
      .set('Authorization', owner.auth)
      .send({ email: s.email, displayName: 'Trùng', roleCode: 'WAREHOUSE' });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('EMAIL_OR_PHONE_TAKEN');

    for (const bad of [
      { email: email(), displayName: 'Khách', roleCode: 'CUSTOMER' },
      { email: 'not-an-email', displayName: 'Sai email', roleCode: 'WAREHOUSE' },
      { email: email(), displayName: 'A', roleCode: 'WAREHOUSE' },
      { email: email(), displayName: 'Vai trò lạ', roleCode: 'GOD' },
    ]) {
      const res = await request(t.server)
        .post('/v1/admin/users')
        .set('Authorization', owner.auth)
        .send(bad);
      expect(res.status).toBe(400);
    }
  });

  it('is owner-only: other staff and anonymous callers are refused', async () => {
    const s = await createStaff('SALES_CS');
    const login = await t.login(s.email, s.temp, 'ADMIN');
    await request(t.server)
      .post('/v1/auth/password/change')
      .set('Authorization', login.auth)
      .send({ currentPassword: s.temp, newPassword: NEW_PW })
      .expect(200);
    for (const [method, path] of [
      ['get', '/v1/admin/users'],
      ['get', '/v1/admin/roles'],
      ['post', '/v1/admin/users'],
    ] as const) {
      const res = await request(t.server)[method](path).set('Authorization', login.auth).send({});
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('FORBIDDEN');
    }
    await request(t.server).get('/v1/admin/users').expect(401);
  });
});

describe('forced password change on first login', () => {
  it('blocks every API except session, logout and password change until a new password is set', async () => {
    const s = await createStaff('SALES_CS');
    const login = await t.login(s.email, s.temp, 'ADMIN');
    expect(login.status).toBe(200);
    expect(login.body.data.user.mustChangePassword).toBe(true);

    const blocked = await request(t.server)
      .get('/v1/admin/orders')
      .set('Authorization', login.auth);
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('PASSWORD_CHANGE_REQUIRED');

    const session = await request(t.server)
      .get('/v1/auth/session')
      .set('Authorization', login.auth)
      .expect(200);
    expect(session.body.data.user.mustChangePassword).toBe(true);

    const wrongCurrent = await request(t.server)
      .post('/v1/auth/password/change')
      .set('Authorization', login.auth)
      .send({ currentPassword: 'Wrong-Current-Pass-1', newPassword: NEW_PW });
    expect(wrongCurrent.status).toBe(401);

    const same = await request(t.server)
      .post('/v1/auth/password/change')
      .set('Authorization', login.auth)
      .send({ currentPassword: s.temp, newPassword: s.temp });
    expect(same.status).toBe(400);

    const weak = await request(t.server)
      .post('/v1/auth/password/change')
      .set('Authorization', login.auth)
      .send({ currentPassword: s.temp, newPassword: 'short' });
    expect(weak.status).toBe(400);
    // still locked after the failed attempts
    await request(t.server).get('/v1/admin/orders').set('Authorization', login.auth).expect(403);

    await request(t.server)
      .post('/v1/auth/password/change')
      .set('Authorization', login.auth)
      .send({ currentPassword: s.temp, newPassword: NEW_PW })
      .expect(200);
    await request(t.server).get('/v1/admin/orders').set('Authorization', login.auth).expect(200);
    const after = await request(t.server)
      .get('/v1/auth/session')
      .set('Authorization', login.auth)
      .expect(200);
    expect(after.body.data.user.mustChangePassword).toBe(false);

    // the temporary password is dead, the new one signs in without the flag
    expect((await t.login(s.email, s.temp, 'ADMIN')).status).toBe(401);
    const again = await t.login(s.email, NEW_PW, 'ADMIN');
    expect(again.status).toBe(200);
    expect(again.body.data.user.mustChangePassword).toBe(false);
  });

  it('lets a role that needs MFA change the password first, then enrol MFA', async () => {
    const s = await createStaff('ACCOUNTANT');
    const login = await t.login(s.email, s.temp, 'ADMIN');
    expect(login.body.data.mfa).toMatchObject({ required: true, enrolled: false });

    // MFA enrolment waits until the temporary password is replaced
    const early = await request(t.server)
      .post('/v1/auth/mfa/enroll')
      .set('Authorization', login.auth);
    expect(early.status).toBe(403);
    expect(early.body.code).toBe('PASSWORD_CHANGE_REQUIRED');

    // ...but the change itself is allowed on a session whose MFA is still pending
    await request(t.server)
      .post('/v1/auth/password/change')
      .set('Authorization', login.auth)
      .send({ currentPassword: s.temp, newPassword: NEW_PW })
      .expect(200);

    // now ordinary MFA rules apply: business routes demand MFA, enrolment is open
    const mfaGate = await request(t.server)
      .get('/v1/admin/orders')
      .set('Authorization', login.auth);
    expect(mfaGate.body.code).toBe('MFA_REQUIRED');
    await t.completeMfa(login.auth);
    await request(t.server).get('/v1/admin/orders').set('Authorization', login.auth).expect(200);
  });

  it('keeps the pending-MFA allowance away from a normal password change', async () => {
    // an OWNER-like role with MFA pending and NO temporary password may not change the password yet
    const id = await t.createUser({
      identity: email(),
      password: 'Accountant-Pass-4455',
      roles: ['ACCOUNTANT'],
    });
    const ident = await t.prisma.identity.findFirstOrThrow({ where: { userId: id } });
    const login = await t.login(ident.valueNorm, 'Accountant-Pass-4455', 'ADMIN');
    const res = await request(t.server)
      .post('/v1/auth/password/change')
      .set('Authorization', login.auth)
      .send({ currentPassword: 'Accountant-Pass-4455', newPassword: NEW_PW });
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('MFA_REQUIRED');
  });

  it('clears the flag when the password is set through the recovery link', async () => {
    const s = await createStaff('WAREHOUSE');
    await request(t.server)
      .post('/v1/auth/password/forgot')
      .send({ identity: s.email })
      .expect(202);
    const token = t.transport.lastFor(s.email, 'PASSWORD_RESET')?.resetToken as string;
    await request(t.server)
      .post('/v1/auth/password/reset')
      .send({ token, newPassword: NEW_PW })
      .expect(200);
    const row = await t.prisma.user.findUniqueOrThrow({ where: { id: s.id } });
    expect(row.mustChangePassword).toBe(false);
    expect((await t.login(s.email, NEW_PW, 'ADMIN')).status).toBe(200);
  });
});

describe('role changes, locking and password reset', () => {
  it('changes the role, signs the person out, and applies the new permissions', async () => {
    const s = await createStaff('SALES_CS');
    const login = await t.login(s.email, s.temp, 'ADMIN');
    await request(t.server)
      .post('/v1/auth/password/change')
      .set('Authorization', login.auth)
      .send({ currentPassword: s.temp, newPassword: NEW_PW })
      .expect(200);
    await request(t.server).get('/v1/admin/orders').set('Authorization', login.auth).expect(200);

    const res = await request(t.server)
      .patch(`/v1/admin/users/${s.id}`)
      .set('Authorization', s.owner.auth)
      .send({ roleCode: 'WAREHOUSE', displayName: 'Thủ kho' })
      .expect(200);
    expect(res.body.data).toMatchObject({ role: 'WAREHOUSE', displayName: 'Thủ kho' });

    await request(t.server).get('/v1/admin/orders').set('Authorization', login.auth).expect(401);
    const relog = await t.login(s.email, NEW_PW, 'ADMIN');
    expect(relog.status).toBe(200);
    const orders = await request(t.server).get('/v1/admin/orders').set('Authorization', relog.auth);
    expect(orders.status).toBe(403); // WAREHOUSE has no order:read:all

    const audit = await t.prisma.auditLog.findFirstOrThrow({
      where: { entityId: s.id, action: 'staff.updated' },
    });
    expect(audit.before).toMatchObject({ role: 'SALES_CS' });
    expect(audit.after).toMatchObject({ role: 'WAREHOUSE' });
  });

  it('moves a staff member to the factory realm only through a role change', async () => {
    const s = await createStaff('SALES_CS');
    await request(t.server)
      .patch(`/v1/admin/users/${s.id}`)
      .set('Authorization', s.owner.auth)
      .send({ roleCode: 'FACTORY_STAFF' })
      .expect(200);
    expect((await t.login(s.email, s.temp, 'ADMIN')).status).toBe(401);
    expect((await t.login(s.email, s.temp, 'FACTORY')).status).toBe(200);
  });

  it('refuses self-service changes and unknown targets', async () => {
    const owner = await ownerSession(t);
    for (const [method, path, body] of [
      ['patch', `/v1/admin/users/${owner.userId}`, { roleCode: 'WAREHOUSE' }],
      ['post', `/v1/admin/users/${owner.userId}/lock`, undefined],
      ['post', `/v1/admin/users/${owner.userId}/reset-password`, undefined],
    ] as const) {
      const agent = request(t.server);
      const res = await agent[method](path)
        .set('Authorization', owner.auth)
        .send(body ?? {});
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('ACCOUNT_PROTECTED');
    }
    const missing = await request(t.server)
      .post('/v1/admin/users/00000000-0000-4000-8000-000000000000/lock')
      .set('Authorization', owner.auth);
    expect(missing.status).toBe(404);
    // customers are not staff
    const customer = await t.createUser({
      identity: email(),
      password: 'Customer-Pass-1234',
      roles: ['CUSTOMER'],
    });
    const asStaff = await request(t.server)
      .post(`/v1/admin/users/${customer}/lock`)
      .set('Authorization', owner.auth);
    expect(asStaff.status).toBe(404);
  });

  it('locks and unlocks: sessions die, login fails, unlock restores access', async () => {
    const s = await createStaff('SALES_CS');
    const login = await t.login(s.email, s.temp, 'ADMIN');
    await request(t.server)
      .post('/v1/auth/password/change')
      .set('Authorization', login.auth)
      .send({ currentPassword: s.temp, newPassword: NEW_PW })
      .expect(200);

    await request(t.server)
      .post(`/v1/admin/users/${s.id}/lock`)
      .set('Authorization', s.owner.auth)
      .expect(200);
    await request(t.server).get('/v1/admin/orders').set('Authorization', login.auth).expect(401);
    const blocked = await t.login(s.email, NEW_PW, 'ADMIN');
    expect(blocked.status).toBe(401);
    expect(blocked.body.code).toBe('CREDENTIALS_INVALID');

    const twice = await request(t.server)
      .post(`/v1/admin/users/${s.id}/lock`)
      .set('Authorization', s.owner.auth);
    expect(twice.status).toBe(409);
    expect(twice.body.code).toBe('INVALID_STATE_TRANSITION');
    const resetLocked = await request(t.server)
      .post(`/v1/admin/users/${s.id}/reset-password`)
      .set('Authorization', s.owner.auth);
    expect(resetLocked.status).toBe(409);

    await request(t.server)
      .post(`/v1/admin/users/${s.id}/unlock`)
      .set('Authorization', s.owner.auth)
      .expect(200);
    expect((await t.login(s.email, NEW_PW, 'ADMIN')).status).toBe(200);
    const notLocked = await request(t.server)
      .post(`/v1/admin/users/${s.id}/unlock`)
      .set('Authorization', s.owner.auth);
    expect(notLocked.status).toBe(409);
  });

  it('hands out a new temporary password that again forces a change', async () => {
    const s = await createStaff('SALES_CS');
    const first = await t.login(s.email, s.temp, 'ADMIN');
    await request(t.server)
      .post('/v1/auth/password/change')
      .set('Authorization', first.auth)
      .send({ currentPassword: s.temp, newPassword: NEW_PW })
      .expect(200);
    // a recovery link requested before the reset must die with the old password
    await request(t.server)
      .post('/v1/auth/password/forgot')
      .send({ identity: s.email })
      .expect(202);
    const staleToken = t.transport.lastFor(s.email, 'PASSWORD_RESET')?.resetToken as string;

    const reset = await request(t.server)
      .post(`/v1/admin/users/${s.id}/reset-password`)
      .set('Authorization', s.owner.auth)
      .expect(200);
    const temp2 = reset.body.data.temporaryPassword as string;
    expect(temp2).toMatch(/^[A-Za-z0-9]{16}$/);
    expect(temp2).not.toBe(s.temp);

    await request(t.server).get('/v1/admin/orders').set('Authorization', first.auth).expect(401);
    expect((await t.login(s.email, NEW_PW, 'ADMIN')).status).toBe(401);
    const relog = await t.login(s.email, temp2, 'ADMIN');
    expect(relog.status).toBe(200);
    expect(relog.body.data.user.mustChangePassword).toBe(true);
    await request(t.server).get('/v1/admin/orders').set('Authorization', relog.auth).expect(403);

    const stale = await request(t.server)
      .post('/v1/auth/password/reset')
      .send({ token: staleToken, newPassword: 'Attacker-Chosen-99' });
    expect(stale.status).toBe(400);

    const audits = await t.prisma.auditLog.findMany({
      where: { entityId: s.id, action: 'staff.password_reset' },
    });
    expect(audits).toHaveLength(1);
    expect(
      JSON.stringify(audits, (_, v) => (typeof v === 'bigint' ? v.toString() : v)),
    ).not.toContain(temp2);
  });

  it('never demotes or locks the last active OWNER, even for a delegated admin', async () => {
    // Only an OWNER holds user:manage/role:manage today. Delegating them to SALES_CS must still not let
    // that role remove the one remaining owner.
    const owners = await t.prisma.user.findMany({
      where: { roles: { some: { role: { code: 'OWNER' } } } },
      select: { id: true },
    });
    const owner = await ownerSession(t);
    // Make the fixture owner the only active owner for the duration of the test.
    const others = owners.filter((o) => o.id !== owner.userId).map((o) => o.id);
    await t.prisma.user.updateMany({
      where: { id: { in: others } },
      data: { status: 'SUSPENDED' },
    });

    const roleRow = await t.prisma.role.findUniqueOrThrow({ where: { code: 'SALES_CS' } });
    const perms = await t.prisma.permission.findMany({
      where: { code: { in: ['user:manage', 'role:manage'] } },
    });
    await t.prisma.rolePermission.createMany({
      data: perms.map((p) => ({ roleId: roleRow.id, permissionId: p.id })),
      skipDuplicates: true,
    });
    try {
      const staff = await createStaff('SALES_CS');
      const login = await t.login(staff.email, staff.temp, 'ADMIN');
      await request(t.server)
        .post('/v1/auth/password/change')
        .set('Authorization', login.auth)
        .send({ currentPassword: staff.temp, newPassword: NEW_PW })
        .expect(200);
      // fresh MFA is required on these routes; SALES_CS needs none, so give the session one
      await t.prisma.session.updateMany({
        where: { userId: staff.id, revokedAt: null },
        data: { mfaVerifiedAt: t.clock.now() },
      });

      const demote = await request(t.server)
        .patch(`/v1/admin/users/${owner.userId}`)
        .set('Authorization', login.auth)
        .send({ roleCode: 'SALES_CS' });
      expect(demote.status).toBe(409);
      expect(demote.body.code).toBe('ACCOUNT_PROTECTED');
      const lock = await request(t.server)
        .post(`/v1/admin/users/${owner.userId}/lock`)
        .set('Authorization', login.auth);
      expect(lock.status).toBe(409);
      expect(lock.body.code).toBe('ACCOUNT_PROTECTED');
      const row = await t.prisma.user.findUniqueOrThrow({ where: { id: owner.userId } });
      expect(row.status).toBe('ACTIVE');
    } finally {
      await t.prisma.rolePermission.deleteMany({
        where: { roleId: roleRow.id, permissionId: { in: perms.map((p) => p.id) } },
      });
      await t.prisma.user.updateMany({ where: { id: { in: others } }, data: { status: 'ACTIVE' } });
    }
  });
});

describe('role catalogue', () => {
  it('lists staff roles with realm, MFA need and database permissions, never customer roles', async () => {
    const owner = await ownerSession(t);
    const res = await request(t.server)
      .get('/v1/admin/roles')
      .set('Authorization', owner.auth)
      .expect(200);
    const roles = res.body.data as Array<{
      code: string;
      realm: string;
      mfaRequired: boolean;
      permissions: string[];
    }>;
    expect(roles.map((r) => r.code)).toEqual([
      'OWNER',
      'SALES_CS',
      'ACCOUNTANT',
      'WAREHOUSE',
      'FACTORY_MANAGER',
      'FACTORY_STAFF',
    ]);
    expect(roles.find((r) => r.code === 'OWNER')).toMatchObject({
      realm: 'ADMIN',
      mfaRequired: true,
    });
    const factory = roles.filter((r) => r.realm === 'FACTORY');
    expect(factory.length).toBe(2);
    for (const r of factory) {
      expect(r.permissions).not.toContain('price:read:retail');
      expect(r.permissions).not.toContain('user:manage');
    }
  });
});

describe('role-aware session and activity log', () => {
  const sessionOf = async (auth: string) => {
    const res = await request(t.server).get('/v1/auth/session').set('Authorization', auth);
    expect(res.status).toBe(200);
    return res.body.data as { permissions: string[]; user: { roles: string[] } };
  };

  it('lists the permissions the person roles grant, and they follow a role change', async () => {
    const owner = await ownerSession(t);
    const ownerView = await sessionOf(owner.auth);
    expect(ownerView.permissions).toEqual(expect.arrayContaining(['user:manage', 'margin:read']));
    expect([...ownerView.permissions]).toEqual([...ownerView.permissions].sort());

    const s = await createStaff('SALES_CS');
    // the temporary password is enough to read the session (needed to route to the change screen)
    const sales = await sessionOf((await t.login(s.email, s.temp, 'ADMIN')).auth);
    expect(sales.user.roles).toEqual(['SALES_CS']);
    expect(sales.permissions).toEqual(expect.arrayContaining(['order:read:all', 'pii:read']));
    for (const denied of ['user:manage', 'role:manage', 'margin:read', 'cost:read', 'audit:read']) {
      expect(sales.permissions).not.toContain(denied);
    }

    await request(t.server)
      .patch(`/v1/admin/users/${s.id}`)
      .set('Authorization', owner.auth)
      .send({ roleCode: 'ACCOUNTANT' })
      .expect(200);
    const acct = await sessionOf((await t.login(s.email, s.temp, 'ADMIN')).auth);
    expect(acct.user.roles).toEqual(['ACCOUNTANT']);
    expect(acct.permissions).toEqual(expect.arrayContaining(['margin:read', 'audit:read']));
    expect(acct.permissions).not.toContain('user:manage');
  });

  it('a permission hidden from the menu is still refused by the API', async () => {
    const s = await createStaff('WAREHOUSE');
    const w = await t.login(s.email, s.temp, 'ADMIN');
    const view = await sessionOf(w.auth);
    expect(view.permissions).not.toContain('order:read:all');
    // the forced password change comes first for a new account; the API answer for the menu-hidden
    // routes is a refusal either way, never data
    const orders = await request(t.server).get('/v1/admin/orders').set('Authorization', w.auth);
    expect([401, 403]).toContain(orders.status);
    const users = await request(t.server).get('/v1/admin/users').set('Authorization', w.auth);
    expect([401, 403]).toContain(users.status);
  });

  it('filters the audit log by entity type and keeps it permissioned', async () => {
    const s = await createStaff('SALES_CS', 'Nhật ký');
    const owner = s.owner;
    await t.prisma.auditLog.create({
      data: { action: 'catalog.test_noise', entityType: 'product', entityId: 'x' },
    });

    const users = await request(t.server)
      .get('/v1/admin/audit?entityType=user&limit=200')
      .set('Authorization', owner.auth)
      .expect(200);
    const items = users.body.data.items as Array<{ action: string; entityType: string }>;
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((i) => i.entityType === 'user')).toBe(true);
    expect(items.map((i) => i.action)).toContain('staff.created');

    await request(t.server)
      .get('/v1/admin/audit?entityType=Bad%20Type!')
      .set('Authorization', owner.auth)
      .expect(400);

    const sales = await t.login(s.email, s.temp, 'ADMIN');
    const denied = await request(t.server)
      .get('/v1/admin/audit?entityType=user')
      .set('Authorization', sales.auth);
    expect([401, 403]).toContain(denied.status);
  });
});
