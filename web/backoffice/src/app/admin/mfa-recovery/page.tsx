'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { isEmail, type MfaRecoveryStatus } from '@bizgo/contracts';
import { Button, Field, Loader, TextInput } from '@bizgo/ui-web';
import { PasswordInput } from '@/components/PasswordInput';
import { Shell } from '@/components/AuthGate';
import { backofficeApi, errorKey } from '@/lib/api';

/**
 * Lost authenticator and recovery codes (ADR-0031). Without `?token=` the person starts a recovery with e-mail +
 * password. With the token from the warning e-mail they see its state, can cancel it any time, and once the waiting
 * period has passed confirm it with the password again. The API decides every rule; this screen only shows them.
 */
export default function MfaRecoveryPage() {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    setToken(new URLSearchParams(window.location.search).get('token'));
  }, []);
  if (token === undefined) return null;
  return token ? <TokenView token={token} /> : <RequestView />;
}

function BackLink({ label }: { label: string }) {
  return (
    <p className="mb-0 mt-4 text-center text-[13px]">
      <Link href="/admin/login" className="font-semibold text-green underline">
        {label}
      </Link>
    </p>
  );
}

function RequestView() {
  const t = useTranslations('mfaRecovery');
  const te = useTranslations();
  const api = useMemo(() => backofficeApi('ADMIN'), []);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  async function submit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    const identity = String(f.get('identity') ?? '').trim();
    const password = String(f.get('password') ?? '');
    const errs: Record<string, string> = {};
    if (!isEmail(identity)) errs.identity = t('emailInvalid');
    if (!password) errs.password = t('passwordRequired');
    setErrors(errs);
    setError(null);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      await api.auth.mfaRecoveryRequest({ identity, password });
      setSent(true);
    } catch (e) {
      setError(te(errorKey(e).key));
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <Shell title={t('sentTitle')}>
        <p className="mt-0 text-[14px]">{t('sentText')}</p>
        <BackLink label={t('back')} />
      </Shell>
    );
  }
  return (
    <Shell title={t('title')}>
      <p className="mb-4 mt-0 text-[13px]">{t('text')}</p>
      <form onSubmit={submit} noValidate>
        {error ? (
          <p role="alert" className="mb-3 font-semibold text-danger">
            {error}
          </p>
        ) : null}
        <Field id="mfarec-email" label={t('email')} error={errors.identity}>
          {(a) => (
            <TextInput
              {...a}
              name="identity"
              type="email"
              autoComplete="username"
              maxLength={254}
            />
          )}
        </Field>
        <Field id="mfarec-password" label={t('password')} error={errors.password}>
          {(a) => <PasswordInput {...a} name="password" autoComplete="current-password" />}
        </Field>
        <Button type="submit" loading={busy} className="w-full">
          {t('submit')}
        </Button>
      </form>
      <BackLink label={t('back')} />
    </Shell>
  );
}

function TokenView({ token }: { token: string }) {
  const t = useTranslations('mfaRecovery');
  const te = useTranslations();
  const api = useMemo(() => backofficeApi('ADMIN'), []);
  const [status, setStatus] = useState<MfaRecoveryStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<'reset' | 'cancelled' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pwError, setPwError] = useState<string | undefined>();

  const load = useCallback(async () => {
    try {
      setStatus(await api.auth.mfaRecoveryStatus({ token }));
    } catch (e) {
      setError(te(errorKey(e).key));
    }
  }, [api, token, te]);
  useEffect(() => {
    void load();
  }, [load]);

  async function cancel() {
    setBusy(true);
    setError(null);
    try {
      await api.auth.mfaRecoveryCancel({ token });
      setDone('cancelled');
    } catch (e) {
      setError(te(errorKey(e).key));
    } finally {
      setBusy(false);
    }
  }

  async function complete(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const password = String(new FormData(ev.currentTarget).get('password') ?? '');
    setError(null);
    if (!password) {
      setPwError(t('passwordRequired'));
      return;
    }
    setPwError(undefined);
    setBusy(true);
    try {
      await api.auth.mfaRecoveryComplete({ token, password });
      setDone('reset');
    } catch (e) {
      setError(te(errorKey(e).key));
      void load();
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <Shell title={done === 'reset' ? t('resetTitle') : t('cancelledTitle')}>
        <p className="mt-0 text-[14px]">{done === 'reset' ? t('resetText') : t('cancelledText')}</p>
        <BackLink label={t('goLogin')} />
      </Shell>
    );
  }
  if (!status) {
    return (
      <Shell title={t('statusTitle')}>
        {error ? (
          <p role="alert" className="font-semibold text-danger">
            {error}
          </p>
        ) : (
          <Loader variant="section" />
        )}
        <BackLink label={t('back')} />
      </Shell>
    );
  }

  const when = status.readyAt ? new Date(status.readyAt).toLocaleString('vi-VN') : '';
  const closed = ['COMPLETED', 'CANCELLED', 'EXPIRED', 'INVALID'] as const;
  if ((closed as readonly string[]).includes(status.state)) {
    return (
      <Shell title={t('statusTitle')}>
        <p className="mt-0 text-[14px]">{t(`state_${status.state}`)}</p>
        <BackLink label={t('goLogin')} />
      </Shell>
    );
  }
  return (
    <Shell title={t('statusTitle')}>
      <p className="mt-0 text-[14px]">
        {status.state === 'WAITING' ? t('waiting', { when }) : t('ready')}
      </p>
      {error ? (
        <p role="alert" className="mb-3 font-semibold text-danger">
          {error}
        </p>
      ) : null}
      {status.state === 'READY' ? (
        <form onSubmit={complete} noValidate>
          <Field id="mfarec-confirm" label={t('password')} hint={t('confirmHint')} error={pwError}>
            {(a) => <PasswordInput {...a} name="password" autoComplete="current-password" />}
          </Field>
          <Button type="submit" loading={busy} className="w-full">
            {t('confirm')}
          </Button>
        </form>
      ) : null}
      <Button
        type="button"
        variant="ghost"
        onClick={() => void cancel()}
        disabled={busy}
        className="mt-3 w-full"
      >
        {t('cancel')}
      </Button>
      <BackLink label={t('back')} />
    </Shell>
  );
}
