'use client';

import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { ApiError } from '@bizgo/contracts';
import { useToast } from '@bizgo/ui-web/toast';
import { errorKey } from './api';

/** Toast helpers: `notify.ok('contentSaved')` shows messages.toast.contentSaved; `notify.fail(err)` explains a failure. */
export function useNotify() {
  const toast = useToast();
  const t = useTranslations();
  return useMemo(
    () => ({
      ok: (key: string) => toast.success(t(`toast.${key}`)),
      invalid: () => toast.error(t('toast.formInvalid')),
      info: (message: string) => toast.info(message),
      fail: (e: unknown) => {
        // The inline MFA step-up form already handles this one; a toast would only add noise.
        if (e instanceof ApiError && e.code === 'STEP_UP_REQUIRED') return;
        const specific =
          e instanceof ApiError &&
          (e.code === 'VALIDATION_ERROR' || e.code === 'INVALID_STATE_TRANSITION') &&
          e.body.message
            ? e.body.message
            : null;
        toast.error(specific ?? t(errorKey(e).key));
      },
    }),
    [toast, t],
  );
}
