import { createSign, generateKeyPairSync, type KeyObject } from 'node:crypto';
import request from 'supertest';
import { FirebaseKeySource } from '../../src/auth/firebase-token.service';
import { createTestApp, type TestApp } from '../helpers/app';

const PROJECT = 'bizgo-test-project';
const KID = 'test-key-1';

const good = generateKeyPairSync('rsa', { modulusLength: 2048 });
const other = generateKeyPairSync('rsa', { modulusLength: 2048 });

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');

/** Signs like Firebase does; every claim can be overridden to build a bad token. */
function idToken(
  claims: Record<string, unknown> = {},
  opts: { key?: KeyObject; alg?: string; kid?: string } = {},
): string {
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    iss: `https://securetoken.google.com/${PROJECT}`,
    aud: PROJECT,
    auth_time: now - 5,
    iat: now - 5,
    exp: now + 3600,
    sub: 'uid-khach-1',
    email: 'khach.google@example.test',
    email_verified: true,
    name: 'Khách Google',
    firebase: { sign_in_provider: 'google.com' },
    ...claims,
  };
  const head = `${b64({ alg: opts.alg ?? 'RS256', kid: opts.kid ?? KID, typ: 'JWT' })}.${b64(payload)}`;
  if (opts.alg === 'none') return `${head}.`;
  const sig = createSign('RSA-SHA256')
    .update(head)
    .sign(opts.key ?? good.privateKey);
  return `${head}.${sig.toString('base64url')}`;
}

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp({ FIREBASE_PROJECT_ID: PROJECT });
  const keys = t.app.get(FirebaseKeySource);
  keys.getKey = async (kid: string) => (kid === KID ? good.publicKey : null);
});
afterAll(async () => {
  await t.close();
});

function firebase(token: string, extra: Record<string, unknown> = {}) {
  return request(t.server)
    .post('/v1/auth/firebase')
    .set('X-Client', 'mobile')
    .send({ idToken: token, ...extra });
}

