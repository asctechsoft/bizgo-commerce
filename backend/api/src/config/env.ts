import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0', ''])
  .optional()
  .transform((v) => v === 'true' || v === '1');

/** Optional string where an empty value (a blank line in .env) means "not set". */
const blank = z
  .string()
  .optional()
  .transform((v) => v?.trim() || undefined);

const schema = z.object({
  APP_ENV: z.enum(['local', 'test', 'staging', 'production']).default('local'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().optional(),
  CORS_ORIGINS: z.string().default('http://localhost:3000,http://localhost:3001'),
  TRUST_PROXY: bool,
  /** Secret used to HMAC session csrf tokens, OTP codes and ip hashes. >= 32 chars. */
  APP_SECRET: z.string().min(32, 'APP_SECRET must be at least 32 characters'),
  /** 32 random bytes, hex or base64, used for AES-256-GCM of MFA secrets. */
  MFA_ENCRYPTION_KEY: z.string().min(32),
  COOKIE_DOMAIN: z.string().optional(),
  /** Directory for uploaded product images (local-disk driver; S3 driver is pending, ADR-0012/0017). */
  MEDIA_DIR: z.string().optional(),
  /**
   * Firebase project whose ID tokens are accepted for customer Google sign-in (ADR-0021). Public identifier, not a
   * secret. Unset = the endpoint answers 503 (fail closed).
   */
  FIREBASE_PROJECT_ID: z.string().min(1).max(100).optional(),
  /**
   * E-mail delivery of OTP / recovery messages over SMTP (ADR-0022). All four of HOST, USER, PASSWORD and FROM must be
   * set for the channel to count as configured; otherwise delivery stays fail-closed (or dev console in development).
   * SMTP_PASSWORD is a secret: environment / secret store only, never committed or logged.
   */
  SMTP_HOST: blank,
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  /** true = implicit TLS (port 465). false = STARTTLS upgrade (port 587), required either way. */
  SMTP_SECURE: bool,
  SMTP_USER: blank,
  SMTP_PASSWORD: blank,
  /** Sender shown to customers, e.g. `BizGo <no-reply@your-domain>`. Must be allowed by the SMTP account. */
  SMTP_FROM: blank,
  /** Back-office origin used to build the password-recovery link for staff (e.g. https://admin.example). */
  ADMIN_BASE_URL: blank,
  /** Waiting period before a self-service second-factor recovery can be completed (ADR-0031). */
  MFA_RECOVERY_DELAY_HOURS: z.coerce.number().int().min(1).max(168).default(48),
  /**
   * Where shipping distances and typed-address positions come from (ADR-0033). `none` = no external call: a distance
   * exists only when the customer pinned the address, measured in a straight line. `osm` = OSRM routing + Nominatim
   * search on the public servers (free, fair-use: development/demo, not a launch plan). `goong` = Goong, needs the
   * server-side GOONG_API_KEY (not the domain-restricted browser key).
   */
  GEO_PROVIDER: z.enum(['none', 'osm', 'goong']).default('none'),
  GOONG_API_KEY: blank,
  DEV_OTP_CONSOLE: bool,
  SEED_TEST_FIXTURES: bool,
  NEXT_PUBLIC_DEMO_FIXTURES: bool,
  SWAGGER_ENABLED: bool,
  /** Build/CI tooling only (OpenAPI export): do not connect to the database on boot. */
  PRISMA_SKIP_CONNECT: bool,
  /** Multiplies per-IP rate-limit budgets (tests only; must stay 1 in staging/production). */
  RATE_LIMIT_IP_MULTIPLIER: z.coerce.number().int().min(1).max(1000).default(1),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
});

export type AppConfig = Omit<z.infer<typeof schema>, 'CORS_ORIGINS'> & {
  CORS_ORIGINS: string[];
  isProduction: boolean;
  cookieSecure: boolean;
};

export const APP_CONFIG = Symbol('APP_CONFIG');

const WEAK_SECRETS = new Set(['changeme', 'secret', 'password', 'dummy', 'example']);

/** Validate environment and apply production fail-closed rules (ADR-0013). */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${msg}`);
  }
  const raw = parsed.data;
  const cfg: AppConfig = {
    ...raw,
    CORS_ORIGINS: raw.CORS_ORIGINS.split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    isProduction: raw.APP_ENV === 'production',
    cookieSecure: raw.APP_ENV === 'production' || raw.APP_ENV === 'staging',
  };

  if (cfg.APP_ENV === 'production' || cfg.APP_ENV === 'staging') {
    const problems: string[] = [];
    if (cfg.APP_ENV === 'production') {
      if (cfg.DEV_OTP_CONSOLE) problems.push('DEV_OTP_CONSOLE must be false');
      if (cfg.SEED_TEST_FIXTURES) problems.push('SEED_TEST_FIXTURES must be false');
      if (cfg.NEXT_PUBLIC_DEMO_FIXTURES) problems.push('NEXT_PUBLIC_DEMO_FIXTURES must be false');
      if (!cfg.REDIS_URL) problems.push('REDIS_URL is required (rate limiting must be shared)');
    }
    if (cfg.CORS_ORIGINS.includes('*') || cfg.CORS_ORIGINS.length === 0) {
      problems.push('CORS_ORIGINS must be an explicit allow-list');
    }
    if (cfg.APP_ENV === 'production' && !cfg.MEDIA_DIR) problems.push('MEDIA_DIR is required');
    if (cfg.PRISMA_SKIP_CONNECT) problems.push('PRISMA_SKIP_CONNECT must be false');
    if (cfg.RATE_LIMIT_IP_MULTIPLIER !== 1) problems.push('RATE_LIMIT_IP_MULTIPLIER must be 1');
    if (WEAK_SECRETS.has(cfg.APP_SECRET.toLowerCase()))
      problems.push('APP_SECRET is a placeholder');
    if (problems.length)
      throw new Error(`Unsafe ${cfg.APP_ENV} configuration: ${problems.join('; ')}`);
  }
  return cfg;
}
