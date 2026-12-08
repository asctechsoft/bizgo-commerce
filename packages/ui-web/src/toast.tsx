'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

export type ToastKind = 'success' | 'error' | 'info';
interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}
export interface ToastApi {
  success: (message: string) => void;
  error: (message: string) => void;
  info: (message: string) => void;
}

const MAX_VISIBLE = 4;
const DURATION_MS: Record<ToastKind, number> = { success: 4000, info: 4500, error: 7000 };

// Outside a provider (tests, isolated components) toasts are silently dropped instead of crashing.
const NOOP: ToastApi = { success: () => {}, error: () => {}, info: () => {} };
const ToastContext = createContext<ToastApi>(NOOP);

/** Fire-and-forget notifications: `const toast = useToast(); toast.success('Đã lưu')`. */
export function useToast(): ToastApi {
  return useContext(ToastContext);
}

const STYLE: Record<ToastKind, { bar: string; icon: string; glyph: string; label: string }> = {
  success: {
    bar: 'bg-[#2fa24f]',
    icon: 'bg-[#e3f6e8] text-[#1c7a38]',
    glyph: '✓',
    label: 'Thành công',
  },
  error: { bar: 'bg-danger', icon: 'bg-[#fdecea] text-danger', glyph: '!', label: 'Lỗi' },
  info: {
    bar: 'bg-[#2f7fd0]',
    icon: 'bg-[#e6f1fc] text-[#1f5fa3]',
    glyph: 'i',
    label: 'Thông báo',
  },
};

function Toast({ item, onClose }: { item: ToastItem; onClose: (id: number) => void }) {
  const [paused, setPaused] = useState(false);
  const left = useRef(DURATION_MS[item.kind]);
  const started = useRef(0);

  useEffect(() => {
    if (paused) return;
    started.current = Date.now();
    const id = window.setTimeout(() => onClose(item.id), left.current);
    return () => {
      window.clearTimeout(id);
      left.current = Math.max(1200, left.current - (Date.now() - started.current));
    };
  }, [paused, item.id, onClose]);

  const s = STYLE[item.kind];
  return (
    <li
      role={item.kind === 'error' ? 'alert' : 'status'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="pointer-events-auto relative flex animate-bg-rise items-start gap-3 overflow-hidden rounded-[14px] border border-line bg-surface py-3 pl-4 pr-2 shadow-[0_12px_32px_#0f2d1c33]"
    >
      <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-1.5 ${s.bar}`} />
      <span
        aria-hidden="true"
        className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-[13px] font-extrabold ${s.icon}`}
      >
        {s.glyph}
      </span>
      <p className="m-0 min-w-0 flex-1 break-words py-0.5 text-[13px] font-semibold leading-snug text-ink">
        <span className="sr-only">{s.label}: </span>
        {item.message}
      </p>
      <button
        type="button"
        onClick={() => onClose(item.id)}
        aria-label="Đóng thông báo"
        className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted hover:bg-green-mint hover:text-ink"
      >
        <span aria-hidden="true">✕</span>
      </button>
    </li>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(1);

  const close = useCallback((id: number) => setItems((l) => l.filter((t) => t.id !== id)), []);
  const push = useCallback((kind: ToastKind, message: string) => {
    const text = message.trim();
    if (!text) return;
    setItems((l) => {
      // Same message already on screen: don't stack duplicates.
      if (l.some((t) => t.kind === kind && t.message === text)) return l;
      return [...l, { id: seq.current++, kind, message: text }].slice(-MAX_VISIBLE);
    });
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      success: (m) => push('success', m),
      error: (m) => push('error', m),
      info: (m) => push('info', m),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <ul
        aria-label="Thông báo"
        className="pointer-events-none fixed inset-x-3 top-3 z-[200] m-0 flex list-none flex-col gap-2.5 p-0 sm:inset-x-auto sm:right-4 sm:top-4 sm:w-[380px]"
      >
        {items.map((item) => (
          <Toast key={item.id} item={item} onClose={close} />
        ))}
      </ul>
    </ToastContext.Provider>
  );
}
