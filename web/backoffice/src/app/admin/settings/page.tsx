'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { isEmail, type StoreProfile } from '@bizgo/contracts';
import type { Permission } from '@bizgo/shared';
import { Button, ErrorState, Loader } from '@bizgo/ui-web';
import { AdminShell } from '@/components/AdminShell';
import { AuthGate, useBackoffice } from '@/components/AuthGate';
import { NavIcon, type NavIconName } from '@/components/NavIcons';
import { errorKey } from '@/lib/api';
import type { ThemeChoice } from '@/lib/theme';
import { useNotify } from '@/lib/use-notify';
import { useTheme } from '@/lib/use-theme';

type Kind = 'panel' | 'link' | 'soon';
interface Section {
  key: string;
  icon: NavIconName;
  kind: Kind;
  href?: string;
  needs?: Permission;
}

/**
 * Only what exists is clickable: the shop profile and the look of the back office are edited here, accounts,
 * shipping and the password open their own screens, and the rest says "Sắp có" instead of faking a form.
 */
const SECTIONS: Section[] = [
  { key: 'store', icon: 'store', kind: 'panel', needs: 'settings:write' },
  { key: 'system', icon: 'gear', kind: 'soon' },
  { key: 'notifications', icon: 'bell', kind: 'soon' },
  {
    key: 'shipping',
    icon: 'truck',
    kind: 'link',
    href: '/admin/shipping',
    needs: 'shipment:manage',
  },
  { key: 'accounts', icon: 'users', kind: 'link', href: '/admin/accounts', needs: 'user:manage' },
  { key: 'appearance', icon: 'palette', kind: 'panel' },
  { key: 'security', icon: 'shield', kind: 'link', href: '/admin/account' },
  { key: 'backup', icon: 'cloud', kind: 'soon' },
  { key: 'about', icon: 'info', kind: 'soon' },
];

const CHEVRON = (
  <svg
    viewBox="0 0 20 20"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className="h-4 w-4 shrink-0 text-muted"
  >
    <path d="M7 4l6 6-6 6" />
  </svg>
);

function Tile({ icon, on }: { icon: NavIconName; on?: boolean }) {
  return (
    <span
      className={`grid h-10 w-10 shrink-0 place-items-center rounded-control ${on ? 'bg-surface text-green' : 'bg-green-soft text-green'}`}
    >
      <NavIcon name={icon} className="h-5 w-5" />
    </span>
  );
}

// ───────────────────────────── Shop profile ─────────────────────────────