describe('Firebase Google sign-in', () => {
  it('creates a verified CUSTOMER on first sign-in with consent, and the session works', async () => {
    const res = await firebase(idToken(), { acceptTerms: true }).expect(200);
    expect(res.body.data.user.roles).toEqual(['CUSTOMER']);
    expect(res.body.data.user.displayName).toBe('Khách Google');
    expect(res.body.data.user.mustChangePassword).toBe(false);

    const me = await request(t.server)
      .get('/v1/me')
      .set('Authorization', `Bearer ${res.body.data.accessToken}`)
      .expect(200);
    expect(me.body.data.id).toBe(res.body.data.user.id);

    const user = await t.prisma.user.findUniqueOrThrow({
      where: { id: res.body.data.user.id },
      include: {
        identities: true,
        consents: true,
        externalIdentities: true,
        passwordCredential: true,
      },
    });
    expect(user.status).toBe('ACTIVE');
    expect(user.identities[0]).toMatchObject({
      type: 'EMAIL',
      valueNorm: 'khach.google@example.test',
    });
    expect(user.identities[0]?.verifiedAt).not.toBeNull();
    expect(user.consents).toHaveLength(1);
    expect(user.externalIdentities[0]).toMatchObject({
      provider: 'FIREBASE',
      subject: 'uid-khach-1',
    });
    expect(user.passwordCredential).toBeNull();
  });

  it('signs the same person in again without consent and without a second account', async () => {
    const res = await firebase(idToken()).expect(200);
    const count = await t.prisma.user.count({
      where: { identities: { some: { valueNorm: 'khach.google@example.test' } } },
    });
    expect(count).toBe(1);
    expect(res.body.data.user.roles).toEqual(['CUSTOMER']);
  });

  it('refuses to create an account without consent (409 CONSENT_REQUIRED) and creates nothing', async () => {
    const res = await firebase(idToken({ sub: 'uid-new', email: 'moi@example.test' })).expect(409);
    expect(res.body.code).toBe('CONSENT_REQUIRED');
    expect(await t.prisma.identity.count({ where: { valueNorm: 'moi@example.test' } })).toBe(0);
  });

  it('links to an existing verified password account with the same e-mail', async () => {
    const id = await t.createUser({
      identity: 'co.san@example.test',
      password: 'Correct-Horse-Battery-9',
      roles: ['CUSTOMER'],
    });
    const res = await firebase(idToken({ sub: 'uid-link', email: 'Co.San@Example.test' })).expect(
      200,
    );
    expect(res.body.data.user.id).toBe(id);
    expect(await t.prisma.externalIdentity.count({ where: { userId: id } })).toBe(1);
    // password login keeps working
    expect((await t.login('co.san@example.test', 'Correct-Horse-Battery-9')).status).toBe(200);
  });

  it('lets the real owner take over an unverified (squatted) sign-up and removes the squatter password', async () => {
    await request(t.server)
      .post('/v1/auth/register')
      .send({
        identity: 'chiem@example.test',
        password: 'Squatter-Pass-12345',
        displayName: 'Ke Chiem',
        acceptTerms: true,
      })
      .expect(201);
    await firebase(idToken({ sub: 'uid-real', email: 'chiem@example.test' })).expect(409);
    const res = await firebase(idToken({ sub: 'uid-real', email: 'chiem@example.test' }), {
      acceptTerms: true,
    }).expect(200);
    const user = await t.prisma.user.findUniqueOrThrow({
      where: { id: res.body.data.user.id },
      include: { passwordCredential: true, identities: true },
    });
    expect(user.status).toBe('ACTIVE');
    expect(user.passwordCredential).toBeNull();
    expect(user.identities.every((i) => i.verifiedAt)).toBe(true);
    expect((await t.login('chiem@example.test', 'Squatter-Pass-12345')).status).toBe(401);
  });

  it('never signs staff in through Google (403) even with a valid token for their e-mail', async () => {
    await t.createUser({
      identity: 'nhanvien@example.test',
      password: 'Staff-Pass-123456',
      roles: ['SALES_CS'],
    });
    const res = await firebase(idToken({ sub: 'uid-staff', email: 'nhanvien@example.test' }), {
      acceptTerms: true,
    }).expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
    expect(await t.prisma.externalIdentity.count({ where: { subject: 'uid-staff' } })).toBe(0);
  });

  it('refuses a suspended customer', async () => {
    const id = await t.createUser({
      identity: 'khoa@example.test',
      password: 'Correct-Horse-Battery-9',
      roles: ['CUSTOMER'],
    });
    await t.prisma.user.update({ where: { id }, data: { status: 'SUSPENDED' } });
    const res = await firebase(idToken({ sub: 'uid-khoa', email: 'khoa@example.test' })).expect(
      401,
    );
    expect(res.body.code).toBe('CREDENTIALS_INVALID');
  });

  describe('token verification (all rejected as EXTERNAL_TOKEN_INVALID, nothing created)', () => {
    const now = () => Math.floor(Date.now() / 1000);
    const cases: Array<[string, () => string]> = [
      ['signed by a different key', () => idToken({}, { key: other.privateKey })],
      ['unknown kid', () => idToken({}, { kid: 'nope' })],
      ['alg none', () => idToken({}, { alg: 'none' })],
      ['alg HS256', () => idToken({}, { alg: 'HS256' })],
      ['expired', () => idToken({ exp: now() - 10 })],
      ['issued in the future', () => idToken({ iat: now() + 3600 })],
      ['wrong audience', () => idToken({ aud: 'other-project' })],
      ['wrong issuer', () => idToken({ iss: 'https://securetoken.google.com/other' })],
      ['no subject', () => idToken({ sub: '' })],
      ['e-mail not verified', () => idToken({ email_verified: false })],
      ['no e-mail', () => idToken({ email: undefined })],
      ['anonymous sign-in', () => idToken({ firebase: { sign_in_provider: 'anonymous' } })],
      ['password sign-in method', () => idToken({ firebase: { sign_in_provider: 'password' } })],
      ['garbage', () => 'not.a.jwt'],
    ];
    it.each(cases)('%s', async (_name, make) => {
      const res = await firebase(make(), { acceptTerms: true }).expect(401);
      expect(res.body.code).toBe('EXTERNAL_TOKEN_INVALID');
    });

    it('rejects a payload that was tampered with after signing', async () => {
      const [h, , s] = idToken().split('.') as [string, string, string];
      const forged = b64({
        iss: `https://securetoken.google.com/${PROJECT}`,
        aud: PROJECT,
        sub: 'uid-attacker',
        auth_time: now() - 5,
        iat: now() - 5,
        exp: now() + 3600,
        email: 'khach.google@example.test',
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
      });
      const res = await firebase(`${h}.${forged}.${s}`, { acceptTerms: true }).expect(401);
      expect(res.body.code).toBe('EXTERNAL_TOKEN_INVALID');
    });
  });
});

describe('Firebase sign-in when not configured', () => {
  it('fails closed with 503 EXTERNAL_AUTH_NOT_CONFIGURED', async () => {
    const off = await createTestApp();
    try {
      const res = await request(off.server)
        .post('/v1/auth/firebase')
        .send({ idToken: idToken(), acceptTerms: true })
        .expect(503);
      expect(res.body.code).toBe('EXTERNAL_AUTH_NOT_CONFIGURED');
    } finally {
      await off.close();
    }
  });
});
