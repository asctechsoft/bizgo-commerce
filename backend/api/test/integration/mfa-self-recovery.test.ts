import request from 'supertest';
import { createTestApp, type TestApp } from '../helpers/app';
import { PW } from '../helpers/commerce';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});

const HOUR = 3_600_000;
let seq = 0;

/** Staff member who finished MFA enrolment: authenticator secret and the one-time recovery codes. */
async function enrolled(role: 'OWNER' | 'ACCOUNTANT' = 'OWNER') {
  const identity = `selfrec-${++seq}-${Math.random().toString(36).slice(2, 6)}@example.test`;
  const userId = await t.createUser({ identity, password: PW, roles: [role] });
  const login = await t.login(identity, PW, 'ADMIN');
  const mfa = await t.completeMfa(login.auth);
  return { userId, identity, auth: login.auth, ...mfa };
}

const post = (path: string, body: Record<string, unknown>) =>
  request(t.server).post(`/v1/auth/mfa/recovery/${path}`).send(body);
const requestRecovery = (identity: string, password = PW) =>
  post('request', { identity, password });

function mails(identity: string, kind: 'MFA_RECOVERY_REQUESTED' | 'MFA_RECOVERY_COMPLETED') {
  return t.transport.outbox.filter((m) => m.target === identity && m.kind === kind);
}
async function started(identity: string): Promise<{ token: string; readyAt: Date }> {
  await requestRecovery(identity).expect(202);
  const m = mails(identity, 'MFA_RECOVERY_REQUESTED').at(-1);
  return { token: m?.recoveryToken as string, readyAt: m?.readyAt as Date };
}
const stateOf = async (token: string) =>
  (await post('status', { token }).expect(200)).body.data.state as string;

