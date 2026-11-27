/**
 * Client-side input checks. They mirror the API rules (backend/api/src/auth/identity.ts and password.service.ts)
 * only to give instant feedback; the API stays the source of truth and re-validates everything.
 */

const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/;
const PHONE_RE = /^(?:\+?84|0)(\d{9})$/;

export type IdentityKind = 'EMAIL' | 'PHONE';
export type IdentityProblem = 'emailInvalid' | 'phoneInvalid' | 'required';

export function identityKind(raw: string): IdentityKind {
  return raw.includes('@') ? 'EMAIL' : 'PHONE';
}

export function isEmail(raw: string): boolean {
  const v = raw.trim().toLowerCase();
  return v.length <= 254 && EMAIL_RE.test(v);
}

/** Vietnamese mobile/landline number: 10 digits starting 0, or +84/84 followed by 9 digits. */
export function isVnPhone(raw: string): boolean {
  return PHONE_RE.test(raw.trim().replace(/[\s.\-()]/g, ''));
}

/** Email or Vietnamese phone. Returns the translation key suffix of the problem, or null when valid. */
export function checkIdentity(raw: string): IdentityProblem | null {
  const v = raw.trim();
  if (!v) return 'required';
  if (identityKind(v) === 'EMAIL') return isEmail(v) ? null : 'emailInvalid';
  return isVnPhone(v) ? null : 'phoneInvalid';
}

export type PasswordProblem = 'required' | 'passwordShort' | 'passwordLong' | 'passwordHasLogin';

/** Same rules the API enforces, except the common-password list, which only the API knows. */
export function checkPassword(password: string, identity: string): PasswordProblem | null {
  if (!password) return 'required';
  if (password.length < 10) return 'passwordShort';
  if (password.length > 128) return 'passwordLong';
  const local = identity.trim().toLowerCase().split('@')[0] ?? '';
  if (local.length >= 4 && password.toLowerCase().includes(local)) return 'passwordHasLogin';
  return null;
}

export function checkName(raw: string): 'required' | 'nameLength' | null {
  const v = raw.trim();
  if (!v) return 'required';
  return v.length < 2 || v.length > 100 ? 'nameLength' : null;
}

/** Which register field a server-side validation message (Vietnamese, from the API) belongs to. */
export function fieldOfServerMessage(message: string): 'password' | 'identity' | null {
  if (/^Mật khẩu/i.test(message)) return 'password';
  if (/^(Email|Số điện thoại)/i.test(message)) return 'identity';
  return null;
}
