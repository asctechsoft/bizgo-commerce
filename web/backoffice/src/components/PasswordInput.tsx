'use client';

import { useState, type InputHTMLAttributes } from 'react';
import { useTranslations } from 'next-intl';
import { TextInput } from '@bizgo/ui-web';

/** Password field with a show/hide toggle (shared by login, change and reset screens). */
export function PasswordInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const t = useTranslations('password');
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <TextInput
        maxLength={128}
        {...props}
        type={shown ? 'text' : 'password'}
        className={`pr-12 ${props.className ?? ''}`}
      />
      <button
        type="button"
        onClick={() => setShown((v) => !v)}
        aria-label={shown ? t('hide') : t('show')}
        aria-pressed={shown}
        className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-r-control text-muted hover:text-ink"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          width="20"
          height="20"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
          <circle cx="12" cy="12" r="3" />
          {shown ? null : <path d="M3 3l18 18" />}
        </svg>
      </button>
    </div>
  );
}
