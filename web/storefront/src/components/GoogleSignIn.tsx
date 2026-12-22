'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button, ErrorState } from '@bizgo/ui-web';
import { ApiError } from '@bizgo/contracts';
import { browserApi } from '@/lib/api';
import { afterSignIn } from '@/lib/cart-store';
import { errorKey } from '@/lib/errors';
import {
  classifyGoogleError,
  forgetFirebaseSession,
  googleSignInAvailable,
  signInWithGoogle,
} from '@/lib/firebase';
import { useNotify } from '@/lib/use-notify';

function GoogleLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path
        fill="#EA4335"
        d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.2 5.5-4.7 7.2l7.6 5.9c4.4-4.1 6.9-10.1 6.9-17.6z"
      />
      <path
        fill="#FBBC05"
        d="M10.5 28.7c-.5-1.5-.8-3-.8-4.7s.3-3.2.8-4.7l-7.9-6.1C.9 16.5 0 20.1 0 24s.9 7.5 2.6 10.8l7.9-6.1z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"
      />
    </svg>
  );
}

/**
 * "Continue with Google". One flow for login and sign-up: the API tells us when this is a first visit
 * (CONSENT_REQUIRED) and only then do we ask for the terms checkbox and resend the same token.
 * Renders nothing when Firebase is not configured for this environment.
 */
export function GoogleSignIn() {
  const t = useTranslations('auth');
  const tt = useTranslations();
  const router = useRouter();
  const notify = useNotify();
  const [busy, setBusy] = useState(false);
  const [pendingToken, setPendingToken] = useState<string | null>(null);
  const [terms, setTerms] = useState(false);
  const [termsError, setTermsError] = useState(false);
  const [message, setMessage] = useState<{ text: string; requestId?: string } | null>(null);

  if (!googleSignInAvailable) return null;

  async function finish(idToken: string, acceptTerms: boolean) {
    const r = await browserApi().auth.firebase({
      idToken,
      ...(acceptTerms ? { acceptTerms } : {}),
    });
    void forgetFirebaseSession();
    notify.ok('loginOk', { name: r.user.displayName });
    await afterSignIn(notify);
    // only same-site relative paths are honoured (no open redirect)
    const next = new URLSearchParams(window.location.search).get('next');
    router.push(next && /^\/(?!\/)/.test(next) ? next : '/tai-khoan');
  }

  async function start() {
    setBusy(true);
    setMessage(null);
    let idToken: string;
    try {
      idToken = await signInWithGoogle();
    } catch (e) {
      const kind = classifyGoogleError(e);
      if (kind !== 'silent') setMessage({ text: t(`google.${kind}`) });
      setBusy(false);
      return;
    }
    try {
      await finish(idToken, false);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'CONSENT_REQUIRED') {
        setPendingToken(idToken);
      } else {
        void forgetFirebaseSession();
        const { key, requestId } = errorKey(e);
        setMessage({ text: tt(key), ...(requestId ? { requestId } : {}) });
        notify.fail(e);
      }
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!pendingToken) return;
    if (!terms) {
      setTermsError(true);
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      await finish(pendingToken, true);
    } catch (e) {
      const { key, requestId } = errorKey(e);
      setMessage({ text: tt(key), ...(requestId ? { requestId } : {}) });
      setPendingToken(null);
      notify.fail(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-5">
      <div className="mb-4 flex items-center gap-3 text-xs text-muted" aria-hidden="true">
        <span className="h-px flex-1 bg-line" />
        {t('google.or')}
        <span className="h-px flex-1 bg-line" />
      </div>
      {message ? (
        <div className="mb-3">
          <ErrorState
            title={message.text}
            {...(message.requestId ? { requestId: message.requestId } : {})}
          />
        </div>
      ) : null}
      {pendingToken ? (
        <div
          className="rounded-control border border-line p-4"
          role="group"
          aria-labelledby="g-title"
        >
          <p id="g-title" className="mb-2 mt-0 text-sm font-bold">
            {t('google.newTitle')}
          </p>
          <p className="mb-3 mt-0 text-[13px]">{t('google.newText')}</p>
          <label className="flex items-start gap-2 text-[13px]">
            <input
              type="checkbox"
              checked={terms}
              onChange={(e) => {
                setTerms(e.target.checked);
                setTermsError(false);
              }}
              className="mt-1 h-5 w-5 shrink-0"
              aria-describedby={termsError ? 'g-terms-error' : undefined}
            />
            <span>{t('acceptTerms')}</span>
          </label>
          {termsError ? (
            <p id="g-terms-error" role="alert" className="mt-1 text-xs font-semibold text-danger">
              {t('termsRequired')}
            </p>
          ) : null}
          <div className="mt-3 flex gap-2">
            <Button onClick={confirm} loading={busy} className="flex-1">
              {t('google.confirm')}
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setPendingToken(null);
                setTerms(false);
              }}
            >
              {t('google.cancel')}
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="secondary" onClick={start} loading={busy} className="w-full">
          <span className="inline-flex items-center justify-center gap-2">
            <GoogleLogo />
            {t('google.continue')}
          </span>
        </Button>
      )}
    </div>
  );
}
