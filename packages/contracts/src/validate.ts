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

export type PasswordStrength = {
  /** `weak` also covers every password the policy refuses (too short, contains the login, trivial pattern). */
  level: 'weak' | 'medium' | 'strong';
  /** Filled segments (0-3) of a three-segment meter. */
  bars: 0 | 1 | 2 | 3;
  /** What would make it stronger, as a message key; null when already strong. */
  tip: 'tipLength' | 'tipMix' | 'tipPattern' | 'tipLogin' | null;
};

/** Small offline list on purpose: the API has the authoritative list and rejects with its own message. */
const TRIVIAL = new Set([
  'password',
  'matkhau',
  'qwertyuiop',
  'iloveyou',
  'letmein',
  'admin',
  'bizgo',
]);

function isSequential(s: string): boolean {
  // Ascending or descending runs such as 12345678 or abcdefgh covering the whole value.
  if (s.length < 5) return false;
  let up = true;
  let down = true;
  for (let i = 1; i < s.length; i++) {
    const d = s.charCodeAt(i) - s.charCodeAt(i - 1);
    if (d !== 1) up = false;
    if (d !== -1) down = false;
  }
  return up || down;
}

/**
 * Advisory strength meter shown while typing. It never replaces `checkPassword` or the API policy: it only tells
 * the person how a candidate compares, so they can pick something better than the bare minimum.
 */
export function passwordStrength(password: string, identity = ''): PasswordStrength {
  if (!password) return { level: 'weak', bars: 0, tip: null };
  const lower = password.toLowerCase();
  const local = identity.trim().toLowerCase().split('@')[0] ?? '';
  if (local.length >= 4 && lower.includes(local))
    return { level: 'weak', bars: 1, tip: 'tipLogin' };
  if (password.length < 10) return { level: 'weak', bars: 1, tip: 'tipLength' };
  const unique = new Set(password).size;
  if (unique < 5 || isSequential(lower) || TRIVIAL.has(lower) || /^\d+$/.test(password)) {
    return { level: 'weak', bars: 1, tip: 'tipPattern' };
  }
  const classes =
    Number(/[a-z]/.test(password)) +
    Number(/[A-Z]/.test(password)) +
    Number(/\d/.test(password)) +
    Number(/[^A-Za-z0-9]/.test(password));
  const points = classes + (password.length >= 12 ? 1 : 0) + (password.length >= 16 ? 1 : 0);
  if (points >= 5) return { level: 'strong', bars: 3, tip: null };
  if (points >= 3) return { level: 'medium', bars: 2, tip: classes < 3 ? 'tipMix' : 'tipLength' };
  return { level: 'weak', bars: 1, tip: classes < 3 ? 'tipMix' : 'tipLength' };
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
