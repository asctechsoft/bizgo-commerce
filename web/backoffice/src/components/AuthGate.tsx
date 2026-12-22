'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { useTranslations } from 'next-intl';
import { MfaQrCode } from './MfaQrCode';
import { OtpBoxes } from './OtpBoxes';
import {
  ApiError,
  checkIdentity,
  type ApiClient,
  type Realm,
  type SessionView,
} from '@bizgo/contracts';
import { Button, ErrorState, Field, Loader, TextInput } from '@bizgo/ui-web';
import { backofficeApi, errorKey } from '@/lib/api';
import { useNotify } from '@/lib/use-notify';
import { ChangePasswordForm } from './ChangePasswordForm';
import { ConfirmDialog } from './ConfirmDialog';
import { PasswordInput } from './PasswordInput';
import { ShellSkeleton } from './ShellSkeleton';

type BackRealm = Exclude<Realm, 'CUSTOMER'>;

interface Ctx {
  session: SessionView;
  api: ApiClient;
  logout: () => Promise<void>;
}
const SessionCtx = createContext<Ctx | null>(null);
export const useBackoffice = (): Ctx => {
  const c = useContext(SessionCtx);
  if (!c) throw new Error('useBackoffice outside AuthGate');
  return c;
};

const LOGIN_PATH: Record<BackRealm, string> = { ADMIN: '/admin/login', FACTORY: '/factory/login' };

/**
 * UX-only gate (the API enforces everything): loads the session, redirects to login, and blocks the app
 * until MFA is verified for roles that require it.
 */
export function AuthGate({ realm, children }: { realm: BackRealm; children: ReactNode }) {
  const router = useRouter();
  const notify = useNotify();
  const api = useMemo(() => backofficeApi(realm), [realm]);
  const [session, setSession] = useState<SessionView | null>(null);
  const [failure, setFailure] = useState<{ key: string; requestId?: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirmingLogout, setConfirmingLogout] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setFailure(null);
    try {
      setSession(await api.auth.session());
    } catch (e) {
      if (e instanceof ApiError && e.status === 401 && e.code !== 'MFA_REQUIRED') {
        router.replace(LOGIN_PATH[realm]);
        return;
      }
      setFailure(errorKey(e));
    } finally {
      setLoading(false);
    }
  }, [api, realm, router]);

  useEffect(() => {
    void load();
  }, [load]);

  const doLogout = useCallback(async () => {
    setLoggingOut(true);
    try {
      await api.auth.logout();
      notify.ok('logoutOk');
    } catch (e) {
      notify.fail(e);
    } finally {
      setConfirmingLogout(false);
      setLoggingOut(false);
      router.replace(LOGIN_PATH[realm]);
    }
  }, [api, realm, router, notify]);

  // Every "Đăng xuất" button asks first; nothing signs out on a single click.
  const logout = useCallback(async () => setConfirmingLogout(true), []);

  const t = useTranslations();
  const logoutDialog = confirmingLogout ? (
    <ConfirmDialog
      title={t('common.logoutConfirmTitle')}
      confirmLabel={t('common.logout')}
      cancelLabel={t('common.logoutStay')}
      busy={loggingOut}
      onConfirm={() => void doLogout()}
      onCancel={() => setConfirmingLogout(false)}
    >
      {t('common.logoutConfirmText')}
    </ConfirmDialog>
  ) : null;
  if (loading) {
    return realm === 'ADMIN' ? (
      <ShellSkeleton label={t('common.loading')} brandSub={t('nav.brandSub')} />
    ) : (
      <Loader variant="page" label={t('common.loading')} />
    );
  }
  if (failure) {
    return (
      <div className="mx-auto max-w-xl p-8">
        <ErrorState
          title={t('errors.title')}
          description={t(failure.key)}
          {...(failure.requestId ? { requestId: failure.requestId } : {})}
          action={<Button onClick={() => void load()}>{t('common.retry')}</Button>}
        />
      </div>
    );
  }
  if (!session) return null;
  // A temporary password (new account or reset by the owner) must be replaced before anything else,
  // MFA enrolment included. The API refuses every other call until then.
  if (session.user.mustChangePassword) {
    return (
      <>
        <ForcedPasswordPanel api={api} onDone={() => void load()} onLogout={logout} />
        {logoutDialog}
      </>
    );
  }
  if (session.mfa.required && !session.mfa.verified) {
    return (
      <>
        <MfaPanel
          api={api}
          enrolled={session.mfa.enrolled}
          onDone={() => void load()}
          onLogout={logout}
        />
        {logoutDialog}
      </>
    );
  }
  return (
    <SessionCtx.Provider value={{ session, api, logout }}>
      {children}
      {logoutDialog}
    </SessionCtx.Provider>
  );
}

