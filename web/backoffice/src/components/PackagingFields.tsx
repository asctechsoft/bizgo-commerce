'use client';

import { useTranslations } from 'next-intl';
import { Field, SelectInput, TextInput } from '@bizgo/ui-web';
import {
  CUSTOM,
  PACK_UNITS,
  STORAGE_CLASSES,
  VOLUME_OPTIONS,
  WEIGHT_OPTIONS,
  updatePack,
  type PackValue,
  type StorageClassValue,
} from '@/lib/packaging';

/**
 * Choose-don't-type fields for one packaging type: unit, size, storage class from pick-lists, with the
 * pack name and SKU filled in automatically (staff may overwrite either; the API checks SKU uniqueness).
 * Layout: the three choices on one row, the two auto-filled values on the next.
 */
export function PackagingFields({
  idPrefix,
  value,
  onChange,
  productName,
}: {
  idPrefix: string;
  value: PackValue;
  onChange: (next: PackValue) => void;
  productName: string;
}) {
  const t = useTranslations('packaging');
  const set = (patch: Partial<PackValue>) => onChange(updatePack(value, patch, productName));
  const customUnit = value.unit === CUSTOM;
  const customAmount = value.amount === 'custom';

  return (
    <div className="mt-1">
      <div className="grid gap-x-3 sm:grid-cols-3">
        <Field id={`${idPrefix}-unit`} label={t('unit')}>
          {(a) => (
            <SelectInput
              {...a}
              value={value.unit}
              onChange={(e) => set({ unit: e.target.value })}
              required
            >
              <option value="" disabled>
                {t('pickUnit')}
              </option>
              {PACK_UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
              <option value={CUSTOM}>{t('other')}</option>
            </SelectInput>
          )}
        </Field>

        <Field id={`${idPrefix}-amount`} label={t('amount')}>
          {(a) => (
            <SelectInput
              {...a}
              value={value.amount}
              onChange={(e) => set({ amount: e.target.value })}
            >
              <option value="">{t('noAmount')}</option>
              <optgroup label={t('weights')}>
                {WEIGHT_OPTIONS.map((o, i) => (
                  <option key={o.label} value={`w:${i}`}>
                    {o.label}
                  </option>
                ))}
              </optgroup>
              <optgroup label={t('volumes')}>
                {VOLUME_OPTIONS.map((o, i) => (
                  <option key={o.label} value={`v:${i}`}>
                    {o.label}
                  </option>
                ))}
              </optgroup>
              <option value="custom">{t('otherWeight')}</option>
            </SelectInput>
          )}
        </Field>

        <Field id={`${idPrefix}-storage`} label={t('storage')}>
          {(a) => (
            <SelectInput
              {...a}
              value={value.storageClass}
              onChange={(e) => set({ storageClass: e.target.value as '' | StorageClassValue })}
            >
              <option value="">{t('noStorage')}</option>
              {STORAGE_CLASSES.map((s) => (
                <option key={s} value={s}>
                  {t(`storageClasses.${s}`)}
                </option>
              ))}
            </SelectInput>
          )}
        </Field>
      </div>

      {customUnit || customAmount ? (
        <div className="grid gap-x-3 sm:grid-cols-3">
          {customUnit ? (
            <Field id={`${idPrefix}-unit-c`} label={t('unitCustom')}>
              {(a) => (
                <TextInput
                  {...a}
                  maxLength={40}
                  value={value.unitCustom}
                  onChange={(e) => set({ unitCustom: e.target.value })}
                />
              )}
            </Field>
          ) : (
            <span />
          )}
          {customAmount ? (
            <Field id={`${idPrefix}-grams`} label={t('customGrams')}>
              {(a) => (
                <TextInput
                  {...a}
                  inputMode="numeric"
                  maxLength={9}
                  value={value.customGrams}
                  onChange={(e) => set({ customGrams: e.target.value })}
                />
              )}
            </Field>
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-x-3 sm:grid-cols-2">
        <Field id={`${idPrefix}-label`} label={t('label')}>
          {(a) => (
            <TextInput
              {...a}
              maxLength={120}
              placeholder={t('labelPlaceholder')}
              value={value.label}
              onChange={(e) => onChange({ ...value, label: e.target.value, labelTouched: true })}
            />
          )}
        </Field>

        <Field
          id={`${idPrefix}-sku`}
          label={t('sku')}
          hint={productName.trim() ? undefined : t('skuNeedName')}
        >
          {(a) => (
            <TextInput
              {...a}
              maxLength={64}
              placeholder={t('skuPlaceholder')}
              value={value.sku}
              onChange={(e) => onChange({ ...value, sku: e.target.value, skuTouched: true })}
            />
          )}
        </Field>
      </div>
    </div>
  );
}
