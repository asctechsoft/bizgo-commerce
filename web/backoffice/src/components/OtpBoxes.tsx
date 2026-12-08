'use client';

import { useRef, type ClipboardEvent, type KeyboardEvent } from 'react';
import { cx } from '@bizgo/ui-web';

const LENGTH = 6;

/**
 * Six one-digit boxes for a TOTP code. Controlled (`value` is the digits typed so far); supports typing,
 * Backspace/arrow navigation and pasting a whole code. Enter still submits the surrounding form.
 */
export function OtpBoxes({
  value,
  onChange,
  disabled,
  label,
  invalid,
}: {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  label: string;
  invalid?: boolean;
}) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length: LENGTH }, (_, i) => value[i] ?? '');

  const focus = (i: number) => refs.current[Math.max(0, Math.min(LENGTH - 1, i))]?.focus();

  function setAt(i: number, d: string) {
    const arr = [...digits];
    arr[i] = d;
    onChange(arr.join('').slice(0, LENGTH));
  }

  function onKeyDown(i: number, e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace') {
      e.preventDefault();
      if (digits[i]) setAt(i, '');
      else if (i > 0) {
        setAt(i - 1, '');
        focus(i - 1);
      }
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      focus(i - 1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      focus(i + 1);
    }
  }

  function onPaste(e: ClipboardEvent<HTMLInputElement>) {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, LENGTH);
    if (!pasted) return;
    e.preventDefault();
    onChange(pasted);
    focus(pasted.length >= LENGTH ? LENGTH - 1 : pasted.length);
  }

  return (
    <div role="group" aria-label={label} className="flex justify-center gap-2 sm:gap-3">
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          value={d}
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={1}
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          disabled={disabled}
          aria-label={`${label} ${i + 1}/${LENGTH}`}
          aria-invalid={invalid || undefined}
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => onKeyDown(i, e)}
          onPaste={onPaste}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, '');
            if (!v) return;
            setAt(i, v[v.length - 1] ?? '');
            if (i < LENGTH - 1) focus(i + 1);
          }}
          className={cx(
            'h-12 w-10 rounded-control border bg-surface text-center text-xl font-bold text-ink shadow-sm outline-none transition sm:h-14 sm:w-12',
            'focus:border-green focus:ring-2 focus:ring-focus aria-[invalid=true]:border-danger',
            d ? 'border-green' : 'border-line',
          )}
        />
      ))}
    </div>
  );
}