export function Shell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto my-10 w-full max-w-[480px] rounded-card border border-line bg-surface p-6 shadow-card sm:p-8">
      <h1 className="mb-5 mt-0 text-2xl font-extrabold">{title}</h1>
      {children}
    </main>
  );
}

function ForcedPasswordPanel({
  api,
  onDone,
  onLogout,
}: {
  api: ApiClient;
  onDone: () => void;
  onLogout: () => void;
}) {
  const t = useTranslations('password');
  const te = useTranslations();
  return (
    <Shell title={t('forcedTitle')}>
      <p className="mt-0 text-[13px]">{t('forcedText')}</p>
      <ChangePasswordForm api={api} forced onDone={onDone} />
      <Button variant="ghost" className="mt-3 w-full" onClick={onLogout}>
        {te('common.logout')}
      </Button>
    </Shell>
  );
}

function MfaPanel({
  api,
  enrolled,
  onDone,
  onLogout,
}: {
  api: ApiClient;
  enrolled: boolean;
  onDone: () => void;
  onLogout: () => void;
}) {
  const t = useTranslations('mfa');
  const te = useTranslations();
  const [secret, setSecret] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [recovery, setRecovery] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [useRecovery, setUseRecovery] = useState(false);
  const recoveryMode = enrolled && !secret && useRecovery;

  async function copyKey(key: string) {
    try {
      await navigator.clipboard.writeText(key);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard can be blocked; the key is visible anyway */
    }
  }

  async function start() {
    setBusy(true);
    setError(null);
    try {
      setSecret(await api.auth.mfaEnroll());
    } catch (e) {
      setError(te(errorKey(e).key));
    } finally {
      setBusy(false);
    }
  }

  async function verify(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const entered = code.trim();
    setBusy(true);
    setError(null);
    try {
      const r = await api.auth.mfaVerify(entered);
      if (r.recoveryCodes) setRecovery(r.recoveryCodes);
      else onDone();
    } catch (e) {
      setError(te(errorKey(e).key));
      setCode('');
    } finally {
      setBusy(false);
    }
  }

  if (recovery) {
    return (
      <Shell title={t('recoveryTitle')}>
        <p>{t('recoveryText')}</p>
        <ul className="grid grid-cols-2 gap-2 rounded-control bg-green-soft p-3 font-mono text-[13px]">
          {recovery.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <Button className="mt-4 w-full" onClick={onDone}>
          {t('recoveryDone')}
        </Button>
      </Shell>
    );
  }

  const needEnroll = !enrolled && !secret;
  const logoutButton = (
    <Button variant="ghost" className="w-full" onClick={onLogout} disabled={busy}>
      {te('common.logout')}
    </Button>
  );
  const errorLine = error ? (
    <p role="alert" className="mb-3 text-center font-semibold text-danger">
      {error}
    </p>
  ) : null;

  return (
    <MfaFrame title={t('title')} wide={!!secret}>
      <p className="mx-auto mb-5 mt-0 max-w-[560px] text-center text-[14px] text-muted">
        {needEnroll || secret ? t('enrollText') : t('verifyText')}
      </p>
      {errorLine}
      {needEnroll ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Button onClick={start} loading={busy} className="w-full">
            {t('enrollStart')}
          </Button>
          {logoutButton}
        </div>
      ) : (
        <form onSubmit={verify} noValidate>
          {secret ? (
            <>
              <div className="mb-5 flex flex-col items-center gap-5 rounded-card bg-green-soft p-4 sm:flex-row sm:items-center sm:gap-6 sm:p-5">
                <MfaQrCode value={secret.otpauthUrl} alt={t('qrAlt')} />
                <div className="w-full min-w-0 sm:border-l sm:border-line sm:pl-6">
                  <h2 className="m-0 text-[17px] font-extrabold">{t('setupTitle')}</h2>
                  <ol className="m-0 mt-3 grid list-none gap-2 p-0 text-[13px]">
                    {(['step1', 'step2'] as const).map((k, i) => (
                      <li key={k} className="flex items-start gap-3">
                        <span
                          aria-hidden="true"
                          className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-green-mint text-[12px] font-bold text-green"
                        >
                          {i + 1}
                        </span>
                        <span>{t(k)}</span>
                      </li>
                    ))}
                  </ol>
                  <div className="mt-3 flex items-center justify-between gap-3 rounded-control border border-line bg-surface px-3 py-2">
                    <code
                      aria-label={t('secret')}
                      className="break-all font-mono text-[15px] font-bold tracking-wider text-green-deep"
                    >
                      {secret.secret.replace(/(.{4})(?=.)/g, '$1 ')}
                    </code>
                    <button
                      type="button"
                      onClick={() => void copyKey(secret.secret)}
                      aria-label={copied ? t('copied') : t('copyKey')}
                      title={copied ? t('copied') : t('copyKey')}
                      className="grid h-9 w-9 shrink-0 place-items-center rounded-control text-green transition hover:bg-green-mint"
                    >
                      {copied ? (
                        <svg
                          width="18"
                          height="18"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M5 12.5l4.5 4.5L19 7.5" />
                        </svg>
                      ) : (
                        <svg
                          width="18"
                          height="18"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <rect x="9" y="9" width="11" height="11" rx="2" />
                          <path d="M5 15V6a2 2 0 0 1 2-2h9" />
                        </svg>
                      )}
                    </button>
                  </div>
                  <p className="mb-0 mt-2 text-[12px] text-muted">
                    {t('secretNote')}{' '}
                    <a className="text-green underline" href={secret.otpauthUrl}>
                      {t('otpauth')}
                    </a>
                  </p>
                </div>
              </div>
              <p className="mb-3 mt-0 text-center text-[13px] font-bold">{t('enterCode')}</p>
              <OtpBoxes
                autoFocus
                value={code}
                onChange={setCode}
                disabled={busy}
                label={t('code')}
                invalid={!!error}
              />
            </>
          ) : (
            <>
              {recoveryMode ? (
                <Field id="mfa-code" label={t('recoveryLabel')} hint={t('recoveryHint')}>
                  {(a) => (
                    <TextInput
                      {...a}
                      name="code"
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      autoComplete="off"
                      autoCapitalize="characters"
                      placeholder="XXXXX-XXXXX"
                      autoFocus
                      maxLength={11}
                    />
                  )}
                </Field>
              ) : (
                <>
                  <p className="mb-2 mt-0 text-[15px] font-bold">{t('code')}</p>
                  <OtpBoxes
                    spread
                    autoFocus
                    value={code}
                    onChange={setCode}
                    disabled={busy}
                    label={t('code')}
                    invalid={!!error}
                  />
                </>
              )}
              <p className="mb-0 mt-3 text-center text-[13px]">
                <button
                  type="button"
                  onClick={() => {
                    setUseRecovery((v) => !v);
                    setCode('');
                    setError(null);
                  }}
                  className="font-semibold text-green underline"
                >
                  {recoveryMode ? t('useTotp') : t('useRecovery')}
                </button>
              </p>
            </>
          )}
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <Button
              type="submit"
              loading={busy}
              disabled={!recoveryMode && code.length < 6}
              className="w-full"
            >
              {t('submit')}
            </Button>
            {logoutButton}
          </div>
          {enrolled && !secret ? (
            <p className="mb-0 mt-4 text-center text-[13px]">
              <Link href="/admin/mfa-recovery" className="font-semibold text-green underline">
                {t('lost')}
              </Link>
            </p>
          ) : null}
        </form>
      )}
    </MfaFrame>
  );
}

