'use client';

import {
  Children,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';
import { NavIcon, type NavIconName } from './NavIcons';

interface Opt {
  value: string;
  label: string;
  count?: string;
  disabled: boolean;
}

type OptionProps = {
  value?: string | number;
  disabled?: boolean;
  children?: ReactNode;
  'data-count'?: string | number;
};

/** Plain text of an <option> body, which JSX may split into several nodes ("Name", " (", 5, ")"). */
function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (isValidElement(node)) return textOf((node.props as { children?: ReactNode }).children);
  return '';
}

/** Flattens <option> children (also inside fragments and mapped arrays) into a list. */
function readOptions(children: ReactNode, out: Opt[] = []): Opt[] {
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    const el = child as ReactElement<OptionProps>;
    if (el.type === 'option') {
      const p = el.props;
      const label = textOf(p.children);
      out.push({
        value: p.value === undefined ? label : String(p.value),
        label,
        ...(p['data-count'] !== undefined ? { count: String(p['data-count']) } : {}),
        disabled: !!p.disabled,
      });
    } else if (el.props?.children) {
      readOptions(el.props.children, out);
    }
  });
  return out;
}

const svg = {
  viewBox: '0 0 20 20',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  focusable: false,
};

type Pos = { left: number; width: number; top?: number; bottom?: number; maxHeight: number };

type Props = Omit<SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'children' | 'size'> & {
  onChange?: (e: ChangeEvent<HTMLSelectElement>) => void;
  /** <option> elements, exactly as for a native select. `data-count` adds the grey number pill. */
  children: ReactNode;
  /** Small tile icon shown in the field and before each option. */
  icon?: NavIconName;
  /** Width of its content instead of the full row (page-size pickers). */
  fit?: boolean;
};

/**
 * Drop-in replacement for the native select with the BizGo look: rounded field, green focus ring, a floating
 * list with the chosen row highlighted and ticked. Keyboard: arrows, Home/End, Enter/Space, Esc, type-ahead.
 * A hidden native select mirrors the value so forms, FormData and the browser's "required" check keep working.
 */