describe('self-service second-factor recovery with a waiting period (ADR-0031)', () => {
  it('request → wait 48 h → complete: authenticator removed, signed out, new enrolment forced', async () => {
    const o = await enrolled();
    const { token, readyAt } = await started(o.identity);
    expect(readyAt.getTime() - t.clock.now().getTime()).toBe(48 * HOUR);
    expect(await stateOf(token)).toBe('WAITING');

    // nothing changed yet, and completing too early is refused
    const early = await post('complete', { token, password: PW });
    expect(early.status).toBe(409);
    expect(await t.prisma.mfaCredential.count({ where: { userId: o.userId } })).toBe(1);

    t.clock.advance(48 * HOUR + 1000);
    expect(await stateOf(token)).toBe('READY');

    const wrongPw = await post('complete', { token, password: 'Not-The-Password-1' });
    expect(wrongPw.status).toBe(401);
    expect(await t.prisma.mfaCredential.count({ where: { userId: o.userId } })).toBe(1);

    await post('complete', { token, password: PW }).expect(200);
    expect(await t.prisma.mfaCredential.count({ where: { userId: o.userId } })).toBe(0);
    expect(await stateOf(token)).toBe('COMPLETED');
    expect(mails(o.identity, 'MFA_RECOVERY_COMPLETED')).toHaveLength(1);

    // every earlier session ended; the password still works and now asks to enrol again
    const stale = await request(t.server).get('/v1/auth/session').set('Authorization', o.auth);
    expect(stale.status).toBe(401);
    const login = await t.login(o.identity, PW, 'ADMIN');
    expect(login.status).toBe(200);
    expect(login.body.data.mfa).toMatchObject({ required: true, enrolled: false });
    const fresh = await t.completeMfa(login.auth);
    expect(fresh.recoveryCodes).toHaveLength(10);

    // used once only
    expect((await post('complete', { token, password: PW })).status).toBe(409);

    const actions = (
      await t.prisma.auditLog.findMany({ where: { entityId: o.userId }, select: { action: true } })
    ).map((a) => a.action);
    expect(actions).toEqual(
      expect.arrayContaining(['auth.mfa_recovery_requested', 'auth.mfa_recovery_completed']),
    );
  });

  it('the link token is stored hashed and the request needs the password', async () => {
    const o = await enrolled();
    const wrong = await requestRecovery(o.identity, 'Not-The-Password-1');
    expect(wrong.status).toBe(202);
    expect(mails(o.identity, 'MFA_RECOVERY_REQUESTED')).toHaveLength(0);
    expect(await t.prisma.mfaRecoveryRequest.count({ where: { userId: o.userId } })).toBe(0);
    expect(
      await t.prisma.auditLog.count({
        where: { entityId: o.userId, action: 'auth.mfa_recovery_denied' },
      }),
    ).toBe(1);

    const { token } = await started(o.identity);
    const row = await t.prisma.mfaRecoveryRequest.findFirstOrThrow({ where: { userId: o.userId } });
    expect(Buffer.from(row.tokenHash).toString('utf8')).not.toContain(token);
    expect(Buffer.from(row.tokenHash)).toHaveLength(32);
  });

  it('answers the same 202 and creates nothing for unknown, customer and not-enrolled accounts', async () => {
    const before = await t.prisma.mfaRecoveryRequest.count();
    const customer = `selfrec-cust-${++seq}@example.test`;
    await t.createUser({ identity: customer, password: PW, roles: ['CUSTOMER'] });
    const noMfa = `selfrec-nomfa-${++seq}@example.test`;
    await t.createUser({ identity: noMfa, password: PW, roles: ['OWNER'] });
    for (const identity of ['nobody-here@example.test', customer, noMfa]) {
      const res = await requestRecovery(identity);
      expect(res.status).toBe(202);
      expect(res.body.data ?? res.body).toMatchObject({ accepted: true });
      expect(mails(identity, 'MFA_RECOVERY_REQUESTED')).toHaveLength(0);
    }
    expect(await t.prisma.mfaRecoveryRequest.count()).toBe(before);
  });

  it('the link cancels the request; a cancelled request can never complete', async () => {
    const o = await enrolled();
    const { token } = await started(o.identity);
    await post('cancel', { token }).expect(200);
    await post('cancel', { token }).expect(200); // idempotent
    expect(await stateOf(token)).toBe('CANCELLED');
    t.clock.advance(49 * HOUR);
    expect((await post('complete', { token, password: PW })).status).toBe(409);
    expect(await t.prisma.mfaCredential.count({ where: { userId: o.userId } })).toBe(1);
    expect((await post('cancel', { token: 'x'.repeat(40) })).status).toBe(404);
  });

  it('signing in with the authenticator or a recovery code withdraws the waiting request', async () => {
    const o = await enrolled();
    const a = await started(o.identity);
    t.clock.advance(60_000);
    const login = await t.login(o.identity, PW, 'ADMIN');
    await request(t.server)
      .post('/v1/auth/mfa/verify')
      .set('Authorization', login.auth)
      .send({ code: t.totpFor(o.secret) })
      .expect(200);
    expect(await stateOf(a.token)).toBe('CANCELLED');

    const b = await started(o.identity);
    const login2 = await t.login(o.identity, PW, 'ADMIN');
    await request(t.server)
      .post('/v1/auth/mfa/verify')
      .set('Authorization', login2.auth)
      .send({ code: o.recoveryCodes[0] })
      .expect(200);
    expect(await stateOf(b.token)).toBe('CANCELLED');
  });

  it('a newer request replaces the older one, and an unused request expires after 7 days', async () => {
    const o = await enrolled();
    const first = await started(o.identity);
    t.clock.advance(HOUR);
    const second = await started(o.identity);
    expect(await stateOf(first.token)).toBe('CANCELLED');
    expect(await stateOf(second.token)).toBe('WAITING');

    t.clock.advance(7 * 24 * HOUR);
    expect(await stateOf(second.token)).toBe('EXPIRED');
    expect((await post('complete', { token: second.token, password: PW })).status).toBe(409);
    expect(await stateOf('y'.repeat(40))).toBe('INVALID');
  });

  it('only one of two parallel completions wins', async () => {
    const o = await enrolled();
    const { token } = await started(o.identity);
    t.clock.advance(49 * HOUR);
    const [a, b] = await Promise.all([
      post('complete', { token, password: PW }),
      post('complete', { token, password: PW }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(
      await t.prisma.auditLog.count({
        where: { entityId: o.userId, action: 'auth.mfa_recovery_completed' },
      }),
    ).toBe(1);
  });
});
