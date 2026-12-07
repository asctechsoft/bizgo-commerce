import request from 'supertest';
import { MailerFactory } from '../../src/auth/smtp-transport';
import { createTestApp, type TestApp } from '../helpers/app';

interface Mail {
  from: string;
  to: string;
  subject: string;
  text: string;
}

let t: TestApp;
let sent: Mail[];
let failNext = false;

beforeAll(async () => {
  t = await createTestApp({
    SMTP_HOST: 'smtp.example.test',
    SMTP_USER: 'bot@example.test',
    SMTP_PASSWORD: 'smtp-secret-for-tests',
    SMTP_FROM: 'BizGo <no-reply@example.test>',
    ADMIN_BASE_URL: 'https://admin.example.test/',
  });
  sent = [];
  t.app.get(MailerFactory).create = () =>
    ({
      sendMail: async (mail: Mail) => {
        if (failNext) {
          failNext = false;
          throw Object.assign(new Error('535 bad credentials for smtp-secret-for-tests'), {
            code: 'EAUTH',
          });
        }
        sent.push(mail);
        return {};
      },
    }) as never;
});
afterAll(async () => {
  await t.close();
});

const PASSWORD = 'Correct-Horse-Battery-9';
const register = (identity: string) =>
  request(t.server)
    .post('/v1/auth/register')
    .send({ identity, password: PASSWORD, displayName: 'Khách Thử', acceptTerms: true });

describe('OTP delivery by e-mail (SMTP)', () => {
  it('mails the code, never returns it, and the code verifies the account', async () => {
    const res = await register('thu.mail@example.test').expect(201);
    expect(sent).toHaveLength(1);
    const mail = sent[0] as Mail;
    expect(mail.to).toBe('thu.mail@example.test');
    expect(mail.from).toBe('BizGo <no-reply@example.test>');
    const code = /\b(\d{6})\b/.exec(mail.text)?.[1] as string;
    expect(code).toBeDefined();
    expect(mail.subject).not.toContain(code);
    expect(JSON.stringify(res.body)).not.toContain(code);
    // nothing went to the dev console channel
    expect(t.transport.lastFor('thu.mail@example.test')).toBeUndefined();

    await request(t.server)
      .post('/v1/auth/otp/verify')
      .send({ identity: 'thu.mail@example.test', purpose: 'REGISTER_VERIFY', code })
      .expect(200);
    expect((await t.login('thu.mail@example.test', PASSWORD)).status).toBe(200);
  });

  it('refuses a phone number up front (no SMS provider) and creates nothing', async () => {
    const before = sent.length;
    const res = await register('0912345678').expect(503);
    expect(res.body.code).toBe('OTP_DELIVERY_NOT_CONFIGURED');
    expect(await t.prisma.identity.count({ where: { valueNorm: '0912345678' } })).toBe(0);
    expect(sent).toHaveLength(before);
  });

  it('answers 503 with a generic message when the mail server fails, without leaking its error', async () => {
    failNext = true;
    const res = await register('loi.smtp@example.test').expect(503);
    expect(res.body.code).toBe('OTP_DELIVERY_NOT_CONFIGURED');
    expect(JSON.stringify(res.body)).not.toContain('smtp-secret-for-tests');
    expect(JSON.stringify(res.body)).not.toContain('535');
  });

  it('mails a recovery link for a verified account and says nothing for unknown ones', async () => {
    await t.createUser({
      identity: 'quen.mk@example.test',
      password: PASSWORD,
      roles: ['CUSTOMER'],
    });
    const before = sent.length;
    await request(t.server)
      .post('/v1/auth/password/forgot')
      .send({ identity: 'quen.mk@example.test' })
      .expect(202);
    await request(t.server)
      .post('/v1/auth/password/forgot')
      .send({ identity: 'khong.co@example.test' })
      .expect(202);
    expect(sent).toHaveLength(before + 1);
    const mail = sent[sent.length - 1] as Mail;
    expect(mail.to).toBe('quen.mk@example.test');
    expect(mail.text).toMatch(
      /^Đặt lại mật khẩu tại: https:\/\/admin\.example\.test\/admin\/reset-password\?token=\S+/,
    );
  });

  it('refuses password recovery by phone number regardless of the account', async () => {
    const res = await request(t.server)
      .post('/v1/auth/password/forgot')
      .send({ identity: '0987654321' })
      .expect(503);
    expect(res.body.code).toBe('OTP_DELIVERY_NOT_CONFIGURED');
  });
});