export function Select({
  children,
  icon,
  fit,
  className,
  value,
  defaultValue,
  onChange,
  name,
  id,
  disabled,
  required,
  ...aria
}: Props) {
  const uid = useId();
  const options = useMemo(() => readOptions(children), [children]);
  const [inner, setInner] = useState(String(defaultValue ?? ''));
  const current = value !== undefined ? String(value) : inner;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [pos, setPos] = useState<Pos | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: '', at: 0 });

  const selectable = options.filter((o) => !(o.disabled && o.value === ''));
  const chosen = options.find((o) => o.value === current && !(o.disabled && o.value === ''));
  const placeholder = options.find((o) => o.disabled && o.value === '')?.label ?? '';

  const place = useCallback(() => {
    const el = btn.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    const wanted = Math.min(320, selectable.length * 48 + 16);
    const up = below < wanted && above > below;
    const width = Math.max(r.width, 200);
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    setPos(
      up
        ? { left, width, bottom: window.innerHeight - r.top + 6, maxHeight: Math.min(320, above) }
        : { left, width, top: r.bottom + 6, maxHeight: Math.min(320, below) },
    );
  }, [selectable.length]);

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node;
      if (!btn.current?.contains(t) && !list.current?.contains(t)) setOpen(false);
    };
    const scrolled = (e: Event) => {
      if (!list.current?.contains(e.target as Node)) setOpen(false);
    };
    const close = () => setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('touchstart', away);
    window.addEventListener('scroll', scrolled, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('touchstart', away);
      window.removeEventListener('scroll', scrolled, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  useEffect(() => {
    if (open && active >= 0) {
      list.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
    }
  }, [open, active]);

  function openList() {
    if (disabled) return;
    const at = selectable.findIndex((o) => o.value === current);
    setActive(at >= 0 ? at : selectable.findIndex((o) => !o.disabled));
    setOpen(true);
  }

  function pick(o: Opt) {
    if (o.disabled) return;
    setOpen(false);
    btn.current?.focus();
    if (o.value === current) return;
    setInner(o.value);
    const target = { value: o.value, name: name ?? '', id: id ?? '' };
    onChange?.({ target, currentTarget: target } as unknown as ChangeEvent<HTMLSelectElement>);
  }

  function move(from: number, step: 1 | -1): number {
    for (let i = from + step; i >= 0 && i < selectable.length; i += step) {
      if (!selectable[i]?.disabled) return i;
    }
    return from;
  }

  function onKey(e: KeyboardEvent<HTMLButtonElement>) {
    if (disabled) return;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        openList();
      }
      return;
    }
    switch (e.key) {
      case 'Escape':
        e.preventDefault();
        setOpen(false);
        break;
      case 'Tab':
        setOpen(false);
        break;
      case 'ArrowDown':
        e.preventDefault();
        setActive((a) => move(a, 1));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setActive((a) => move(a, -1));
        break;
      case 'Home':
        e.preventDefault();
        setActive(move(-1, 1));
        break;
      case 'End':
        e.preventDefault();
        setActive(move(selectable.length, -1));
        break;
      case 'Enter':
      case ' ': {
        e.preventDefault();
        const o = selectable[active];
        if (o) pick(o);
        break;
      }
      default:
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const now = Date.now();
          typed.current.text = (now - typed.current.at > 700 ? '' : typed.current.text) + e.key;
          typed.current.at = now;
          const q = typed.current.text.toLowerCase();
          const hit = selectable.findIndex(
            (o) => !o.disabled && o.label.toLowerCase().startsWith(q),
          );
          if (hit >= 0) setActive(hit);
        }
    }
  }

  const tile = icon ? (
    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-control bg-green-soft text-green">
      <NavIcon name={icon} className="h-4 w-4" />
    </span>
  ) : null;

  return (
    <div className={fit ? 'relative inline-block' : 'relative block w-full'}>
      <button
        ref={btn}
        type="button"
        id={id}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${uid}-list` : undefined}
        aria-activedescendant={open && active >= 0 ? `${uid}-o${active}` : undefined}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onKey}
        {...(aria['aria-label'] ? { 'aria-label': aria['aria-label'] } : {})}
        {...(aria['aria-describedby'] ? { 'aria-describedby': aria['aria-describedby'] } : {})}
        {...(aria['aria-invalid'] ? { 'aria-invalid': aria['aria-invalid'] } : {})}
        className={`flex min-h-tap w-full items-center gap-2 rounded-control border bg-surface px-3 py-2 text-left text-[14px] text-ink transition-shadow disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-danger ${open ? 'border-green ring-4 ring-focus/40' : 'border-line'} focus-visible:border-green focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/40 ${className ?? ''}`}
      >
        {tile}
        <span className={`min-w-0 flex-1 truncate ${chosen ? '' : 'text-muted'}`}>
          {chosen ? chosen.label : placeholder}
        </span>
        <svg
          {...svg}
          className={`h-4 w-4 shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`}
        >
          <path d="M5 8l5 5 5-5" />
        </svg>
      </button>

      {open && pos ? (
        <ul
          ref={list}
          id={`${uid}-list`}
          role="listbox"
          aria-label={aria['aria-label'] ?? placeholder ?? undefined}
          style={{
            left: pos.left,
            width: pos.width,
            maxHeight: pos.maxHeight,
            ...(pos.top !== undefined ? { top: pos.top } : { bottom: pos.bottom }),
          }}
          className="fixed z-[60] m-0 list-none overflow-y-auto rounded-card border border-line bg-surface p-1.5 shadow-[0_16px_48px_rgba(24,75,44,0.18)]"
        >
          {selectable.map((o, i) => {
            const selected = o.value === current;
            const on = i === active;
            return (
              <li
                key={`${o.value}-${i}`}
                id={`${uid}-o${i}`}
                data-i={i}
                role="option"
                aria-selected={selected}
                aria-disabled={o.disabled || undefined}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(o)}
                className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-control px-3 py-2 text-[14px] ${o.disabled ? 'cursor-not-allowed text-muted opacity-60' : ''} ${selected ? 'bg-green-mint font-extrabold text-ink' : 'font-medium text-ink'} ${on && !selected && !o.disabled ? 'bg-green-soft' : ''} ${i > 0 && !selected && !on ? 'shadow-[inset_0_1px_0_rgb(var(--c-line)/0.7)]' : ''}`}
              >
                {tile}
                <span className="min-w-0 flex-1 truncate">{o.label}</span>
                {o.count !== undefined ? (
                  <span className="shrink-0 rounded-full bg-green-soft px-2 py-0.5 text-[12px] font-semibold text-muted">
                    {o.count}
                  </span>
                ) : null}
                {selected ? (
                  <span
                    aria-hidden="true"
                    className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-green text-white"
                  >
                    <svg {...svg} strokeWidth={3} className="h-3 w-3">
                      <path d="M4.5 10.5l3.5 3.5 7.5-8" />
                    </svg>
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {/* Mirror for forms: value, name and the browser's required check. Never focusable or announced. */}
      <select
        aria-hidden="true"
        tabIndex={-1}
        name={name}
        required={required}
        disabled={disabled}
        value={current}
        onChange={() => undefined}
        className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
      >
        {children}
      </select>
    </div>
  );
}
