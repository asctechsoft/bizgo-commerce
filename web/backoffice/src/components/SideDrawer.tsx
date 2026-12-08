'use client';

import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { IconClose } from '@/components/ProductBits';

/**
 * Right-hand quick-view panel shared by Products and Orders. A modal dialog: Esc and the backdrop close
 * it, Tab is trapped inside, focus returns to the opener, background scroll is locked.
 */
export function SideDrawer({
  title,
  closeLabel,
  onClose,
  children,
  footer,
  lead,
  widthClass = 'max-w-[480px]',
}: {
  title: string;
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  /** One line under the title, for panels that hold a form. */
  lead?: string;
  /** Tailwind max-width class of the panel. */
  widthClass?: string;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = overflow;
      prev?.focus?.();
    };
  }, []);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== 'Tab') return;
    const els = panelRef.current?.querySelectorAll<HTMLElement>(
      'a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])',
    );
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
    <div className="fixed inset-0 z-40" role="presentation">
      <div
        className="absolute inset-0 bg-[#10241880] backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
        data-no-print
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="sd-title"
        onKeyDown={onKeyDown}
        className={`absolute inset-y-0 right-0 flex w-full ${widthClass} flex-col bg-surface shadow-[-12px_0_40px_#10241826]`}
      >
        <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <h2 id="sd-title" className="m-0 text-xl font-extrabold">
              {title}
            </h2>
            {lead ? <p className="m-0 mt-1 text-[13px] text-muted">{lead}</p> : null}
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            data-no-print
            className="flex h-11 w-11 items-center justify-center rounded-full text-muted hover:bg-green-soft"
          >
            <IconClose className="h-5 w-5" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {children}
        </div>
        {footer ? (
          <footer data-no-print className="border-t border-line px-5 py-4">
            {footer}
          </footer>
        ) : null}
      </div>
    </div>
  );
}
