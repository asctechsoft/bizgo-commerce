'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Button, Field, SelectInput, TextInput } from '@bizgo/ui-web';
import type { Address, AddressInput } from '@bizgo/contracts';
import { browserApi } from '@/lib/api';
import { loadDivisions, parsePlace, type Province } from '@/lib/vn-divisions';
import { useNotify } from '@/lib/use-notify';
import { ApiErrorBox } from './ApiErrorBox';
import type { PickedPlace } from './AddressMapPicker';

interface Values {
  receiverName: string;
  phone: string;
  province: string;
  district: string;
  ward: string;
  detail: string;
  label: string;
  building: string;
  deliveryNote: string;
  allowCall: boolean;
  isDefault: boolean;
}

const EMPTY: Values = {
  receiverName: '',
  phone: '',
  province: '',
  district: '',
  ward: '',
  detail: '',
  label: '',
  building: '',
  deliveryNote: '',
  allowCall: true,
  isDefault: false,
};

const PHONE = /^(\+?84|0)\d{9}$/;

function fromAddress(a: Address | null | undefined): Values {
  if (!a) return EMPTY;
  return {
    receiverName: a.receiverName,
    phone: a.phone,
    province: a.province,
    district: a.district,
    ward: a.ward,
    detail: a.detail,
    label: a.label ?? '',
    building: a.building ?? '',
    deliveryNote: a.deliveryNote ?? '',
    allowCall: a.allowCall,
    isDefault: a.isDefault,
  };
}

/** Keeps a saved value selectable even if it is not in the dataset (addresses saved before the lists existed). */
const withCurrent = (names: string[], current: string) =>
  current && !names.includes(current) ? [current, ...names] : names;

/**
 * Create or edit a delivery address. Province / district / ward are chosen from the official Vietnamese lists; a map
 * pick (`prefill`) fills them in and stores the pin. Everything is validated again by the API.
 */
