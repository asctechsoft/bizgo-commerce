'use client';

import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { useToast } from '@bizgo/ui-web/toast';
import { errorKey, serverMessage } from './errors';

/** Toast helpers: `notify.ok('cartAdded')` shows messages.toast.cartAdded; `notify.fail(err)` explains an API failure. */
export function useNotify() {
  const toast = useToast();
  const t = useTranslations();
  return useMemo(
    () => ({
      ok: (key: string, values?: Record<string, string | number>) =>
        toast.success(t(`toast.${key}`, values)),
      invalid: () => toast.error(t('toast.formInvalid')),
      info: (message: string) => toast.info(message),
      error: (message: string) => toast.error(message),
      fail: (e: unknown) => toast.error(serverMessage(e) ?? t(errorKey(e).key)),
    }),
    [toast, t],
  );
}
