'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { ApiError, checkPassword } from '@bizgo/contracts';
import { Button, Field, TextInput } from '@bizgo/ui-web';
import { PasswordInput } from '@/components/PasswordInput';
import { PasswordStrength } from '@/components/PasswordStrength';
import { Shell } from '@/components/AuthGate';
import { backofficeApi } from '@/lib/api';
import { useNotify } from '@/lib/use-notify';

/** Landing page of the recovery link (`?token=…`). The token also can be pasted by hand. */
export default function ResetPasswordPage() {
  const t = useTranslations('reset');
  const tp = useTranslations('password');
  const notify = useNotify();
  const api = useMemo(() => backofficeApi('ADMIN'), []);
  const [token, setToken] = useState('');
  const [next, setNext] = useState('');
  const [fromLink, setFromLink] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  // Shown once the server says this account has two-factor authentication.
  const [needCode, setNeedCode] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get('token');
    if (fromUrl) {
      setToken(fromUrl);
      setFromLink(true);
    }
  }, []);

  async function submit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    const again = String(f.get('again') ?? '');
    const errs: Record<string, string> = {};
    if (token.trim().length < 20) errs.token = t('tokenInvalid');
    const problem = checkPassword(next, '');
    if (problem) errs.next = tp(problem);
    else if (again !== next) errs.again = tp('mismatch');
    const mfaCode = String(f.get('mfaCode') ?? '').trim();
    if (needCode && !mfaCode) errs.mfaCode = t('codeRequired');
    setErrors(errs);
    if (Object.keys(errs).length) {
      notify.invalid();
      return;
    }
    setBusy(true);
    try {
      await api.auth.resetPassword({
        token: token.trim(),
        newPassword: next,
        ...(mfaCode ? { mfaCode } : {}),
      });
      setDone(true);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'MFA_REQUIRED') {
        setNeedCode(true);
        setErrors({ mfaCode: t('codeRequired') });
      } else notify.fail(e);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <Shell title={t('doneTitle')}>
        <p className="mt-0 text-[14px]">{t('doneText')}</p>
        <Link href="/admin/login" className="font-semibold text-green underline">
          {t('goLogin')}
        </Link>
      </Shell>
    );
  }
  return (
    <Shell title={t('title')}>
      <form onSubmit={submit} noValidate>
        {fromLink ? null : (
          <Field id="reset-token" label={t('token')} hint={t('tokenHint')} error={errors.token}>
            {(a) => (
              <TextInput
                {...a}
                name="token"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                autoComplete="off"
                maxLength={200}
              />
            )}
          </Field>
        )}
        <Field id="reset-next" label={tp('next')} hint={tp('hint')} error={errors.next}>
          {(a) => (
            <PasswordInput
              {...a}
              name="next"
              autoComplete="new-password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
          )}
        </Field>
        <PasswordStrength value={next} />
        <Field id="reset-again" label={tp('again')} error={errors.again}>
          {(a) => <PasswordInput {...a} name="again" autoComplete="new-password" />}
        </Field>
        {needCode ? (
          <Field id="reset-mfa" label={t('code')} hint={t('codeHint')} error={errors.mfaCode}>
            {(a) => (
              <TextInput
                {...a}
                name="mfaCode"
                autoComplete="one-time-code"
                inputMode="text"
                maxLength={32}
              />
            )}
          </Field>
        ) : null}
        <Button type="submit" loading={busy} className="w-full">
          {t('submit')}
        </Button>
      </form>
    </Shell>
  );
}
