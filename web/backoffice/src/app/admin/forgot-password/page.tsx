'use client';

import Link from 'next/link';
import { useMemo, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { isEmail } from '@bizgo/contracts';
import { Button, Field, TextInput } from '@bizgo/ui-web';
import { Shell } from '@/components/AuthGate';
import { backofficeApi, errorKey } from '@/lib/api';

/**
 * Staff ask for a password recovery link. The API never says whether the e-mail exists, so the confirmation
 * is identical either way. Delivery needs an e-mail/SMS provider (decision D15): until one is configured the
 * API answers 503 and this screen says so instead of pretending a message was sent.
 */
export default function ForgotPasswordPage() {
  const t = useTranslations('forgot');
  const te = useTranslations();
  const api = useMemo(() => backofficeApi('ADMIN'), []);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);

  async function submit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const identity = String(new FormData(ev.currentTarget).get('identity') ?? '').trim();
    setError(null);
    if (!isEmail(identity)) {
      setFieldError(t('emailInvalid'));
      return;
    }
    setFieldError(undefined);
    setBusy(true);
    try {
      await api.auth.forgotPassword({ identity });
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
        <Link href="/admin/login" className="font-semibold text-green underline">
          {t('back')}
        </Link>
      </Shell>
    );
  }
  return (
    <Shell title={t('title')}>
      <p className="mt-0 text-[13px]">{t('text')}</p>
      <form onSubmit={submit} noValidate>
        {error ? (
          <p role="alert" className="mb-3 font-semibold text-danger">
            {error}
          </p>
        ) : null}
        <Field id="forgot-email" label={t('email')} error={fieldError}>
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
        <Button type="submit" loading={busy} className="w-full">
          {t('submit')}
        </Button>
      </form>
      <p className="mb-0 mt-4 text-center text-[13px]">
        <Link href="/admin/login" className="font-semibold text-green underline">
          {t('back')}
        </Link>
      </p>
    </Shell>
  );
}