export function AddressForm({
  address,
  prefill,
  onSaved,
  onCancel,
}: {
  address?: Address | null;
  prefill?: PickedPlace | null;
  onSaved: (a: Address) => void;
  onCancel?: () => void;
}) {
  const t = useTranslations('address');
  const notify = useNotify();
  const [tree, setTree] = useState<Province[] | null>(null);
  const [v, setV] = useState<Values>(() => fromAddress(address));
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(
    address?.latitude != null && address.longitude != null
      ? { lat: address.latitude, lng: address.longitude }
      : null,
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  /** What the last map pick could not fill in, so the customer knows to choose it by hand. */
  const [pickGap, setPickGap] = useState<string[]>([]);
  const [apiError, setApiError] = useState<unknown>(null);

  useEffect(() => {
    let alive = true;
    loadDivisions().then((d) => alive && setTree(d));
    return () => {
      alive = false;
    };
  }, []);

  // Switching between "add" and "edit this one" resets the form.
  const editingId = address?.id ?? null;
  useEffect(() => {
    setV(fromAddress(address));
    setPin(
      address?.latitude != null && address.longitude != null
        ? { lat: address.latitude, lng: address.longitude }
        : null,
    );
    setErrors({});
    setPickGap([]);
    setApiError(null);
    // only when a different address (or none) is selected
  }, [editingId]);

  // A confirmed map position fills the location fields it could match and keeps the pin.
  useEffect(() => {
    if (!prefill || !tree) return;
    const parsed = parsePlace(prefill.components, tree);
    setV((cur) => ({
      ...cur,
      ...(parsed.province
        ? {
            province: parsed.province,
            district: parsed.district ?? '',
            ward: parsed.district ? (parsed.ward ?? '') : '',
          }
        : {}),
      ...(parsed.detail ? { detail: parsed.detail } : {}),
    }));
    setPin({ lat: prefill.lat, lng: prefill.lng });
    setPickGap(
      [
        parsed.province ? null : 'province',
        parsed.district ? null : 'district',
        parsed.ward ? null : 'ward',
        parsed.detail ? null : 'detail',
      ].filter((x): x is string => x !== null),
    );
    setErrors({});
    // react to a new confirmation only
  }, [prefill?.nonce, tree]);

  const provinceRow = tree?.find((p) => p.n === v.province);
  const districtRow = provinceRow?.d.find((d) => d.n === v.district);
  const provinces = useMemo(
    () => withCurrent(tree?.map((p) => p.n) ?? [], v.province),
    [tree, v.province],
  );
  const districts = withCurrent(provinceRow?.d.map((d) => d.n) ?? [], v.district);
  const wards = withCurrent(districtRow?.w ?? [], v.ward);
  const wardsRequired = (districtRow?.w.length ?? 1) > 0;

  const set = <K extends keyof Values>(k: K, val: Values[K]) => setV((c) => ({ ...c, [k]: val }));

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = {
      ...v,
      receiverName: v.receiverName.trim(),
      phone: v.phone.replace(/[\s.]/g, ''),
      detail: v.detail.trim(),
    };
    const problems: Record<string, string> = {};
    if (trimmed.receiverName.length < 2) problems.receiverName = t('required');
    if (!trimmed.phone) problems.phone = t('required');
    else if (!PHONE.test(trimmed.phone)) problems.phone = t('phoneInvalid');
    if (!trimmed.province) problems.province = t('required');
    if (!trimmed.district) problems.district = t('required');
    if (!trimmed.ward && wardsRequired) problems.ward = t('required');
    if (!trimmed.detail) problems.detail = t('required');
    setErrors(problems);
    if (Object.keys(problems).length) {
      notify.invalid();
      return;
    }
    const body: AddressInput = {
      receiverName: trimmed.receiverName,
      phone: trimmed.phone,
      province: trimmed.province,
      district: trimmed.district,
      // Island districts have no wards: the API still needs a value, so repeat the district.
      ward: trimmed.ward || trimmed.district,
      detail: trimmed.detail,
      label: trimmed.label.trim() || null,
      building: trimmed.building.trim() || null,
      deliveryNote: trimmed.deliveryNote.trim() || null,
      allowCall: trimmed.allowCall,
      latitude: pin?.lat ?? null,
      longitude: pin?.lng ?? null,
      isDefault: trimmed.isDefault,
    };
    setBusy(true);
    setApiError(null);
    try {
      const saved = editingId
        ? await browserApi().addresses.update(editingId, body)
        : await browserApi().addresses.create(body);
      if (!editingId) {
        setV(EMPTY);
        setPin(null);
      }
      onSaved(saved);
    } catch (e2) {
      setApiError(e2);
      notify.fail(e2);
    } finally {
      setBusy(false);
    }
  }

  const text = (
    k: 'receiverName' | 'phone' | 'detail' | 'building' | 'label',
    max: number,
    extra?: { autoComplete?: string; inputMode?: 'tel' },
  ) => (
    <Field inline id={`addr-${k}`} label={t(k)} error={errors[k]}>
      {(a) => (
        <TextInput
          {...a}
          name={k}
          value={v[k]}
          maxLength={max}
          onChange={(e) => set(k, e.target.value)}
          {...(extra?.autoComplete
            ? { autoComplete: extra.autoComplete }
            : { autoComplete: 'off' })}
          {...(extra?.inputMode ? { inputMode: extra.inputMode } : {})}
        />
      )}
    </Field>
  );

  return (
    <form
      onSubmit={submit}
      noValidate
      className="rounded-card border border-line bg-white p-4"
      aria-label={editingId ? t('editTitle') : t('addTitle')}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0 text-[15px] font-extrabold">
          {editingId ? t('editTitle') : t('formTitle')}
        </h3>
        {pin ? (
          <span className="rounded-full bg-green-mint px-3 py-1 text-[11px] font-bold text-green">
            ✓ {t('pinSynced')}
          </span>
        ) : null}
      </div>
      {pickGap.length > 0 ? (
        <p
          role="alert"
          className="mb-3 mt-0 rounded-control border border-orange bg-[#fff6ec] p-2.5 text-[12px] leading-snug text-orange-deep"
        >
          <b>{t('pickGapTitle')}</b>{' '}
          {t('pickGapText', { fields: pickGap.map((k) => t(k)).join(', ') })}
        </p>
      ) : null}
      {apiError ? <ApiErrorBox error={apiError} /> : null}
      <div className={apiError ? 'mt-4' : ''}>
        {text('receiverName', 100, { autoComplete: 'name' })}
        {text('phone', 20, { autoComplete: 'tel', inputMode: 'tel' })}
        <Field inline id="addr-province" label={t('province')} error={errors.province}>
          {(a) => (
            <SelectInput
              {...a}
              name="province"
              value={v.province}
              disabled={!tree}
              onChange={(e) =>
                setV((c) => ({ ...c, province: e.target.value, district: '', ward: '' }))
              }
            >
              <option value="">{tree ? t('chooseProvince') : t('loadingList')}</option>
              {provinces.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </SelectInput>
          )}
        </Field>
        <Field inline id="addr-district" label={t('district')} error={errors.district}>
          {(a) => (
            <SelectInput
              {...a}
              name="district"
              value={v.district}
              disabled={!v.province}
              onChange={(e) => setV((c) => ({ ...c, district: e.target.value, ward: '' }))}
            >
              <option value="">{t('chooseDistrict')}</option>
              {districts.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </SelectInput>
          )}
        </Field>
        <Field
          inline
          id="addr-ward"
          label={t('ward')}
          error={errors.ward}
          hint={v.district && !wardsRequired ? t('noWards') : undefined}
        >
          {(a) => (
            <SelectInput
              {...a}
              name="ward"
              value={v.ward}
              disabled={!v.district || !wardsRequired}
              onChange={(e) => set('ward', e.target.value)}
            >
              <option value="">{t('chooseWard')}</option>
              {wards.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </SelectInput>
          )}
        </Field>
        {text('detail', 200)}
        {text('building', 200)}
        <Field inline id="addr-deliveryNote" label={t('deliveryNote')}>
          {(a) => (
            <textarea
              {...a}
              name="deliveryNote"
              rows={3}
              maxLength={300}
              value={v.deliveryNote}
              onChange={(e) => set('deliveryNote', e.target.value)}
              className="min-h-tap w-full rounded-control border border-line bg-white px-3 py-2 text-[14px]"
            />
          )}
        </Field>
        {text('label', 60)}
      </div>
      <label className="mb-2 flex items-center gap-2 text-[13px]">
        <input
          type="checkbox"
          checked={v.isDefault}
          disabled={!!address?.isDefault}
          onChange={(e) => set('isDefault', e.target.checked)}
          className="h-5 w-5"
        />
        {t('makeDefault')}
      </label>
      <label className="mb-4 flex items-center gap-2 text-[13px]">
        <input
          type="checkbox"
          checked={v.allowCall}
          onChange={(e) => set('allowCall', e.target.checked)}
          className="h-5 w-5"
        />
        {t('allowCall')}
      </label>
      <div className="grid gap-2 sm:grid-cols-2">
        <Button type="submit" loading={busy}>
          {t('save')}
        </Button>
        <Button
          variant="secondary"
          onClick={
            onCancel ??
            (() => {
              setV(EMPTY);
              setPin(null);
              setErrors({});
              setApiError(null);
            })
          }
        >
          {editingId ? t('cancelEdit') : t('reset')}
        </Button>
      </div>
    </form>
  );
}
