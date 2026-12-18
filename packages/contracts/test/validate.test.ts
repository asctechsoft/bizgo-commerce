import { describe, expect, it } from 'vitest';
import {
  checkIdentity,
  checkName,
  checkPassword,
  fieldOfServerMessage,
  isEmail,
  isVnPhone,
  passwordStrength,
} from '../src/validate';

describe('passwordStrength (advisory meter)', () => {
  it('rates empty, short, sequential, numeric-only and login-containing values as weak', () => {
    expect(passwordStrength('').bars).toBe(0);
    expect(passwordStrength('12345678')).toMatchObject({ level: 'weak', tip: 'tipLength' });
    expect(passwordStrength('1234567890')).toMatchObject({ level: 'weak', tip: 'tipPattern' });
    expect(passwordStrength('aaaaaaaaaaaa')).toMatchObject({ level: 'weak', tip: 'tipPattern' });
    expect(passwordStrength('abcdefghijkl')).toMatchObject({ level: 'weak', tip: 'tipPattern' });
    expect(passwordStrength('hoangnam2024xyz', 'hoangnam@mail.com')).toMatchObject({
      level: 'weak',
      tip: 'tipLogin',
    });
  });

  it('rates a mixed 10-11 character password medium and a long mixed one strong', () => {
    expect(passwordStrength('Trangchu12').level).toBe('medium');
    expect(passwordStrength('mua-he-nang-ruc-ro').level).toBe('medium');
    expect(passwordStrength('Mua-he-2026-Nang!')).toMatchObject({ level: 'strong', tip: null });
    expect(passwordStrength('Tr@ngChu2026x')).toMatchObject({ level: 'strong' });
  });
});

describe('identity checks (same rules as the API)', () => {
  it('accepts well-formed emails and phones', () => {
    for (const ok of [
      'ten@email.com',
      ' Ten.Ho+tag@Cong-Ty.com.vn ',
      '0912345678',
      '+84 912 345 678',
      '091-234-5678',
      '84912345678',
    ]) {
      expect(checkIdentity(ok), ok).toBeNull();
    }
  });

  it('rejects the input from the bug report and other malformed values', () => {
    expect(checkIdentity('dá')).toBe('phoneInvalid');
    expect(checkIdentity('')).toBe('required');
    for (const bad of [
      'a@b',
      'a@b.c',
      'a@b.123',
      'ten@',
      '@email.com',
      'a b@c.vn',
      'ten@email..com',
    ]) {
      expect(checkIdentity(bad), bad).toBe('emailInvalid');
    }
    for (const bad of ['12345', '09123456789', '0912 345', 'abc']) {
      expect(checkIdentity(bad), bad).toBe('phoneInvalid');
    }
  });

  it('exposes the boolean helpers', () => {
    expect(isEmail('a@b.co')).toBe(true);
    expect(isEmail('a@b.c')).toBe(false);
    expect(isVnPhone('0912345678')).toBe(true);
    expect(isVnPhone('912345678')).toBe(false);
  });
});

describe('password and name checks', () => {
  it('mirrors the API password policy', () => {
    expect(checkPassword('', 'a@b.co')).toBe('required');
    expect(checkPassword('short', 'a@b.co')).toBe('passwordShort');
    expect(checkPassword('x'.repeat(129), 'a@b.co')).toBe('passwordLong');
    expect(checkPassword('myjohnsmith-pass', 'johnsmith@example.com')).toBe('passwordHasLogin');
    expect(checkPassword('Correct-Horse-9', 'johnsmith@example.com')).toBeNull();
  });
  it('requires a 2-100 character name', () => {
    expect(checkName(' ')).toBe('required');
    expect(checkName('A')).toBe('nameLength');
    expect(checkName('Minh Anh')).toBeNull();
    expect(checkName('x'.repeat(101))).toBe('nameLength');
  });
  it('routes API validation messages to their field', () => {
    expect(fieldOfServerMessage('Email không hợp lệ.')).toBe('identity');
    expect(fieldOfServerMessage('Số điện thoại không hợp lệ.')).toBe('identity');
    expect(fieldOfServerMessage('Mật khẩu quá phổ biến. Vui lòng chọn mật khẩu khác.')).toBe(
      'password',
    );
    expect(fieldOfServerMessage('Dữ liệu gửi lên không hợp lệ.')).toBeNull();
  });
});
