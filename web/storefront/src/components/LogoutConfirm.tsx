'use client';

import { useCallback, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { browserApi } from '@/lib/api';
import { markSignedIn } from '@/lib/cart-store';
import { CART_CHANGED } from '@/lib/guest-cart';
import { useNotify } from '@/lib/use-notify';
import { ConfirmDialog } from './ConfirmDialog';

/**
 * Sign-out always asks first. `ask()` opens the confirmation; only its confirm button calls the API.
 * Render `dialog` anywhere in the caller; `onDone` runs after the session is gone (even if the API call
 * failed, the customer asked to leave).
 */
export function useLogoutConfirm(onDone: () => void): { ask: () => void; dialog: ReactNode } {
  const t = useTranslations('logoutConfirm');
  const notify = useNotify();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const confirm = useCallback(async () => {
    setBusy(true);
    try {
      await browserApi().auth.logout();
      notify.ok('logoutOk');
    } catch (e) {
      notify.fail(e);
    } finally {
      markSignedIn(false);
      window.dispatchEvent(new Event(CART_CHANGED));
      setBusy(false);
      setOpen(false);
      onDone();
    }
  }, [notify, onDone]);

  const dialog = open ? (
    <ConfirmDialog
      title={t('title')}
      confirmLabel={t('confirm')}
      cancelLabel={t('cancel')}
      busy={busy}
      onConfirm={() => void confirm()}
      onCancel={() => setOpen(false)}
    >
      {t('text')}
    </ConfirmDialog>
  ) : null;

  return { ask: () => setOpen(true), dialog };
}
