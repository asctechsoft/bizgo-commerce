'use client';

import { useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { checkPassword, type ApiClient } from '@bizgo/contracts';
import { Button, Field } from '@bizgo/ui-web';
import { useNotify } from '@/lib/use-notify';
import { PasswordInput } from './PasswordInput';
import { PasswordStrength } from './PasswordStrength';

/**
 * Change the signed-in user's password. Used on the forced screen (temporary password) and on "My account".
 * The API re-checks everything (policy, common passwords, current password); this only gives fast feedback.
 */
export function ChangePasswordForm({
  api,
  forced,
  onDone,
}: {
  api: ApiClient;
  forced?: boolean;
  onDone: () => void;
}) {
  const t = useTranslations('password');
  const notify = useNotify();
  const [busy, setBusy] = useState(false);
  const [nextValue, setNextValue] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function submit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const form = ev.currentTarget;
    const f = new FormData(form);
    const current = String(f.get('current') ?? '');
    const next = String(f.get('next') ?? '');
    const again = String(f.get('again') ?? '');
    const errs: Record<string, string> = {};
    if (!current) errs.current = t('required');
    const problem = checkPassword(next, '');
    if (problem) errs.next = t(problem);
    else if (next === current) errs.next = t('sameAsCurrent');
    if (!errs.next && again !== next) errs.again = t('mismatch');
    setErrors(errs);
    if (Object.keys(errs).length) {
      notify.invalid();
      return;
    }
    setBusy(true);
    try {
      await api.auth.changePassword({ currentPassword: current, newPassword: next });
      form.reset();
      notify.ok('passwordChanged');
      onDone();
    } catch (e) {
      notify.fail(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      <Field
        id="pw-current"
        label={forced ? t('currentTemp') : t('current')}
        error={errors.current}
      >
        {(a) => <PasswordInput {...a} name="current" autoComplete="current-password" />}
      </Field>
      <Field id="pw-next" label={t('next')} hint={t('hint')} error={errors.next}>
        {(a) => (
          <PasswordInput
            {...a}
            name="next"
            autoComplete="new-password"
            value={nextValue}
            onChange={(e) => setNextValue(e.target.value)}
          />
        )}
      </Field>
      <PasswordStrength value={nextValue} />
      <Field id="pw-again" label={t('again')} error={errors.again}>
        {(a) => <PasswordInput {...a} name="again" autoComplete="new-password" />}
      </Field>
      <Button type="submit" loading={busy} className="w-full">
        {forced ? t('forcedSubmit') : t('submit')}
      </Button>
    </form>
  );
}
