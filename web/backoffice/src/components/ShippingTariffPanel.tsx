'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import type { ShippingSettings } from '@bizgo/contracts';
import { Button, Field, Skeleton, TextInput } from '@bizgo/ui-web';
import { useBackoffice } from '@/components/AuthGate';
import { ActionError } from '@/components/ActionError';
import { useNotify } from '@/lib/use-notify';

/** Form values are strings so an empty box stays "not set" instead of becoming 0. */
interface Form {
  enabled: boolean;
  originAddress: string;
  originLat: string;
  originLng: string;
  baseFeeVnd: string;
  perKmVnd: string;
  maxKm: string;
  freeOverVnd: string;
  freeKmOverVnd: string;
  freeKm: string;
}

const text = (n: number | null) => (n === null ? '' : String(n));
const toForm = (s: ShippingSettings): Form => ({
  enabled: s.enabled,
  originAddress: s.originAddress,
  originLat: text(s.originLat),
  originLng: text(s.originLng),
  baseFeeVnd: text(s.baseFeeVnd),
  perKmVnd: text(s.perKmVnd),
  maxKm: text(s.maxKm),
  freeOverVnd: text(s.freeOverVnd),
  freeKmOverVnd: text(s.freeKmOverVnd),
  freeKm: text(s.freeKm),
});

const int = (v: string): number | null | undefined => {
  const s = v.trim();
  if (s === '') return null;
  return /^\d{1,10}$/.test(s) ? Number(s) : undefined;
};
const coord = (v: string): number | null | undefined => {
  const s = v.trim().replace(',', '.');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 1e6) / 1e6 : undefined;
};

/**
 * Owner's distance tariff (ADR-0033): where goods leave from and what a delivery costs. The owner types every
 * figure; the system has no defaults, so customers keep seeing "BizGo will quote" until the tariff is complete.
 */
