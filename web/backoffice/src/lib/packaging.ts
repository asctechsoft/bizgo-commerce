import { slugify } from '@bizgo/shared';

/**
 * Pick-lists for describing how a product is packed and sold, so staff choose instead of typing.
 * They are only convenience lists of common Vietnamese trade units and sizes: nothing here is a price,
 * a stock figure or a claim about a real product, and every field still allows "Khác" (custom).
 */

/** Đơn vị đóng gói / bán hàng thường dùng. */
export const PACK_UNITS = [
  'Bao',
  'Túi',
  'Gói',
  'Bịch',
  'Hộp',
  'Thùng',
  'Chai',
  'Lon',
  'Lọ',
  'Hũ',
  'Can',
  'Bình',
  'Xô',
  'Khay',
  'Vỉ',
  'Bó',
  'Cuộn',
  'Cái',
  'Quả',
  'Kg',
  'Lít',
] as const;

export interface AmountOption {
  /** Shown to staff and used in the generated name, e.g. "25 kg". */
  label: string;
  /** Net weight in grams; null for volumes (the database field is weight only). */
  grams: number | null;
}

const kg = (n: number): AmountOption => ({ label: `${n} kg`.replace('.', ','), grams: n * 1000 });
const g = (n: number): AmountOption => ({ label: `${n} g`, grams: n });
const ml = (n: number): AmountOption => ({ label: `${n} ml`, grams: null });
const lit = (n: number): AmountOption => ({ label: `${n} lít`, grams: null });

export const WEIGHT_OPTIONS: AmountOption[] = [
  g(50),
  g(100),
  g(200),
  g(250),
  g(300),
  g(400),
  g(500),
  kg(1),
  kg(2),
  kg(2.5),
  kg(3),
  kg(5),
  kg(10),
  kg(15),
  kg(20),
  kg(25),
  kg(30),
  kg(40),
  kg(50),
];

export const VOLUME_OPTIONS: AmountOption[] = [
  ml(100),
  ml(250),
  ml(330),
  ml(500),
  lit(1),
  lit(2),
  lit(5),
  lit(10),
  lit(20),
];

export const STORAGE_CLASSES = ['DRY', 'AMBIENT', 'CHILLED', 'FROZEN', 'FRAGILE'] as const;
export type StorageClassValue = (typeof STORAGE_CLASSES)[number];

/** Form state of one packaging type. */
export interface PackValue {
  unit: string;
  /** Used when `unit` is the custom sentinel. */
  unitCustom: string;
  /** '' = not set, `w:<index>` / `v:<index>` = an option, 'custom' = free gram value. */
  amount: string;
  customGrams: string;
  label: string;
  labelTouched: boolean;
  sku: string;
  skuTouched: boolean;
  storageClass: '' | StorageClassValue;
}

export const CUSTOM = '__custom__';

export const emptyPack = (): PackValue => ({
  unit: '',
  unitCustom: '',
  amount: '',
  customGrams: '',
  label: '',
  labelTouched: false,
  sku: '',
  skuTouched: false,
  storageClass: '',
});

export function unitOf(p: PackValue): string {
  return (p.unit === CUSTOM ? p.unitCustom : p.unit).trim();
}

/** Resolved amount: display label and grams (null when volume, custom text or unset). */
export function amountOf(p: PackValue): { label: string; grams: number | null } | null {
  if (p.amount.startsWith('w:')) {
    const o = WEIGHT_OPTIONS[Number(p.amount.slice(2))];
    return o ? { label: o.label, grams: o.grams } : null;
  }
  if (p.amount.startsWith('v:')) {
    const o = VOLUME_OPTIONS[Number(p.amount.slice(2))];
    return o ? { label: o.label, grams: null } : null;
  }
  if (p.amount === 'custom' && /^\d+$/.test(p.customGrams.trim()) && Number(p.customGrams) >= 1) {
    const n = Number(p.customGrams);
    return { label: n >= 1000 && n % 1000 === 0 ? `${n / 1000} kg` : `${n} g`, grams: n };
  }
  return null;
}

/** "Bao" + "25 kg" → "Bao 25 kg". */
export function composeLabel(p: PackValue): string {
  const unit = unitOf(p);
  const amount = amountOf(p);
  return [unit, amount?.label].filter(Boolean).join(' ');
}

/** Suggested SKU: PRODUCT-UNIT-AMOUNT, ASCII upper case. Staff can overwrite it; uniqueness is checked by the API. */
export function suggestSku(productName: string, p: PackValue): string {
  const part = (v: string) => slugify(v).replace(/-/g, '').toUpperCase();
  const head = slugify(productName).toUpperCase();
  return [head, part(unitOf(p)), part(amountOf(p)?.label ?? '')]
    .filter(Boolean)
    .join('-')
    .slice(0, 64);
}

/** Apply a change and refresh the auto-filled name/SKU unless staff already edited them. */
export function updatePack(
  prev: PackValue,
  patch: Partial<PackValue>,
  productName: string,
): PackValue {
  const next = { ...prev, ...patch };
  if (!next.labelTouched) next.label = composeLabel(next);
  if (!next.skuTouched) next.sku = productName.trim() ? suggestSku(productName, next) : '';
  return next;
}

export function packError(p: PackValue): boolean {
  if (!unitOf(p)) return true;
  if (p.label.trim().length < 1) return true;
  if (!/^[A-Za-z0-9._-]{3,64}$/.test(p.sku.trim())) return true;
  if (p.amount === 'custom' && !amountOf(p)) return true;
  return false;
}

export function toVariantFields(p: PackValue) {
  const amount = amountOf(p);
  return {
    sku: p.sku.trim(),
    packLabel: p.label.trim(),
    sellableUnit: unitOf(p),
    ...(amount?.grams ? { netWeightG: amount.grams } : {}),
    ...(p.storageClass ? { storageClass: p.storageClass } : {}),
  };
}