/** Centered card for the two-factor step: shield badge, title flanked by rules, wider once the QR is shown. */
function MfaFrame({
  title,
  wide,
  children,
}: {
  title: string;
  wide: boolean;
  children: ReactNode;
}) {
  return (
    <main
      className={`mx-auto my-10 w-full rounded-card border border-line bg-surface p-6 shadow-card sm:p-8 ${
        wide ? 'max-w-[720px]' : 'max-w-[520px]'
      }`}
    >
      <div className="mb-3 grid place-items-center">
        <span className="grid h-16 w-16 place-items-center rounded-card bg-green-mint text-green">
          <svg
            width="34"
            height="34"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3z" />
            <rect x="9.2" y="10.5" width="5.6" height="4.6" rx="1" />
            <path d="M10.2 10.5V9a1.8 1.8 0 0 1 3.6 0v1.5" />
          </svg>
        </span>
      </div>
      <div className="mb-3 flex items-center gap-4">
        <span
          aria-hidden="true"
          className="h-px flex-1 bg-gradient-to-r from-transparent to-line"
        />
        <h1 className="m-0 text-center text-2xl font-extrabold">{title}</h1>
        <span
          aria-hidden="true"
          className="h-px flex-1 bg-gradient-to-l from-transparent to-line"
        />
      </div>
      {children}
    </main>
  );
}