export function ShippingTariffPanel() {
  const t = useTranslations('tariff');
  const { api } = useBackoffice();
  const notify = useNotify();
  const [saved, setSaved] = useState<ShippingSettings | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState<'save' | 'locate' | null>(null);
  const [invalid, setInvalid] = useState<Set<keyof Form>>(new Set());
  const [locateMsg, setLocateMsg] = useState<string | null>(null);

  const load = useCallback(() => {
    api.admin.settings.shipping
      .get()
      .then((s) => {
        setSaved(s);
        setForm(toForm(s));
        setError(null);
      })
      .catch(setError);
  }, [api]);
  useEffect(load, [load]);

  if (error && !saved) return <ActionError error={error} onRetry={load} />;
  if (!saved || !form) return <Skeleton className="h-48" />;

  const set = (k: keyof Form, v: string | boolean) => setForm({ ...form, [k]: v });

  async function locate() {
    if (!form) return;
    setBusy('locate');
    setLocateMsg(null);
    try {
      const r = await api.admin.settings.shipping.locate(form.originAddress);
      if (r.point) {
        setForm({ ...form, originLat: String(r.point.lat), originLng: String(r.point.lng) });
        setLocateMsg(t('located'));
      } else {
        setLocateMsg(r.geoProvider === 'none' ? t('noProvider') : t('notFound'));
      }
    } catch (e) {
      notify.fail(e);
    } finally {
      setBusy(null);
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    const v = {
      originLat: coord(form.originLat),
      originLng: coord(form.originLng),
      baseFeeVnd: int(form.baseFeeVnd),
      perKmVnd: int(form.perKmVnd),
      maxKm: int(form.maxKm),
      freeOverVnd: int(form.freeOverVnd),
      freeKmOverVnd: int(form.freeKmOverVnd),
      freeKm: int(form.freeKm),
    };
    const bad = new Set<keyof Form>(
      (Object.keys(v) as Array<keyof typeof v>).filter((k) => v[k] === undefined),
    );
    const missing =
      form.enabled &&
      (['originLat', 'originLng', 'baseFeeVnd', 'perKmVnd', 'maxKm'] as const).filter(
        (k) => v[k] === null,
      );
    if (missing) for (const k of missing) bad.add(k);
    if ((v.freeKmOverVnd === null) !== (v.freeKm === null)) {
      bad.add('freeKmOverVnd');
      bad.add('freeKm');
    }
    setInvalid(bad);
    if (bad.size > 0) {
      notify.invalid();
      return;
    }
    setBusy('save');
    setError(null);
    try {
      const next = await api.admin.settings.shipping.update({
        enabled: form.enabled,
        originAddress: form.originAddress.trim(),
        originLat: v.originLat ?? null,
        originLng: v.originLng ?? null,
        baseFeeVnd: v.baseFeeVnd ?? null,
        perKmVnd: v.perKmVnd ?? null,
        maxKm: v.maxKm ?? null,
        freeOverVnd: v.freeOverVnd ?? null,
        freeKmOverVnd: v.freeKmOverVnd ?? null,
        freeKm: v.freeKm ?? null,
      });
      setSaved(next);
      setForm(toForm(next));
      notify.ok('tariffSaved');
    } catch (e2) {
      setError(e2);
      notify.fail(e2);
    } finally {
      setBusy(null);
    }
  }

  const err = (k: keyof Form) => (invalid.has(k) ? t('fieldInvalid') : undefined);
  const mapLink =
    form.originLat && form.originLng
      ? `https://www.openstreetmap.org/?mlat=${encodeURIComponent(form.originLat)}&mlon=${encodeURIComponent(form.originLng)}#map=16/${encodeURIComponent(form.originLat)}/${encodeURIComponent(form.originLng)}`
      : null;

  return (
    <section
      aria-labelledby="tariff-h"
      className="mt-5 rounded-card border border-line bg-surface p-4"
    >
      <h2 id="tariff-h" className="m-0 text-[17px] font-extrabold">
        {t('title')}
      </h2>
      <p className="mb-3 mt-1 max-w-[75ch] text-[13px] text-muted">{t('intro')}</p>
      <p
        role="status"
        className={`mb-3 mt-0 rounded-control px-3 py-2 text-[13px] font-semibold ${saved.active ? 'bg-green-mint text-green' : 'bg-line/40 text-muted'}`}
      >
        {saved.active ? t('statusOn') : t('statusOff')}
        {saved.geoProvider === 'none' ? ` ${t('providerNone')}` : ''}
      </p>
      <form onSubmit={(e) => void save(e)} noValidate>
        {error ? <ActionError error={error} /> : null}
        <label className="mb-3 flex items-center gap-2 text-[14px] font-semibold">
          <input
            type="checkbox"
            checked={form.enabled}
            onChange={(e) => set('enabled', e.target.checked)}
          />
          {t('enabled')}
        </label>
        <Field id="t-addr" label={t('originAddress')} hint={t('originAddressHint')}>
          {(f) => (
            <TextInput
              {...f}
              maxLength={200}
              value={form.originAddress}
              onChange={(e) => set('originAddress', e.target.value)}
            />
          )}
        </Field>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            onClick={() => void locate()}
            loading={busy === 'locate'}
            disabled={busy !== null || form.originAddress.trim().length < 5}
          >
            {t('locate')}
          </Button>
          {mapLink ? (
            <a
              href={mapLink}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[13px] font-bold text-green"
            >
              {t('openMap')}
            </a>
          ) : null}
          {locateMsg ? (
            <span role="status" className="text-[13px] text-muted">
              {locateMsg}
            </span>
          ) : null}
        </div>
        <div className="grid gap-x-4 sm:grid-cols-2">
          <Field id="t-lat" label={t('lat')} error={err('originLat')}>
            {(f) => (
              <TextInput
                {...f}
                inputMode="decimal"
                value={form.originLat}
                onChange={(e) => set('originLat', e.target.value)}
              />
            )}
          </Field>
          <Field id="t-lng" label={t('lng')} error={err('originLng')}>
            {(f) => (
              <TextInput
                {...f}
                inputMode="decimal"
                value={form.originLng}
                onChange={(e) => set('originLng', e.target.value)}
              />
            )}
          </Field>
          <Field id="t-base" label={t('base')} error={err('baseFeeVnd')}>
            {(f) => (
              <TextInput
                {...f}
                inputMode="numeric"
                value={form.baseFeeVnd}
                onChange={(e) => set('baseFeeVnd', e.target.value)}
              />
            )}
          </Field>
          <Field id="t-km" label={t('perKm')} error={err('perKmVnd')}>
            {(f) => (
              <TextInput
                {...f}
                inputMode="numeric"
                value={form.perKmVnd}
                onChange={(e) => set('perKmVnd', e.target.value)}
              />
            )}
          </Field>
          <Field id="t-max" label={t('maxKm')} hint={t('maxKmHint')} error={err('maxKm')}>
            {(f) => (
              <TextInput
                {...f}
                inputMode="numeric"
                value={form.maxKm}
                onChange={(e) => set('maxKm', e.target.value)}
              />
            )}
          </Field>
          <Field
            id="t-free"
            label={t('freeOver')}
            hint={t('freeOverHint')}
            error={err('freeOverVnd')}
          >
            {(f) => (
              <TextInput
                {...f}
                inputMode="numeric"
                value={form.freeOverVnd}
                onChange={(e) => set('freeOverVnd', e.target.value)}
              />
            )}
          </Field>
          <Field
            id="t-fkover"
            label={t('freeKmOver')}
            hint={t('freeKmOverHint')}
            error={err('freeKmOverVnd')}
          >
            {(f) => (
              <TextInput
                {...f}
                inputMode="numeric"
                value={form.freeKmOverVnd}
                onChange={(e) => set('freeKmOverVnd', e.target.value)}
              />
            )}
          </Field>
          <Field id="t-fkm" label={t('freeKm')} error={err('freeKm')}>
            {(f) => (
              <TextInput
                {...f}
                inputMode="numeric"
                value={form.freeKm}
                onChange={(e) => set('freeKm', e.target.value)}
              />
            )}
          </Field>
        </div>
        <p className="mt-0 text-[12px] text-muted">{t('rule')}</p>
        <Button type="submit" loading={busy === 'save'} disabled={busy !== null}>
          {t('save')}
        </Button>
      </form>
    </section>
  );
}
