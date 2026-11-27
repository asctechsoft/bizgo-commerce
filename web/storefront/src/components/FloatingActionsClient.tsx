'use client';

import Image from 'next/image';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
} from 'react';
import { useTranslations } from 'next-intl';
import { browserApi } from '@/lib/api';
import { useNotify } from '@/lib/use-notify';
import { ApiErrorBox } from './ApiErrorBox';

const PHONE_RE = /^(\+?84|0)[\s.-]?\d{2,3}[\s.-]?\d{3}[\s.-]?\d{3,4}$/;
const FAB =
  'place-items-center rounded-full shadow-[0_6px_18px_#0f2d1c33] transition hover:scale-105 focus-visible:scale-105';
/** Delay before the bot "answers", so the typing dots are seen. */
const REPLY_DELAY_MS = 700;

export type ChatIcon = 'shop' | 'boxes' | 'tag' | 'truck' | 'return' | 'calc';
export interface ChatFaq {
  q: string;
  a: string;
  icon: ChatIcon;
}
interface Line {
  id: number;
  from: 'bot' | 'user';
  text: string;
  time: string;
  /** Type the text out letter by letter (only the freshest bot line does). */
  animate: boolean;
  /** Reveal the contact form once this line has finished typing. */
  after?: 'form';
}

function calm(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
function clock(): string {
  return new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}

/**
 * Types `text` out character by character. The final text is laid out invisibly from the start so the bubble
 * never changes size while typing; screen readers get the full text at once.
 */
function TypedText({
  text,
  animate,
  onTick,
  onDone,
}: {
  text: string;
  animate: boolean;
  onTick?: () => void;
  onDone?: () => void;
}) {
  const chars = useMemo(() => Array.from(text), [text]);
  const [n, setN] = useState(() => (animate && !calm() ? 0 : chars.length));
  const cb = useRef({ onTick, onDone });
  useEffect(() => {
    cb.current = { onTick, onDone };
  });

  useEffect(() => {
    if (n >= chars.length) {
      cb.current.onDone?.();
      return;
    }
    const step = chars.length > 100 ? 2 : 1;
    const id = window.setTimeout(() => setN((v) => Math.min(chars.length, v + step)), 16);
    return () => window.clearTimeout(id);
  }, [n, chars.length]);
  useEffect(() => {
    cb.current.onTick?.();
  }, [n]);

  return (
    <span className="relative block whitespace-pre-line">
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className="invisible block">
        {text}
      </span>
      <span aria-hidden="true" className="absolute inset-0">
        {chars.slice(0, n).join('')}
      </span>
    </span>
  );
}

function Icon({ name }: { name: 'chat' | 'arrow' | 'send' | 'back' | 'chevron' | 'close' }) {
  const p = { 'aria-hidden': true, focusable: false } as const;
  switch (name) {
    case 'chat':
      return (
        <svg viewBox="0 0 48 48" className="h-full w-full" {...p}>
          <path
            d="M24 5C12.4 5 4 12.6 4 22.2c0 5 2.4 9.4 6.2 12.4L8.8 43l8.6-4.3c2 .5 4.2.8 6.6.8 11.6 0 20-7.6 20-17.3S35.6 5 24 5Z"
            fill="#fff"
          />
          <circle cx="15" cy="22.5" r="3" fill="#176a3a" />
          <circle cx="24" cy="22.5" r="3" fill="#176a3a" />
          <circle cx="33" cy="22.5" r="3" fill="#176a3a" />
        </svg>
      );
    case 'arrow':
      return (
        <svg viewBox="0 0 24 24" className="h-full w-full" {...p}>
          <path
            d="M5 12h14m-6-6 6 6-6 6"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'send':
      return (
        <svg viewBox="0 0 24 24" className="h-full w-full" {...p}>
          <path d="M3.4 20.4 21 12 3.4 3.6l.1 6.5L15 12 3.5 13.9z" fill="currentColor" />
        </svg>
      );
    case 'back':
      return (
        <svg viewBox="0 0 24 24" className="h-full w-full" {...p}>
          <path
            d="m15 5-7 7 7 7"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'chevron':
      return (
        <svg viewBox="0 0 24 24" className="h-full w-full" {...p}>
          <path
            d="m9 5 7 7-7 7"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" className="h-full w-full" {...p}>
          <path
            d="m6 6 12 12M18 6 6 18"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
        </svg>
      );
  }
}

function BotAvatar() {
  return (
    <span
      aria-hidden="true"
      className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#1f8a4c] to-[#0f4f2a] text-[9px] font-extrabold tracking-tight text-white shadow-sm"
    >
      BizGo
    </span>
  );
}

function TypingBubble({ label }: { label: string }) {
  return (
    <div className="flex items-start gap-2 animate-bg-rise" role="status">
      <BotAvatar />
      <p className="m-0 flex items-center gap-1.5 rounded-[16px] rounded-bl-md bg-white px-4 py-3.5 shadow-sm">
        <span className="sr-only">{label}</span>
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            aria-hidden="true"
            className="h-2 w-2 rounded-full bg-green animate-bg-dot"
            style={{ animationDelay: `${i * 0.16}s` }}
          />
        ))}
      </p>
    </div>
  );
}