export function LoginPanel({
  realm,
  title,
  redirectTo,
  forgotHref,
}: {
  realm: BackRealm;
  title: string;
  redirectTo: string;
  /** Where "Forgot password?" leads; omitted when the realm has no self-service recovery screen. */
  forgotHref?: string;
}) {
  const t = useTranslations('login');
  const te = useTranslations();
  const router = useRouter();
  const notify = useNotify();
  const api = useMemo(() => backofficeApi(realm), [realm]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});

  // Already signed in (the session is valid for 24 h): go straight in instead of asking for the password again.
  // `session()` renews an expired access token by itself; any failure simply leaves the form on screen.
  useEffect(() => {
    let alive = true;
    api.auth.session().then(
      () => {
        if (alive) router.replace(redirectTo);
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [api, router, redirectTo]);

  async function submit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    const identity = String(f.get('identity') ?? '').trim();
    const password = String(f.get('password') ?? '');
    const errs: Record<string, string> = {};
    const idProblem = checkIdentity(identity);
    if (idProblem) errs.identity = t(idProblem);
    if (!password) errs.password = t('required');
    setFieldErr(errs);
    if (Object.keys(errs).length) {
      notify.invalid();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.auth.login({ identity, password, realm });
      notify.ok('loginOk');
      router.replace(redirectTo);
    } catch (e) {
      setError(te(errorKey(e).key));
      notify.fail(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Shell title={title}>
      <form onSubmit={submit} noValidate>
        {error ? (
          <p role="alert" className="mb-3 font-semibold text-danger">
            {error}
          </p>
        ) : null}
        <Field id="identity" label={t('identity')} error={fieldErr.identity}>
          {(a) => <TextInput {...a} name="identity" autoComplete="username" maxLength={254} />}
        </Field>
        <Field id="password" label={t('password')} error={fieldErr.password}>
          {(a) => <PasswordInput {...a} name="password" autoComplete="current-password" />}
        </Field>
        <Button type="submit" loading={busy} className="w-full">
          {t('submit')}
        </Button>
        {forgotHref ? (
          <p className="mb-0 mt-4 text-center text-[13px]">
            <Link href={forgotHref} className="font-semibold text-green underline">
              {t('forgot')}
            </Link>
          </p>
        ) : null}
      </form>
    </Shell>
  );
}
