import { randomInt } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Algorithm, hash, verify } from '@node-rs/argon2';
import { AppError } from '@bizgo/shared';

/** Small deny-list; a full breached-password check is a later hardening item. */
const COMMON = new Set([
  '1234567890',
  '12345678910',
  '0123456789',
  'password123',
  'password1234',
  'qwertyuiop',
  'qwerty12345',
  'iloveyou123',
  'matkhau1234',
  'admin12345',
  'bizgo12345',
  '0000000000',
  '1111111111',
]);

export function assertPasswordPolicy(password: string, identityHint?: string): void {
  if (password.length < 10)
    throw new AppError('VALIDATION_ERROR', 'Mật khẩu phải có ít nhất 10 ký tự.');
  if (password.length > 128) throw new AppError('VALIDATION_ERROR', 'Mật khẩu tối đa 128 ký tự.');
  if (COMMON.has(password.toLowerCase())) {
    throw new AppError('VALIDATION_ERROR', 'Mật khẩu quá phổ biến. Vui lòng chọn mật khẩu khác.');
  }
  if (identityHint) {
    const local = identityHint.split('@')[0]?.toLowerCase() ?? '';
    if (local.length >= 4 && password.toLowerCase().includes(local)) {
      throw new AppError('VALIDATION_ERROR', 'Mật khẩu không được chứa thông tin đăng nhập.');
    }
  }
}

/** No 0/O/1/l/I: temporary passwords are read out loud or copied by hand. */
const TEMP_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

/**
 * One-time password handed to a new or reset staff member (16 random characters, about 93 bits). It is
 * shown once to the OWNER, stored only as a hash, and the account must replace it on first login.
 */
export function generateTemporaryPassword(identityHint?: string): string {
  for (;;) {
    let out = '';
    for (let i = 0; i < 16; i++) out += TEMP_ALPHABET[randomInt(TEMP_ALPHABET.length)];
    try {
      assertPasswordPolicy(out, identityHint);
      return out;
    } catch {
      // Policy rejects a draw only by freak chance (e.g. it contains the e-mail name): draw again.
    }
  }
}

// OWASP-recommended minimum for Argon2id: m=19 MiB, t=2, p=1.
const OPTIONS = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

@Injectable()
export class PasswordService {
  /** A valid hash of a random value, used to equalise timing for unknown identities. */
  private dummyHash: Promise<string> | undefined;

  hash(password: string): Promise<string> {
    return hash(password, OPTIONS);
  }

  async verify(storedHash: string, password: string): Promise<boolean> {
    try {
      return await verify(storedHash, password);
    } catch {
      return false;
    }
  }

  /** Burn the same CPU as a real verification. Always returns false. */
  async verifyDummy(password: string): Promise<false> {
    this.dummyHash ??= this.hash(`dummy-${Math.random()}-${Date.now()}`);
    await this.verify(await this.dummyHash, password);
    return false;
  }
}
