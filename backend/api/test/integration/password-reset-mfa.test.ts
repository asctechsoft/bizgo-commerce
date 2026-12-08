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

const NEW_PW = 'Brand-New-Pass-4455';
let seq = 0;

/** Owner who finished MFA enrolment: returns the authenticator secret and the one-time recovery codes. */
async function enrolledOwner() {
  const identity = `owner-reset-${++seq}-${Math.random().toString(36).slice(2, 6)}@example.test`;
  const userId = await t.createUser({ identity, password: PW, roles: ['OWNER'] });
  const login = await t.login(identity, PW, 'ADMIN');
  const mfa = await t.completeMfa(login.auth);
  return { userId, identity, ...mfa };
}

async function link(identity: string): Promise<string> {
  await request(t.server).post('/v1/auth/password/forgot').send({ identity }).expect(202);
  return t.transport.lastFor(identity, 'PASSWORD_RESET')?.resetToken as string;
}

const reset = (body: Record<string, unknown>) =>
  request(t.server).post('/v1/auth/password/reset').send(body);

describe('password recovery for accounts with a second factor (ADR-0028)', () => {
  it('the emailed link alone is not enough: a code is required, and a wrong code keeps the link alive', async () => {
    const o = await enrolledOwner();
    const token = await link(o.identity);

    const none = await reset({ token, newPassword: NEW_PW });
    expect(none.status).toBe(401);
    expect(none.body.code).toBe('MFA_REQUIRED');

    const wrong = await reset({ token, newPassword: NEW_PW, mfaCode: '000000' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.code).toBe('OTP_INVALID');
    expect((await t.login(o.identity, NEW_PW, 'ADMIN')).status).toBe(401); // nothing changed
    expect((await t.login(o.identity, PW, 'ADMIN')).status).toBe(200);

    // the link still works with a valid authenticator code (a newer 30 s step than the enrolment code)
    t.clock.advance(60_000);
    const ok = await reset({ token, newPassword: NEW_PW, mfaCode: t.totpFor(o.secret) });
    expect(ok.status).toBe(200);
    expect((await t.login(o.identity, PW, 'ADMIN')).status).toBe(401);
    expect((await t.login(o.identity, NEW_PW, 'ADMIN')).status).toBe(200);

    // the second factor is still in place afterwards
    expect(await t.prisma.mfaCredential.count({ where: { userId: o.userId } })).toBe(1);
  });

  it('a recovery code works instead of the authenticator, once only', async () => {
    const o = await enrolledOwner();
    const [first] = o.recoveryCodes;
    const token = await link(o.identity);
    await reset({ token, newPassword: NEW_PW, mfaCode: first!.toLowerCase() }).expect(200);
    expect((await t.login(o.identity, NEW_PW, 'ADMIN')).status).toBe(200);

    const again = await link(o.identity);
    const reused = await reset({ token: again, newPassword: 'Another-Pass-9988', mfaCode: first });
    expect(reused.status).toBe(400);
    expect(reused.body.code).toBe('OTP_INVALID');
    expect(
      await t.prisma.auditLog.count({
        where: { action: 'auth.mfa_recovery_code_used', entityId: o.userId },
      }),
    ).toBe(1);
  });

  it('accounts without a second factor still reset with the link alone', async () => {
    const identity = `plain-${++seq}-${Math.random().toString(36).slice(2, 6)}@example.test`;
    await t.createUser({ identity, password: PW, roles: ['WAREHOUSE'] });
    const token = await link(identity);
    await reset({ token, newPassword: NEW_PW }).expect(200);
    expect((await t.login(identity, NEW_PW, 'ADMIN')).status).toBe(200);
  });
});