const EMPTY: StoreProfile = {
  name: '',
  shortName: '',
  description: '',
  phone: '',
  email: '',
  address: '',
  website: '',
};
const PHONE_RE = /^[0-9+().\-\s]{6,20}$/;
const SITE_RE = /^https?:\/\/[^\s/$.?#][^\s]*$/i;

function FieldIcon({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted"
    >
      {children}
    </svg>
  );
}

function StorePanel() {
  const t = useTranslations('settings.store');
  const te = useTranslations();
  const notify = useNotify();
  const { api } = useBackoffice();
  const [saved, setSaved] = useState<StoreProfile | null>(null);
  const [form, setForm] = useState<StoreProfile>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof StoreProfile, string>>>({});
  const [loadError, setLoadError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const p = await api.admin.settings.store.get();
      setSaved(p);
      setForm(p);
    } catch (e) {
      setLoadError(e);
    }
  }, [api]);
  useEffect(() => {
    void load();
  }, [load]);

  const dirty = useMemo(
    () =>
      !!saved &&
      (Object.keys(EMPTY) as Array<keyof StoreProfile>).some((k) => saved[k] !== form[k]),
    [saved, form],
  );

  function set<K extends keyof StoreProfile>(k: K, v: string) {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  }

  function validate(): boolean {
    const e: Partial<Record<keyof StoreProfile, string>> = {};
    const name = form.name.trim();
    if (name.length < 2 || name.length > 100) e.name = t('err.name');
    if (form.email.trim() && !isEmail(form.email.trim())) e.email = t('err.email');
    if (form.phone.trim() && !PHONE_RE.test(form.phone.trim())) e.phone = t('err.phone');
    if (form.website.trim() && !SITE_RE.test(form.website.trim())) e.website = t('err.website');
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function submit() {
    if (!validate()) {
      notify.invalid();
      return;
    }
    setBusy(true);
    try {
      const next = await api.admin.settings.store.update(form);
      setSaved(next);
      setForm(next);
      notify.ok('settingsSaved');
    } catch (e) {
      notify.fail(e);
    } finally {
      setBusy(false);
    }
  }

  if (loadError) {
    return (
      <ErrorState
        title={te('errors.title')}
        description={te(errorKey(loadError).key)}
        action={<Button onClick={() => void load()}>{te('common.retry')}</Button>}
      />
    );
  }
  if (!saved) return <Loader variant="section" className="min-h-[40vh]" />;

  const input =
    'min-h-tap w-full rounded-control border border-line bg-surface px-3 py-2 text-[14px] text-ink placeholder:text-muted aria-[invalid=true]:border-danger focus:border-green';
  const label = 'mb-1.5 block text-[13px] font-semibold text-ink';
  const err = (k: keyof StoreProfile) =>
    errors[k] ? (
      <p id={`ss-${k}-err`} role="alert" className="m-0 mt-1 text-xs font-semibold text-danger">
        {errors[k]}
      </p>
    ) : null;
  const aria = (k: keyof StoreProfile) => ({
    'aria-invalid': !!errors[k],
    'aria-describedby': errors[k] ? `ss-${k}-err` : undefined,
  });

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="ss-name" className={label}>
            {t('name')} <span aria-hidden="true">*</span>
          </label>
          <input
            id="ss-name"
            value={form.name}
            maxLength={100}
            required
            onChange={(e) => set('name', e.target.value)}
            className={input}
            {...aria('name')}
          />
          {err('name')}
        </div>
        <div>
          <label htmlFor="ss-short" className={label}>
            {t('shortName')}
          </label>
          <input
            id="ss-short"
            value={form.shortName}
            maxLength={20}
            onChange={(e) => set('shortName', e.target.value)}
            className={input}
          />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="ss-desc" className={label}>
            {t('description')}
          </label>
          <div className="relative">
            <textarea
              id="ss-desc"
              value={form.description}
              maxLength={200}
              rows={3}
              onChange={(e) => set('description', e.target.value)}
              className={`${input} resize-y pb-7`}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute bottom-2 right-3 text-[12px] text-muted"
            >
              {form.description.length} / 200
            </span>
          </div>
        </div>
        <div>
          <label htmlFor="ss-phone" className={label}>
            {t('phone')}
          </label>
          <div className="relative">
            <FieldIcon>
              <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z" />
            </FieldIcon>
            <input
              id="ss-phone"
              type="tel"
              inputMode="tel"
              autoComplete="off"
              value={form.phone}
              maxLength={20}
              onChange={(e) => set('phone', e.target.value)}
              className={`${input} pl-10`}
              {...aria('phone')}
            />
          </div>
          {err('phone')}
        </div>
        <div>
          <label htmlFor="ss-email" className={label}>
            {t('email')}
          </label>
          <div className="relative">
            <FieldIcon>
              <path d="M4 6h16v12H4zM4 7l8 6 8-6" />
            </FieldIcon>
            <input
              id="ss-email"
              type="email"
              autoComplete="off"
              value={form.email}
              maxLength={254}
              onChange={(e) => set('email', e.target.value)}
              className={`${input} pl-10`}
              {...aria('email')}
            />
          </div>
          {err('email')}
        </div>
        <div>
          <label htmlFor="ss-addr" className={label}>
            {t('address')}
          </label>
          <div className="relative">
            <FieldIcon>
              <path d="M12 21s-7-5.5-7-11a7 7 0 0 1 14 0c0 5.5-7 11-7 11ZM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z" />
            </FieldIcon>
            <input
              id="ss-addr"
              autoComplete="off"
              value={form.address}
              maxLength={200}
              onChange={(e) => set('address', e.target.value)}
              className={`${input} pl-10`}
            />
          </div>
        </div>
        <div>
          <label htmlFor="ss-site" className={label}>
            {t('website')}
          </label>
          <div className="relative">
            <FieldIcon>
              <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9S14.5 18.3 12 21c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3Z" />
            </FieldIcon>
            <input
              id="ss-site"
              type="url"
              inputMode="url"
              autoComplete="off"
              placeholder="https://"
              value={form.website}
              maxLength={200}
              onChange={(e) => set('website', e.target.value)}
              className={`${input} pl-10`}
              {...aria('website')}
            />
          </div>
          {err('website')}
        </div>
      </div>

      <p className="m-0 mt-5 rounded-control bg-green-soft px-3 py-2 text-[12px] leading-relaxed text-muted">
        {t('notShown')} {t('logoNote')}
      </p>

      <div className="mt-5 flex flex-col-reverse gap-2 border-t border-line pt-5 sm:flex-row sm:justify-end">
        <button
          type="button"
          disabled={!dirty || busy}
          onClick={() => {
            setForm(saved);
            setErrors({});
          }}
          className="inline-flex min-h-tap items-center justify-center rounded-control border border-line bg-surface px-5 py-2 text-[13px] font-bold hover:bg-green-soft disabled:cursor-not-allowed disabled:opacity-60"
        >
          {t('cancel')}
        </button>
        <Button type="submit" loading={busy} disabled={!dirty}>
          {t('save')}
        </Button>
      </div>
    </form>
  );
}

// ───────────────────────────── Appearance ─────────────────────────────

