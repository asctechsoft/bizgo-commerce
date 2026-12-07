import { Inject, Injectable, Logger } from '@nestjs/common';
import { createPublicKey, createVerify, type KeyObject } from 'node:crypto';
import { AppError } from '@bizgo/shared';
import { Clock } from '../common/clock';
import { APP_CONFIG, type AppConfig } from '../config/env';

/** What BizGo needs from a verified Firebase ID token. Nothing else is read or stored. */
export interface FirebaseClaims {
  /** Firebase uid: stable per Firebase user, the only thing stored to recognise them next time. */
  uid: string;
  email: string;
  name: string | null;
  /** Sign-in method, e.g. "google.com". */
  provider: string;
}

/** Where signing keys come from. Production reads Google's published keys; tests plug in their own. */
export abstract class FirebaseKeySource {
  /** Public key for a `kid`, or null when Google does not publish it. */
  abstract getKey(kid: string): Promise<KeyObject | null>;
}

const JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
/** An unknown `kid` triggers at most one refetch per this window (keys rotate; attackers must not make us fetch). */
const REFETCH_FLOOR_MS = 60_000;
const DEFAULT_TTL_MS = 60 * 60_000;

@Injectable()
export class GoogleKeySource extends FirebaseKeySource {
  private readonly log = new Logger('FirebaseKeys');
  private keys = new Map<string, KeyObject>();
  private expiresAt = 0;
  private lastFetch = 0;

  async getKey(kid: string): Promise<KeyObject | null> {
    const now = Date.now();
    if (now >= this.expiresAt) await this.refresh();
    let key = this.keys.get(kid);
    if (!key && now - this.lastFetch >= REFETCH_FLOOR_MS) {
      await this.refresh();
      key = this.keys.get(kid);
    }
    return key ?? null;
  }

  private async refresh(): Promise<void> {
    this.lastFetch = Date.now();
    try {
      const res = await fetch(JWKS_URL, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { keys?: Array<Record<string, string>> };
      const next = new Map<string, KeyObject>();
      for (const jwk of body.keys ?? []) {
        if (jwk.kty !== 'RSA' || !jwk.kid) continue;
        next.set(jwk.kid, createPublicKey({ key: jwk as never, format: 'jwk' }));
      }
      if (next.size > 0) this.keys = next;
      const maxAge = /max-age=(\d+)/.exec(res.headers.get('cache-control') ?? '')?.[1];
      this.expiresAt = Date.now() + (maxAge ? Number(maxAge) * 1000 : DEFAULT_TTL_MS);
    } catch (e) {
      // Keep serving the keys we already have; retry on the next request after the floor.
      this.log.warn(`could not refresh Firebase signing keys: ${(e as Error).message}`);
    }
  }
}

const SKEW_SECONDS = 60;
/** Sign-in methods accepted so far. Anything else (e.g. anonymous, custom token) is refused. */
const ALLOWED_PROVIDERS = new Set(['google.com']);
const MAX_TOKEN_LENGTH = 8192;

function b64urlJson(part: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Authenticates a Firebase ID token on the server (never trusts what the browser claims): RS256 signature against
 * Google's keys, issuer, audience = our project, expiry, verified e-mail and an allow-listed sign-in method.
 * https://firebase.google.com/docs/auth/admin/verify-id-tokens
 */
@Injectable()
export class FirebaseTokenService {
  private readonly log = new Logger('FirebaseAuth');

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly keys: FirebaseKeySource,
    private readonly clock: Clock,
  ) {}

  get enabled(): boolean {
    return !!this.config.FIREBASE_PROJECT_ID;
  }

  assertEnabled(): void {
    if (!this.enabled) {
      throw new AppError(
        'EXTERNAL_AUTH_NOT_CONFIGURED',
        'Đăng nhập bằng Google chưa được cấu hình trên hệ thống.',
      );
    }
  }

  async verify(idToken: string): Promise<FirebaseClaims> {
    this.assertEnabled();
    const projectId = this.config.FIREBASE_PROJECT_ID as string;
    const fail = (reason: string): never => {
      // The reason stays in the log; the client only learns that the token was not accepted.
      this.log.warn(`rejected Firebase ID token: ${reason}`);
      throw new AppError(
        'EXTERNAL_TOKEN_INVALID',
        'Phiên đăng nhập Google không hợp lệ hoặc đã hết hạn. Vui lòng thử lại.',
      );
    };

    if (typeof idToken !== 'string' || idToken.length > MAX_TOKEN_LENGTH) return fail('shape');
    const parts = idToken.split('.');
    if (parts.length !== 3) return fail('not a JWT');
    const [h, p, s] = parts as [string, string, string];
    const header = b64urlJson(h);
    const payload = b64urlJson(p);
    if (!header || !payload) return fail('undecodable');
    if (header.alg !== 'RS256') return fail(`alg ${String(header.alg)}`);
    if (typeof header.kid !== 'string' || !header.kid) return fail('no kid');

    const key = await this.keys.getKey(header.kid);
    if (!key) return fail('unknown kid');
    const signatureOk = createVerify('RSA-SHA256')
      .update(`${h}.${p}`)
      .verify(key, Buffer.from(s, 'base64url'));
    if (!signatureOk) return fail('bad signature');

    const now = Math.floor(this.clock.now().getTime() / 1000);
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    const exp = num(payload.exp);
    const iat = num(payload.iat);
    const authTime = num(payload.auth_time);
    if (exp === null || exp <= now) return fail('expired');
    if (iat === null || iat > now + SKEW_SECONDS) return fail('issued in the future');
    if (authTime === null || authTime > now + SKEW_SECONDS) return fail('auth_time in the future');
    if (payload.aud !== projectId) return fail('wrong audience');
    if (payload.iss !== `https://securetoken.google.com/${projectId}`) return fail('wrong issuer');
    const uid = payload.sub;
    if (typeof uid !== 'string' || uid.length === 0 || uid.length > 128) return fail('no subject');

    const firebase = payload.firebase as { sign_in_provider?: unknown } | undefined;
    const provider =
      typeof firebase?.sign_in_provider === 'string' ? firebase.sign_in_provider : '';
    if (!ALLOWED_PROVIDERS.has(provider)) return fail(`provider ${provider || 'none'}`);
    if (typeof payload.email !== 'string' || payload.email_verified !== true) {
      return fail('e-mail missing or not verified');
    }
    return {
      uid,
      email: payload.email,
      name: typeof payload.name === 'string' ? payload.name : null,
      provider,
    };
  }
}
