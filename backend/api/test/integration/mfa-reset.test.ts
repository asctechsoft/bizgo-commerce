import request from 'supertest';
import { SessionService } from '../../src/auth/session.service';
import { resetMfaByCli } from '../../src/auth/mfa-reset';
import { createTestApp, type TestApp } from '../helpers/app';
import { PW, newCustomer, ownerSession } from '../helpers/commerce';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});

let seq = 0;
const email = () => `mfa-${++seq}-${Math.random().toString(36).slice(2, 6)}@example.test`;

/** Staff account that has finished MFA enrolment, with its authenticator secret and recovery codes. */
async function enrolled(role: 'ACCOUNTANT' | 'SALES_CS' | 'OWNER') {
  const identity = email();
  const userId = await t.createUser({ identity, password: PW, roles: [role] });
  const login = await t.login(identity, PW, 'ADMIN');
  const mfa = await t.completeMfa(login.auth);
  return { userId, identity, auth: login.auth, ...mfa };
}

const reset = (auth: string, id: string) =>
  request(t.server).post(`/v1/admin/users/${id}/reset-mfa`).set('Authorization', auth);

describe('OWNER resets a staff member second factor', () => {
  it('removes the authenticator, signs the person out, audits, and they can enrol again', async () => {
    const staff = await enrolled('ACCOUNTANT');
    const owner = await ownerSession(t);

    const before = await request(t.server)
      .get('/v1/admin/users')
      .set('Authorization', owner.auth)
      .expect(200);
    expect(
      (before.body.data as { id: string; mfaEnrolled: boolean }[]).find(
        (u) => u.id === staff.userId,
      )?.mfaEnrolled,
    ).toBe(true);

    const res = await reset(owner.auth, staff.userId).expect(200);
    expect(res.body.data).toMatchObject({ id: staff.userId, mfaEnrolled: false });
    expect(await t.prisma.mfaCredential.count({ where: { userId: staff.userId } })).toBe(0);

    // the old session is revoked and the old authenticator secret is gone
    await request(t.server).get('/v1/auth/session').set('Authorization', staff.auth).expect(401);

    const audit = await t.prisma.auditLog.findFirst({
      where: { action: 'staff.mfa_reset', entityId: staff.userId },
    });
    expect(audit).toMatchObject({ actorId: owner.userId });
    expect(JSON.stringify({ ...audit, id: undefined })).not.toContain(staff.secret);

    // password still works, a fresh enrolment is possible and the old secret does not
    const login = await t.login(staff.identity, PW, 'ADMIN');
    expect(login.status).toBe(200);
    const again = await t.completeMfa(login.auth);
    expect(again.secret).not.toBe(staff.secret);
    expect(await t.prisma.mfaCredential.count({ where: { userId: staff.userId } })).toBe(1);
  });

  it('refuses yourself, accounts without MFA, unknown ids and customers', async () => {
    const owner = await ownerSession(t);
    // the fixture owner never enrolled; self is refused before anything else
    const self = await reset(owner.auth, owner.userId);
    expect(self.status).toBe(409);
    expect(self.body.code).toBe('ACCOUNT_PROTECTED');

    const fresh = await t.createUser({ identity: email(), password: PW, roles: ['SALES_CS'] });
    const none = await reset(owner.auth, fresh);
    expect(none.status).toBe(409);
    expect(none.body.code).toBe('INVALID_STATE_TRANSITION');

    await reset(owner.auth, '00000000-0000-4000-8000-000000000000').expect(404);
    const customer = await newCustomer(t);
    await reset(owner.auth, customer.userId).expect(404);
  });

  it('needs user:manage and a fresh second factor', async () => {
    const target = await enrolled('ACCOUNTANT');
    const cs = await t.createUser({ identity: email(), password: PW, roles: ['SALES_CS'] });
    const csTokens = await t.app
      .get(SessionService)
      .create(cs, 'ADMIN', { ipHash: null, uaHash: null }, { mfaVerifiedAt: t.clock.now() });
    await reset(`Bearer ${csTokens.accessToken}`, target.userId).expect(403);

    // OWNER session whose MFA is older than the step-up window
    const owner = await ownerSession(t);
    t.clock.advance(10 * 60_000);
    const stale = await reset(owner.auth, target.userId);
    expect(stale.status).toBe(401);
    expect(stale.body.code).toBe('STEP_UP_REQUIRED');
    expect(await t.prisma.mfaCredential.count({ where: { userId: target.userId } })).toBe(1);
  });
});

describe('break-glass CLI reset (owner lost authenticator and recovery codes)', () => {
  it('removes MFA and sessions for the account, keeps the password, audits as SYSTEM_CLI', async () => {
    const owner2 = await enrolled('OWNER');
    const out = await resetMfaByCli(t.prisma, { email: owner2.identity.toUpperCase() });
    expect(out).toEqual({ userId: owner2.userId, hadMfa: true });
    expect(await t.prisma.mfaCredential.count({ where: { userId: owner2.userId } })).toBe(0);
    await request(t.server).get('/v1/auth/session').set('Authorization', owner2.auth).expect(401);
    expect((await t.login(owner2.identity, PW, 'ADMIN')).status).toBe(200);
    expect(
      await t.prisma.auditLog.count({
        where: { action: 'auth.mfa_reset_cli', entityId: owner2.userId, actorRole: 'SYSTEM_CLI' },
      }),
    ).toBe(1);
  });

  it('rejects unknown emails and customer accounts', async () => {
    await expect(resetMfaByCli(t.prisma, { email: 'nobody@example.test' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const customer = await newCustomer(t);
    await expect(resetMfaByCli(t.prisma, { email: customer.identity })).rejects.toMatchObject({
      code: 'INVALID_STATE_TRANSITION',
    });
  });
});