function AppearancePanel() {
  const t = useTranslations('settings.appearance');
  const n = useTranslations('nav');
  const [theme, setTheme] = useTheme();
  const choices: ThemeChoice[] = ['light', 'dark', 'system'];
  const swatch: Record<ThemeChoice, string> = {
    light: 'bg-[#f7faf6] ring-1 ring-[#e3ebe4]',
    dark: 'bg-[#0e1812] ring-1 ring-[#2a3c31]',
    system: 'bg-gradient-to-r from-[#f7faf6] from-50% to-[#0e1812] to-50% ring-1 ring-[#e3ebe4]',
  };
  return (
    <div>
      <p className="m-0 text-[13px] text-muted">{t('lead')}</p>
      <div role="radiogroup" aria-label={t('title')} className="mt-4 grid gap-3 sm:grid-cols-3">
        {choices.map((c) => {
          const on = theme === c;
          return (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => setTheme(c)}
              className={`rounded-card border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus ${on ? 'border-green bg-green-mint' : 'border-line bg-surface hover:bg-green-soft'}`}
            >
              <span className={`block h-16 rounded-control ${swatch[c]}`} aria-hidden="true" />
              <span className="mt-2 flex items-center justify-between text-[14px] font-extrabold">
                {n(`theme_${c}`)}
                {on ? (
                  <span
                    aria-hidden="true"
                    className="grid h-5 w-5 place-items-center rounded-full bg-green text-white"
                  >
                    <svg
                      viewBox="0 0 20 20"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="h-3 w-3"
                    >
                      <path d="M4.5 10.5l3.5 3.5 7.5-8" />
                    </svg>
                  </span>
                ) : null}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ───────────────────────────── Screen ─────────────────────────────

function Settings() {
  const t = useTranslations('settings');
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const { session } = useBackoffice();

  const allowed = SECTIONS.filter((s) => !s.needs || session.permissions.includes(s.needs));
  const panels = allowed.filter((s) => s.kind === 'panel');
  const raw = sp.get('tab') ?? '';
  const current = panels.find((s) => s.key === raw) ?? panels[0];

  function open(key: string) {
    router.replace(`${pathname}?tab=${key}`, { scroll: false });
  }

  return (
    <AdminShell>
      <h1 className="m-0 text-2xl font-extrabold">{t('title')}</h1>
      <p className="mb-0 mt-1 text-[14px] text-muted">{t('lead')}</p>

      <div className="mt-5 grid items-start gap-4 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
        <nav
          aria-label={t('menuLabel')}
          className="flex gap-2 overflow-x-auto rounded-card border border-line bg-surface p-2 shadow-card lg:grid lg:overflow-visible lg:p-3"
        >
          {allowed.map((s) => {
            const on = current?.key === s.key && s.kind === 'panel';
            const body = (
              <>
                <Tile icon={s.icon} on={on} />
                <span className="min-w-0 flex-1 max-lg:whitespace-nowrap">
                  <span className="block text-[14px] font-extrabold">
                    {t(`section.${s.key}.title`)}
                  </span>
                  <span className="block truncate text-[12px] text-muted max-lg:hidden">
                    {t(`section.${s.key}.desc`)}
                  </span>
                </span>
                {s.kind === 'soon' ? (
                  <span className="shrink-0 rounded-full bg-green-soft px-2 py-0.5 text-[11px] font-semibold text-muted">
                    {t('soon')}
                  </span>
                ) : (
                  <span className="max-lg:hidden">{CHEVRON}</span>
                )}
              </>
            );
            const base =
              'flex min-h-tap items-center gap-3 rounded-card border px-3 py-2.5 text-left max-lg:shrink-0';
            if (s.kind === 'link') {
              return (
                <Link
                  key={s.key}
                  href={s.href as string}
                  className={`${base} border-transparent hover:bg-green-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus`}
                >
                  {body}
                </Link>
              );
            }
            if (s.kind === 'soon') {
              return (
                <span
                  key={s.key}
                  aria-disabled="true"
                  title={t('soon')}
                  className={`${base} cursor-not-allowed border-transparent opacity-60`}
                >
                  {body}
                </span>
              );
            }
            return (
              <button
                key={s.key}
                type="button"
                aria-current={on ? 'page' : undefined}
                onClick={() => open(s.key)}
                className={`${base} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus ${on ? 'border-green bg-green-mint' : 'border-transparent hover:bg-green-soft'}`}
              >
                {body}
              </button>
            );
          })}
        </nav>

        {current ? (
          <section
            aria-labelledby="set-panel-title"
            className="rounded-card border border-line bg-surface p-5 shadow-card sm:p-6"
          >
            <header className="mb-5 flex items-start gap-3 border-b border-line pb-4">
              <Tile icon={current.icon} />
              <div className="min-w-0">
                <h2 id="set-panel-title" className="m-0 text-xl font-extrabold">
                  {t(`section.${current.key}.title`)}
                </h2>
                <p className="m-0 mt-0.5 text-[13px] text-muted">
                  {current.key === 'store' ? t('store.lead') : t(`section.${current.key}.desc`)}
                </p>
              </div>
            </header>
            {current.key === 'store' ? <StorePanel /> : <AppearancePanel />}
          </section>
        ) : null}
      </div>
    </AdminShell>
  );
}

export default function SettingsPage() {
  return (
    <AuthGate realm="ADMIN">
      <Suspense fallback={null}>
        <Settings />
      </Suspense>
    </AuthGate>
  );
}
