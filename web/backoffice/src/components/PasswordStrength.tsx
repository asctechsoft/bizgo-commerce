'use client';

import { useTranslations } from 'next-intl';
import { passwordStrength } from '@bizgo/contracts';

const BAR = { weak: 'bg-danger', medium: 'bg-orange', strong: 'bg-green' } as const;
const TEXT = { weak: 'text-danger', medium: 'text-orange-deep', strong: 'text-green' } as const;

/**
 * Three-segment strength meter under a "new password" field. Advisory only: the API policy decides what is
 * accepted, this just shows how the typed value compares (weak / medium / strong) and how to improve it.
 */
export function PasswordStrength({ value, identity = '' }: { value: string; identity?: string }) {
  const t = useTranslations('password.strength');
  if (!value) return null;
  const s = passwordStrength(value, identity);
  return (
    <div className="-mt-1 mb-3" role="status" aria-live="polite">
      <div className="flex gap-1.5" aria-hidden="true">
        {[1, 2, 3].map((i) => (
          <span
            key={i}
            className={`h-1.5 flex-1 rounded-full transition-colors ${i <= s.bars ? BAR[s.level] : 'bg-line'}`}
          />
        ))}
      </div>
      <p className="m-0 mt-1.5 text-[13px] text-muted">
        {t('label')}: <strong className={TEXT[s.level]}>{t(s.level)}</strong>
        {s.tip ? <span> · {t(s.tip)}</span> : null}
      </p>
    </div>
  );
}