export function FloatingActionsClient({
  zaloUrl,
  faq,
}: {
  zaloUrl: string | null;
  faq: ChatFaq[];
}) {
  const t = useTranslations('chat');
  const notify = useNotify();
  const [showTop, setShowTop] = useState(false);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'home' | 'chat'>('home');
  const [lines, setLines] = useState<Line[]>([]);
  const [asked, setAsked] = useState<string[]>([]);
  const [typing, setTyping] = useState(false);
  const [faqReady, setFaqReady] = useState(false);
  const [draft, setDraft] = useState('');
  const [draftError, setDraftError] = useState('');
  /** The free-text question waiting for the visitor's contact details. */
  const [pending, setPending] = useState<string | null>(null);
  const [formReady, setFormReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [apiError, setApiError] = useState<unknown>(null);
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const ids = useRef(1);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    const onScroll = () => setShowTop(window.scrollY > 400);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useEffect(() => {
    const list = timers.current;
    return () => list.forEach((id) => window.clearTimeout(id));
  }, []);
  useEffect(() => {
    if (open) panel.current?.focus();
  }, [open]);

  function toBottom() {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }
  useEffect(toBottom, [lines, typing, formReady, view]);

  function toTop() {
    window.scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' });
  }
  function close() {
    setOpen(false);
    opener.current?.focus();
  }
  function toggle() {
    if (open) return close();
    setView('home');
    setFaqReady(false);
    setOpen(true);
  }

  function line(from: Line['from'], text: string, animate = false, after?: Line['after']): Line {
    return { id: ids.current++, from, text, time: clock(), animate, ...(after ? { after } : {}) };
  }
  /** The very first chat message is the bot's hello. */
  function withHello(prev: Line[]): Line[] {
    return prev.length ? prev : [line('bot', t('hello'))];
  }
  function botSay(text: string, after?: Line['after']) {
    setTyping(true);
    const id = window.setTimeout(
      () => {
        setTyping(false);
        setLines((l) => [...l, line('bot', text, true, after)]);
      },
      calm() ? 0 : REPLY_DELAY_MS,
    );
    timers.current.push(id);
  }

  function ask(f: ChatFaq) {
    if (typing || pending !== null) return;
    setView('chat');
    setLines((l) => [...withHello(l), line('user', f.q)]);
    setAsked((a) => (a.includes(f.q) ? a : [...a, f.q]));
    botSay(f.a);
  }
  function openChat() {
    setView('chat');
    setLines(withHello);
  }

  function submitDraft(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (typing || pending !== null) return;
    const message = draft.trim();
    if (message.length < 10) {
      setDraftError(t('messageShort'));
      return;
    }
    setDraftError('');
    setDraft('');
    setPending(message);
    setFormReady(false);
    setApiError(null);
    setErrors({});
    setLines((l) => [...l, line('user', message)]);
    botSay(t('askContact'), 'form');
  }
  function cancelContact() {
    setPending(null);
    setFormReady(false);
    setApiError(null);
  }

  async function sendContact(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending === null) return;
    const f = new FormData(e.currentTarget);
    const v = (k: string) => String(f.get(k) ?? '').trim();
    const p: Record<string, string> = {};
    if (!v('name')) p.name = t('required');
    if (!v('phone')) p.phone = t('required');
    else if (!PHONE_RE.test(v('phone'))) p.phone = t('phoneInvalid');
    if (f.get('consent') !== 'on') p.consent = t('consentRequired');
    setErrors(p);
    if (Object.keys(p).length) return;
    setBusy(true);
    setApiError(null);
    try {
      await browserApi().content.inquire({
        kind: 'CONTACT',
        fullName: v('name'),
        phone: v('phone'),
        message: pending,
        topic: 'PRODUCT_ADVICE',
        consent: true,
        website: v('website'),
      });
      setPending(null);
      setFormReady(false);
      setLines((l) => [...l, line('bot', t('sentText'), true)]);
      notify.ok('chatSent');
    } catch (err) {
      setApiError(err);
      notify.fail(err);
    } finally {
      setBusy(false);
    }
  }

  const rest = faq.filter((f) => !asked.includes(f.q));
  const field =
    'min-h-tap w-full rounded-control border border-line bg-white px-3 text-[13px] placeholder:text-muted aria-[invalid=true]:border-danger';
  const rise = (i: number): CSSProperties => ({ animationDelay: `${i * 110}ms` });

  const closeBtn = (cls: string): ReactNode => (
    <button
      type="button"
      onClick={close}
      aria-label={t('close')}
      className={`grid h-11 w-11 shrink-0 place-items-center rounded-full p-3 transition hover:bg-white/15 ${cls}`}
    >
      <Icon name="close" />
    </button>
  );

  return (
    <div className="pointer-events-none fixed bottom-[84px] right-3 z-40 flex flex-col items-end gap-3 sm:bottom-6 sm:right-5">
      {open ? (
        <div
          ref={panel}
          role="dialog"
          aria-labelledby="chat-title"
          tabIndex={-1}
          onKeyDown={(e) => e.key === 'Escape' && close()}
          className="pointer-events-auto flex h-[min(680px,calc(100dvh-156px))] w-[min(392px,calc(100vw-24px))] origin-bottom-right animate-bg-chat-open flex-col overflow-hidden rounded-[24px] border border-[#cfe6d6] bg-white shadow-[0_18px_50px_#0f2d1c40] outline-none sm:h-[min(680px,calc(100dvh-216px))]"
        >
          {view === 'home' ? (
            <>
              <div className="min-h-0 flex-1 overflow-y-auto bg-gradient-to-b from-white to-[#f3faf4]">
                <header
                  className="relative h-[290px] shrink-0 overflow-hidden text-white min-[416px]:h-[262px]"
                  style={{
                    backgroundImage: "url('/chat/bg.webp')",
                    backgroundSize: 'cover',
                    backgroundPosition: 'center bottom',
                  }}
                >
                  <div className="flex items-start gap-3 px-4 pt-4">
                    <span className="h-11 w-11 shrink-0 drop-shadow">
                      <Icon name="chat" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p id="chat-title" className="m-0 text-[22px] font-extrabold leading-tight">
                        {t('title')} <span className="text-[#ffe27a]">✦</span>
                      </p>
                      <p className="m-0 text-[13px] text-[#e2f5e8]">{t('subtitle')}</p>
                    </div>
                    {closeBtn('border border-white/70 -mr-1.5 -mt-1')}
                  </div>
                  <Image
                    src="/chat/agent.webp"
                    alt=""
                    width={300}
                    height={300}
                    sizes="170px"
                    className="pointer-events-none absolute -right-2 bottom-2 h-auto w-[44%] max-w-[170px]"
                  />
                  <div className="absolute bottom-5 left-4 w-[62%] origin-bottom-left animate-bg-bubble rounded-[22px] rounded-bl-md bg-white p-4 text-ink shadow-[0_8px_24px_#0f4f2a30]">
                    <p className="m-0 text-[20px] font-extrabold leading-tight">
                      {t('greetingTitle')} <span aria-hidden="true">👋</span>
                    </p>
                    <div className="mt-1.5 text-[13px] leading-snug text-muted">
                      <TypedText
                        text={t('greetingText')}
                        animate
                        onDone={() => setFaqReady(true)}
                      />
                    </div>
                  </div>
                </header>

                <section
                  aria-labelledby="chat-faq"
                  className={`px-4 pb-2 pt-4 ${faqReady ? '' : 'invisible'}`}
                >
                  <div
                    className={`flex flex-wrap items-center justify-between gap-2 ${faqReady ? 'animate-bg-rise' : ''}`}
                  >
                    <h2
                      id="chat-faq"
                      className="m-0 flex items-center gap-2 text-[17px] font-extrabold text-ink"
                    >
                      <span
                        aria-hidden="true"
                        className="grid h-9 w-9 place-items-center rounded-full bg-[#fff0df] text-lg"
                      >
                        🔥
                      </span>
                      {t('faqTitle')}
                    </h2>
                    <span className="rounded-full border border-[#cfe6d6] bg-white px-3 py-1.5 text-[12px] font-bold text-green shadow-sm">
                      <span aria-hidden="true" className="text-orange">
                        ✦{' '}
                      </span>
                      {t('faqCount', { n: faq.length })}
                    </span>
                  </div>
                  <ul className="m-0 mt-3 list-none space-y-2.5 p-0">
                    {faq.map((f, i) => (
                      <li
                        key={f.q}
                        className={faqReady ? 'animate-bg-rise' : ''}
                        style={rise(i + 1)}
                      >
                        <button
                          type="button"
                          onClick={() => ask(f)}
                          className="group flex min-h-[64px] w-full items-center gap-3 rounded-[16px] border border-[#e3efe6] bg-white px-3 py-2 text-left shadow-[0_3px_10px_#184b2c14] transition hover:border-[#9fceb0] hover:bg-[#eaf8ec]"
                        >
                          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-[14px] bg-[#eaf6ec]">
                            <Image
                              src={`/chat/faq_${f.icon}.png`}
                              alt=""
                              width={64}
                              height={64}
                              className="h-9 w-9 object-contain"
                            />
                          </span>
                          <span className="min-w-0 flex-1 text-[14px] font-extrabold leading-snug text-ink">
                            {f.q}
                          </span>
                          <span className="h-5 w-5 shrink-0 text-green transition group-hover:translate-x-0.5">
                            <Icon name="chevron" />
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  <div
                    className={`mt-3 flex items-center gap-3 ${faqReady ? 'animate-bg-rise' : ''}`}
                    style={rise(faq.length + 1)}
                  >
                    <Image
                      src="/chat/boxes.webp"
                      alt=""
                      width={240}
                      height={180}
                      sizes="110px"
                      className="h-auto w-[104px] shrink-0"
                    />
                    <p className="m-0 text-[13px] leading-relaxed text-muted">{t('noteText')}</p>
                  </div>
                </section>
              </div>
              <div className="shrink-0 bg-white px-4 pb-4 pt-2 shadow-[0_-8px_16px_#0f2d1c0d]">
                <button
                  type="button"
                  onClick={openChat}
                  className="flex min-h-[52px] w-full items-center justify-center gap-2.5 rounded-full bg-gradient-to-r from-[#1f8a4c] to-[#146534] px-5 text-[15px] font-extrabold text-white shadow-[0_6px_16px_#146534550] transition hover:brightness-110"
                >
                  <span className="h-5 w-5 shrink-0">
                    <svg viewBox="0 0 24 24" className="h-full w-full" aria-hidden="true">
                      <path
                        d="M12 3C6.9 3 3 6.4 3 10.7c0 2.2 1 4.2 2.7 5.6L5 20l4-1.9c.9.2 1.9.4 3 .4 5.1 0 9-3.4 9-7.8S17.1 3 12 3Z"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinejoin="round"
                      />
                      <circle cx="8.5" cy="10.8" r="1.2" fill="currentColor" />
                      <circle cx="12" cy="10.8" r="1.2" fill="currentColor" />
                      <circle cx="15.5" cy="10.8" r="1.2" fill="currentColor" />
                    </svg>
                  </span>
                  {t('sendOpen')}
                  <span className="h-5 w-5 shrink-0">
                    <Icon name="arrow" />
                  </span>
                </button>
              </div>
            </>
          ) : (
            <>
              <header className="flex shrink-0 items-center gap-2 bg-gradient-to-br from-[#176a3a] to-[#1f8a4c] px-2 pb-7 pt-3 text-white">
                <button
                  type="button"
                  onClick={() => setView('home')}
                  aria-label={t('back')}
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-full p-3 hover:bg-white/15"
                >
                  <Icon name="back" />
                </button>
                <span
                  aria-hidden="true"
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white text-[11px] font-extrabold tracking-tight text-green"
                >
                  BizGo
                </span>
                <div className="min-w-0 flex-1">
                  <p
                    id="chat-title"
                    className="m-0 truncate text-[16px] font-extrabold leading-tight"
                  >
                    {t('agentName')}
                  </p>
                  <p className="m-0 truncate text-[12px] text-[#d3efdc]">{t('agentSub')}</p>
                </div>
                {closeBtn('')}
              </header>

              <div
                ref={log}
                role="log"
                aria-live="polite"
                className="relative -mt-4 min-h-0 flex-1 space-y-3 overflow-y-auto rounded-t-[22px] bg-[#f1f7f2] px-3 pb-3 pt-4"
              >
                <p className="m-0 text-center">
                  <span className="inline-block rounded-full bg-white px-4 py-1.5 text-[12px] font-bold text-muted shadow-sm">
                    {t('today')}
                  </span>
                </p>
                {lines.map((l) =>
                  l.from === 'bot' ? (
                    <div key={l.id} className="flex items-start gap-2 animate-bg-rise">
                      <BotAvatar />
                      <div className="max-w-[82%] rounded-[16px] rounded-bl-md bg-white px-3.5 py-2.5 text-[14px] leading-relaxed text-ink shadow-sm">
                        <TypedText
                          text={l.text}
                          animate={l.animate}
                          onTick={toBottom}
                          onDone={l.after === 'form' ? () => setFormReady(true) : undefined}
                        />
                        <time className="mt-1 block text-right text-[11px] text-muted">
                          {l.time}
                        </time>
                      </div>
                    </div>
                  ) : (
                    <div key={l.id} className="flex justify-end animate-bg-rise">
                      <div className="max-w-[82%] rounded-[16px] rounded-br-md bg-[#d6f2d9] px-3.5 py-2.5 text-[14px] font-medium leading-relaxed text-ink shadow-sm">
                        <p className="m-0 whitespace-pre-line">{l.text}</p>
                        <time className="mt-1 block text-right text-[11px] text-[#4a6b55]">
                          {l.time}
                        </time>
                      </div>
                    </div>
                  ),
                )}
                {typing ? <TypingBubble label={t('typing')} /> : null}

                {pending !== null && formReady ? (
                  <form
                    onSubmit={sendContact}
                    noValidate
                    className="animate-bg-rise space-y-2 rounded-[16px] border border-[#cfe6d6] bg-white p-3 shadow-sm"
                  >
                    {apiError ? <ApiErrorBox error={apiError} /> : null}
                    <div
                      aria-hidden="true"
                      className="absolute -left-[9999px] h-0 w-0 overflow-hidden"
                    >
                      <label>
                        Website
                        <input type="text" name="website" tabIndex={-1} autoComplete="off" />
                      </label>
                    </div>
                    <div>
                      <input
                        name="name"
                        aria-label={t('name')}
                        placeholder={t('name')}
                        autoComplete="name"
                        maxLength={120}
                        aria-invalid={!!errors.name}
                        className={field}
                      />
                      {errors.name ? (
                        <p
                          role="alert"
                          className="m-0 mt-0.5 text-[11px] font-semibold text-danger"
                        >
                          {errors.name}
                        </p>
                      ) : null}
                    </div>
                    <div>
                      <input
                        name="phone"
                        type="tel"
                        inputMode="tel"
                        aria-label={t('phone')}
                        placeholder={t('phone')}
                        autoComplete="tel"
                        maxLength={20}
                        aria-invalid={!!errors.phone}
                        className={field}
                      />
                      {errors.phone ? (
                        <p
                          role="alert"
                          className="m-0 mt-0.5 text-[11px] font-semibold text-danger"
                        >
                          {errors.phone}
                        </p>
                      ) : null}
                    </div>
                    <label className="flex items-start gap-2 text-[12px] leading-snug">
                      <input type="checkbox" name="consent" className="mt-0.5 h-4 w-4 shrink-0" />
                      {t('consent')}
                    </label>
                    {errors.consent ? (
                      <p role="alert" className="m-0 text-[11px] font-semibold text-danger">
                        {errors.consent}
                      </p>
                    ) : null}
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={busy}
                        className="min-h-tap flex-1 rounded-full bg-green px-4 text-[13px] font-extrabold text-white hover:bg-green-deep disabled:opacity-60"
                      >
                        {t('send')}
                      </button>
                      <button
                        type="button"
                        onClick={cancelContact}
                        className="min-h-tap rounded-full border border-line bg-white px-4 text-[13px] font-bold text-ink hover:bg-green-mint"
                      >
                        {t('cancel')}
                      </button>
                    </div>
                  </form>
                ) : null}
              </div>

              <div className="shrink-0 border-t border-line bg-white px-3 pb-3 pt-2">
                {rest.length > 0 && pending === null ? (
                  <div className="mb-2">
                    <p className="m-0 mb-1 text-[11px] font-semibold text-muted">
                      {t('moreQuestions')}
                    </p>
                    <ul className="m-0 flex list-none gap-1.5 overflow-x-auto p-0 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                      {rest.map((f) => (
                        <li key={f.q} className="shrink-0">
                          <button
                            type="button"
                            onClick={() => ask(f)}
                            disabled={typing}
                            className="max-w-[260px] truncate rounded-full border border-[#9fceb0] bg-white px-3 py-2 text-[12px] font-semibold text-green hover:bg-green-mint disabled:opacity-50"
                          >
                            {f.q}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <form onSubmit={submitDraft} noValidate className="flex items-center gap-2">
                  <input
                    value={draft}
                    onChange={(e) => {
                      setDraft(e.target.value);
                      if (draftError) setDraftError('');
                    }}
                    disabled={pending !== null}
                    maxLength={2000}
                    aria-label={t('composerLabel')}
                    aria-invalid={!!draftError}
                    placeholder={t('composerPh')}
                    className="min-h-[46px] min-w-0 flex-1 rounded-full border border-line bg-[#f6faf6] px-4 text-[14px] placeholder:text-muted disabled:opacity-60 aria-[invalid=true]:border-danger"
                  />
                  <button
                    type="submit"
                    disabled={pending !== null || typing}
                    aria-label={t('composerSend')}
                    className="grid h-[46px] w-[46px] shrink-0 place-items-center rounded-full bg-green p-3 text-white shadow-[0_4px_12px_#146534550] transition hover:bg-green-deep disabled:opacity-50"
                  >
                    <Icon name="send" />
                  </button>
                </form>
                {draftError ? (
                  <p role="alert" className="m-0 mt-1 px-2 text-[11px] font-semibold text-danger">
                    {draftError}
                  </p>
                ) : null}
              </div>
            </>
          )}
        </div>
      ) : null}

      <div className="pointer-events-auto flex flex-col items-end gap-3">
        {showTop ? (
          <button
            type="button"
            onClick={toTop}
            aria-label={t('top')}
            className={`${FAB} ${open ? 'hidden sm:grid' : 'grid'} h-12 w-12 border border-line bg-white text-xl font-bold text-green`}
          >
            <span aria-hidden="true">↑</span>
          </button>
        ) : null}
        {zaloUrl ? (
          <a
            href={zaloUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t('zalo')}
            className={`${FAB} ${open ? 'hidden sm:grid' : 'grid'} h-12 w-12 bg-[#0068ff] text-[11px] font-extrabold text-white`}
          >
            Zalo
          </a>
        ) : null}
        <button
          ref={opener}
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-label={t('open')}
          className={
            open
              ? `${FAB} grid h-12 w-12 bg-green text-xl font-bold text-white hover:bg-green-deep`
              : 'grid h-[60px] w-[60px] place-items-center drop-shadow-[0_6px_10px_#0f2d1c55] transition hover:scale-105 focus-visible:scale-105'
          }
        >
          {open ? (
            <span aria-hidden="true">✕</span>
          ) : (
            <Image
              src="/chat/bot.webp"
              alt=""
              width={120}
              height={120}
              className="h-[60px] w-[60px] object-contain"
            />
          )}
        </button>
      </div>
    </div>
  );
}
