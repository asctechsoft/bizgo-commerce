'use client';

import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { Button } from '@bizgo/ui-web';

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), a[href]';

/**
 * Small modal that asks before an action that is easy to trigger by accident (e.g. sign out).
 * Esc and the backdrop cancel; focus starts on the safe choice, is trapped, and is restored on close.
 */
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  cancelLabel,
  busy,
  onConfirm,
  onCancel,
}: {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    cancelRef.current?.focus();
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
        className="relative w-full max-w-md rounded-card bg-white p-5 shadow-[0_20px_60px_#10241840]"
      >
        <h2 id="cd-title" className="m-0 text-lg font-extrabold">
          {title}
        </h2>
        <div className="mt-2 text-[14px] text-ink">{children}</div>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            ref={cancelRef}
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="inline-flex min-h-tap items-center justify-center rounded-control border border-line bg-white px-4 py-2 text-[13px] font-bold hover:bg-green-mint disabled:opacity-60"
          >
            {cancelLabel}
          </button>
          <Button variant="orange" loading={busy} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
