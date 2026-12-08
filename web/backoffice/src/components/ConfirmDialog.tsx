'use client';

import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { Button } from '@bizgo/ui-web';

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]';

/**
 * Small modal for destructive/state-changing confirmations, also used for short forms (the first field
 * gets focus). Esc and the backdrop cancel; focus is trapped and restored. `hideCancel` turns it into an
 * acknowledgement (a one-time secret was shown: there is nothing to cancel).
 */
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  cancelLabel,
  tone = 'primary',
  busy,
  hideCancel,
  onConfirm,
  onCancel,
}: {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  tone?: 'primary' | 'orange';
  busy?: boolean;
  hideCancel?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const field = boxRef.current?.querySelector<HTMLElement>(
      'input:not([disabled]), select:not([disabled])',
    );
    (field ?? cancelRef.current ?? boxRef.current?.querySelector<HTMLElement>('button'))?.focus();
    return () => prev?.focus?.();
  }, []);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape' && !busy) {
      e.stopPropagation();
      onCancel();
      return;
    }
    if (e.key !== 'Tab') return;
    const els = boxRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE);
    if (!els || els.length === 0) return;
    const first = els[0] as HTMLElement;
    const last = els[els.length - 1] as HTMLElement;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="presentation">
      <div
        className="absolute inset-0 bg-[#10241899]"
        onClick={() => (busy ? undefined : onCancel())}
        aria-hidden="true"
      />
      <div
        ref={boxRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="cd-title"
        onKeyDown={onKeyDown}
        className="relative w-full max-w-md rounded-card bg-surface p-5 shadow-[0_20px_60px_#10241840]"
      >
        <h2 id="cd-title" className="m-0 text-lg font-extrabold">
          {title}
        </h2>
        <div className="mt-2 text-[14px] text-ink">{children}</div>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          {hideCancel ? null : (
            <button
              ref={cancelRef}
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="inline-flex min-h-tap items-center justify-center rounded-control border border-line bg-surface px-4 py-2 text-[13px] font-bold hover:bg-green-soft disabled:opacity-60"
            >
              {cancelLabel}
            </button>
          )}
          <Button variant={tone} loading={busy} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
