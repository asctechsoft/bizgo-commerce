#!/usr/bin/env node
/**
 * One-command local stack (no Docker): embedded PostgreSQL -> TEST fixtures -> dev OWNER -> API -> storefront -> backoffice.
 *   node scripts/dev-stack.mjs build   # build API + both web apps (production builds)
 *   node scripts/dev-stack.mjs start   # start everything (Ctrl+C stops all)
 * LOCAL DEVELOPMENT ONLY: uses throw-away secrets and TEST fixtures; refuses APP_ENV=production.
 */
import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** Public Firebase project id, if the developer created web/storefront/.env.local (gitignored). */
function localFirebaseProjectId() {
  const file = path.join(process.cwd(), 'web', 'storefront', '.env.local');
  if (!existsSync(file)) return undefined;
  const m = /^NEXT_PUBLIC_FIREBASE_PROJECT_ID=(\S+)\s*$/m.exec(readFileSync(file, 'utf8'));
  return m?.[1];
}

/** Optional repo-root `.env.local` (gitignored) for developer-only values such as SMTP credentials. */
function loadLocalEnv() {
  const file = path.join(process.cwd(), '.env.local');
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m || line.trimStart().startsWith('#')) continue;
    if (process.env[m[1]] === undefined && m[2] !== '') process.env[m[1]] = m[2];
  }
}
loadLocalEnv();

const mode = process.argv[2] ?? 'start';
if (process.env.APP_ENV === 'production')
  throw new Error('dev-stack is for local development only');

const PNPM = 'pnpm --config.manage-package-manager-versions=false';
const DB_URL = 'postgresql://postgres:bizgo_dev_only@127.0.0.1:54329/bizgo?schema=public';
const env = {
  ...process.env,
  APP_ENV: 'local',
  PORT: '4000',
  DEV_OTP_CONSOLE: 'true',
  // The registration screen explains that codes are only in the API log, unless real e-mail delivery is configured.
  NEXT_PUBLIC_DEV_OTP_HINT:
    process.env.SMTP_HOST &&
    process.env.SMTP_USER &&
    process.env.SMTP_PASSWORD &&
    process.env.SMTP_FROM
      ? 'false'
      : 'true',
  ...(process.env.FIREBASE_PROJECT_ID || localFirebaseProjectId()
    ? { FIREBASE_PROJECT_ID: process.env.FIREBASE_PROJECT_ID ?? localFirebaseProjectId() }
    : {}),
  DATABASE_URL: DB_URL,
  APP_SECRET: 'local-dev-secret-local-dev-secret-0123',
  MFA_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  CORS_ORIGINS: 'http://localhost:3000,http://localhost:3001',
  API_BASE_URL: 'http://localhost:4000',
  NEXT_PUBLIC_API_BASE_URL: 'http://localhost:4000',
  NEXT_PUBLIC_SITE_URL: 'http://localhost:3000',
  MEDIA_DIR: process.env.MEDIA_DIR ?? path.join(process.cwd(), '.media-data'),
  // No default OWNER account: set OWNER_EMAIL and OWNER_PASSWORD (repo-root .env.local, gitignored) to create one.
  ...(process.env.OWNER_EMAIL ? { OWNER_EMAIL: process.env.OWNER_EMAIL } : {}),
  ...(process.env.OWNER_PASSWORD ? { OWNER_PASSWORD: process.env.OWNER_PASSWORD } : {}),
};

function runSync(cmd, label) {
  console.log(`\n▶ ${label}`);
  const r = spawnSync(cmd, { shell: true, stdio: 'inherit', env });
  if (r.status !== 0) {
    console.error(`✖ ${label} failed`);
    process.exit(r.status ?? 1);
  }
}

/** True when something already listens on 127.0.0.1:<port>. */
function portBusy(port) {
  return new Promise((res) => {
    const sock = net.connect(port, '127.0.0.1');
    sock.on('connect', () => (sock.destroy(), res(true)));
    sock.on('error', () => res(false));
  });
}

/**
 * Make a fresh checkout (or one pulled after someone changed dependencies / the Prisma schema) build without
 * manual steps: install packages when node_modules is missing or older than the lockfile, and regenerate the
 * Prisma client when prisma/schema.prisma changed since the last generate on this machine.
 */
