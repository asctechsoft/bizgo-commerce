'use client';

import { useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { ApiError } from '@bizgo/contracts';
import { Button } from '@bizgo/ui-web';
import { errorKey } from '@/lib/api';
import { useBackoffice } from './AuthGate';
import { OtpBoxes } from './OtpBoxes';

/** Shows a failed admin call. STEP_UP_REQUIRED offers an inline MFA re-verification, then `onRetry`. */
export function ActionError({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const t = useTranslations();
  const { api } = useBackoffice();
  const [busy, setBusy] = useState(false);
  const [stepErr, setStepErr] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const k = errorKey(error);
  const stepUp = error instanceof ApiError && error.code === 'STEP_UP_REQUIRED';
  const details =
    error instanceof ApiError && error.code === 'SKU_NOT_READY'
      ? error.body.details.map((d) => String(d.message ?? d.item ?? ''))
      : [];

  async function verify(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (code.length < 6) return;
    setBusy(true);
    setStepErr(null);
    try {
      await api.auth.mfaVerify(code);
      onRetry?.();
    } catch (e2) {
      setStepErr(t(errorKey(e2).key));
      setCode('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      role="alert"
      className="my-3 rounded-control border border-[#f0c9c5] bg-[#fdf2f1] p-3 text-[13px]"
    >
      <strong className="text-danger">{t(k.key)}</strong>
      {details.length ? (
        <ul className="mb-0 mt-1 pl-5">
          {details.map((d, i) => (
            <li key={i}>{d}</li>
          ))}
        </ul>
      ) : null}
      {k.requestId && !stepUp ? (
        <p className="mb-0 mt-1 text-[11px] text-muted">
          {t('common.requestId')}: {k.requestId}
        </p>
      ) : null}
      {stepUp ? (
        <form onSubmit={verify} noValidate className="mt-3">
          <p className="mb-2 mt-0 font-bold">{t('stepUp.code')}</p>
          <OtpBoxes
            spread
            autoFocus
            value={code}
            onChange={setCode}
            disabled={busy}
            label={t('stepUp.code')}
            invalid={!!stepErr}
          />
          {stepErr ? (
            <p role="alert" className="mb-0 mt-2 font-semibold text-danger">
              {stepErr}
            </p>
          ) : null}
          <Button type="submit" loading={busy} disabled={code.length < 6} className="mt-3">
            {t('stepUp.submit')}
          </Button>
        </form>
      ) : null}
    </div>
  );
}
