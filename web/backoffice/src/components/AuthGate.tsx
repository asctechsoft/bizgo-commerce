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
import {
  ApiError,
  checkIdentity,
  type ApiClient,
  type Realm,
  type SessionSummary,
} from '@bizgo/contracts';
import { Button, ErrorState, Field, Loader, TextInput } from '@bizgo/ui-web';
import { backofficeApi, errorKey } from '@/lib/api';
import { useNotify } from '@/lib/use-notify';
import { ChangePasswordForm } from './ChangePasswordForm';
import { PasswordInput } from './PasswordInput';

type BackRealm = Exclude<Realm, 'CUSTOMER'>;

interface Ctx {
  session: SessionSummary;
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
  const [session, setSession] = useState<SessionSummary | null>(null);
  const [failure, setFailure] = useState<{ key: string; requestId?: string } | null>(null);
  const [loading, setLoading] = useState(true);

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

  const logout = useCallback(async () => {
    try {
      await api.auth.logout();
      notify.ok('logoutOk');
    } catch (e) {
      notify.fail(e);
    } finally {
      router.replace(LOGIN_PATH[realm]);
    }
  }, [api, realm, router, notify]);

  const t = useTranslations();
  if (loading) {
    return <Loader variant="page" label={t('common.loading')} />;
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
    return <ForcedPasswordPanel api={api} onDone={() => void load()} onLogout={logout} />;
  }
  if (session.mfa.required && !session.mfa.verified) {
    return (
      <MfaPanel
        api={api}
        enrolled={session.mfa.enrolled}
        onDone={() => void load()}
        onLogout={logout}
      />
    );
  }
  return <SessionCtx.Provider value={{ session, api, logout }}>{children}</SessionCtx.Provider>;
}

export function Shell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto my-10 w-full max-w-[480px] rounded-card border border-line bg-white p-6 shadow-card sm:p-8">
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
    const code = String(new FormData(ev.currentTarget).get('code') ?? '').trim();
    setBusy(true);
    setError(null);
    try {
      const r = await api.auth.mfaVerify(code);
      if (r.recoveryCodes) setRecovery(r.recoveryCodes);
      else onDone();
    } catch (e) {
      setError(te(errorKey(e).key));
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
  return (
    <Shell title={t('title')}>
      <p className="text-[13px]">{needEnroll || secret ? t('enrollText') : t('verifyText')}</p>
      {error ? (
        <p role="alert" className="mb-3 font-semibold text-danger">
          {error}
        </p>
      ) : null}
      {needEnroll ? (
        <Button onClick={start} loading={busy} className="w-full">
          {t('enrollStart')}
        </Button>
      ) : (
        <>
          {secret ? (
            <div className="mb-4 rounded-control bg-green-soft p-3 text-[13px]">
              <strong>{t('secret')}</strong>
              <code className="mt-1 block break-all font-mono text-[14px]">{secret.secret}</code>
              <a className="mt-2 inline-block text-green underline" href={secret.otpauthUrl}>
                {t('otpauth')}
              </a>
            </div>
          ) : null}
          <form onSubmit={verify} noValidate>
            <Field id="mfa-code" label={t('code')}>
              {(a) => (
                <TextInput
                  {...a}
                  name="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={11}
                />
              )}
            </Field>
            <Button type="submit" loading={busy} className="w-full">
              {t('submit')}
            </Button>
          </form>
        </>
      )}
      <Button variant="ghost" className="mt-3 w-full" onClick={onLogout}>
        {te('common.logout')}
      </Button>
    </Shell>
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