async function preflight() {
  const modules = path.join(process.cwd(), 'node_modules');
  const installed = path.join(modules, '.modules.yaml');
  const lock = path.join(process.cwd(), 'pnpm-lock.yaml');
  if (
    !existsSync(installed) ||
    (existsSync(lock) && statSync(lock).mtimeMs > statSync(installed).mtimeMs)
  ) {
    runSync(`${PNPM} install --frozen-lockfile`, 'install dependencies');
  }
  const schema = path.join(process.cwd(), 'prisma', 'schema.prisma');
  const stamp = path.join(modules, '.bizgo-prisma-schema-hash');
  const hash = createHash('sha256').update(readFileSync(schema)).digest('hex');
  const prev = existsSync(stamp) ? readFileSync(stamp, 'utf8').trim() : '';
  if (hash !== prev) {
    // On Windows a running API/dev-db holds the query engine file open and generate fails with EPERM.
    const busy = [];
    for (const port of [3000, 3001, 4000, 54329]) if (await portBusy(port)) busy.push(port);
    if (busy.length) {
      console.error(
        `✖ The Prisma schema changed and the client must be regenerated, but ports ${busy.join(', ')} are in use.
` + '  Stop the running dev stack (Ctrl+C in its window), then run this command again.',
      );
      process.exit(1);
    }
    runSync(`${PNPM} db:generate`, 'generate Prisma client');
    writeFileSync(stamp, hash);
  }
}

if (mode === 'build') {
  await preflight();
  runSync(`${PNPM} --filter @bizgo/shared build`, 'build shared');
  runSync(`${PNPM} --filter @bizgo/db build`, 'build db');
  runSync(`${PNPM} --filter @bizgo/api build`, 'build api');
  runSync(`${PNPM} --filter @bizgo/storefront-web build`, 'build storefront');
  runSync(`${PNPM} --filter @bizgo/backoffice-web build`, 'build backoffice');
  console.log('\n✔ build done. Run: node scripts/dev-stack.mjs start');
  process.exit(0);
}

if (!existsSync(path.join(process.cwd(), 'backend', 'api', 'dist', 'main.js'))) {
  console.error('✖ Nothing built yet. Run first: node scripts/dev-stack.mjs build');
  process.exit(1);
}

const children = [];
function start(name, cmd, readyRe) {
  return new Promise((resolve) => {
    const p = spawn(cmd, { shell: true, env });
    children.push(p);
    let ready = !readyRe;
    const onData = (d) => {
      const s = d.toString();
      process.stdout.write(`[${name}] ${s}`);
      if (!ready && readyRe.test(s)) {
        ready = true;
        resolve();
      }
    };
    p.stdout.on('data', onData);
    p.stderr.on('data', onData);
    p.on('exit', (c) => console.log(`[${name}] exited (${c})`));
    if (ready) resolve();
  });
}

function stopAll() {
  for (const c of children) {
    if (process.platform === 'win32') spawnSync(`taskkill /pid ${c.pid} /T /F`, { shell: true });
    else c.kill('SIGTERM');
  }
  process.exit(0);
}
process.on('SIGINT', stopAll);
process.on('SIGTERM', stopAll);

const dbUp = await new Promise((res) => {
  const sock = net.connect(54329, '127.0.0.1');
  sock.on('connect', () => (sock.destroy(), res(true)));
  sock.on('error', () => res(false));
});
if (dbUp) console.log('ℹ PostgreSQL already listening on 54329 - reusing it');
else await start('db', `${PNPM} --filter @bizgo/db dev:db`, /Dev database ready/);
runSync(`${PNPM} --filter @bizgo/db dev:fixtures`, 'load TEST fixtures');
if (env.OWNER_EMAIL && env.OWNER_PASSWORD) {
  const owner = spawnSync(`${PNPM} --filter @bizgo/api owner:bootstrap`, {
    shell: true,
    env,
    encoding: 'utf8',
  });
  const lastLine = (owner.stdout + owner.stderr).trim().split('\n').pop();
  console.log(
    owner.status === 0
      ? `\n✔ OWNER created: ${env.OWNER_EMAIL} (enrol TOTP on first login)`
      : `\nℹ OWNER already exists or bootstrap skipped: ${lastLine}`,
  );
} else {
  console.log(
    '\nℹ No OWNER created. To create the first one set OWNER_EMAIL and OWNER_PASSWORD in .env.local and start again, or run: pnpm owner:bootstrap',
  );
}
await start('api', `node backend/api/dist/main.js`, /listening on/);
await start('storefront', `${PNPM} --filter @bizgo/storefront-web start`, /Ready|ready|started/);
await start('backoffice', `${PNPM} --filter @bizgo/backoffice-web start`, /Ready|ready|started/);
console.log(`
══════════════════════════════════════════════
  Storefront : http://localhost:3000
  Backoffice : http://localhost:3001/admin/login
  API        : http://localhost:4000  (OTP codes print in the [api] log)
  OWNER      : sign in with the owner account you created (TOTP on first login)
══════════════════════════════════════════════`);
