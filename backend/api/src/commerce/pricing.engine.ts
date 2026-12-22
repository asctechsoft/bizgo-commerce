import type { ErrorCode } from '@bizgo/shared';
import type { ShippingBreakdown, ShippingReason } from './shipping-fee';

/**
 * Pure checkout-quote engine (ADR-0010). No I/O: everything it needs is passed in, so it is unit-tested
 * exhaustively. It NEVER invents a price, shipping fee or tax: undetermined inputs become blockers.
 */
export type StorageClassName = 'DRY' | 'AMBIENT' | 'CHILLED' | 'FROZEN' | 'FRAGILE';

export interface PriceRuleInput {
  minQty: number;
  unitPriceVnd: bigint;
  /** Staff-entered original price, display only (ADR-0020). Never used to charge. */
  compareAtVnd?: bigint | null;
  validFrom: Date;
  validTo: Date | null;
  priority: number;
}

export interface QuoteLineInput {
  variantId: string;
  sku: string;
  name: string;
  packLabel: string;
  netWeightG: number | null;
  storageClass: StorageClassName | null;
  variantActive: boolean;
  productActive: boolean;
  isTest: boolean;
  minQty: number;
  maxQty: number | null;
  quantityStep: number;
  quantity: number;
  rules: PriceRuleInput[];
  /** available = on_hand - reserved - quarantined in the best warehouse (0 when no stock row) */
  available: bigint;
}

export interface QuotePolicy {
  appEnv: string;
  /** DISTANCE = the owner's tariff prices the fee from the distance (ADR-0033). */
  shippingPolicy: 'BLOCK' | 'MANUAL_QUOTE' | 'DISTANCE';
  taxPolicy: 'UNDETERMINED' | 'INCLUSIVE' | 'EXEMPT';
  allowedProvinces: string[];
  chilledProvinces: string[];
}

export interface QuoteBlocker {
  code: ErrorCode;
  variantId?: string;
  message: string;
}

export interface QuoteLine {
  variantId: string;
  sku: string;
  name: string;
  packLabel: string;
  quantity: number;
  unitPriceVnd: bigint | null;
  lineTotalVnd: bigint | null;
}

export interface QuoteResult {
  lines: QuoteLine[];
  subtotalVnd: bigint | null;
  /** Promotion discount applied by the quote service on top of computeQuote (0 here). */
  discountVnd: bigint;
  promoCode: string | null;
  shippingFeeVnd: bigint | null;
  shippingNote: 'MANUAL_QUOTE' | null;
  /** Distance behind an automatic fee (set by the quote service, not by computeQuote). */
  shipping: ShippingBreakdown | null;
  /** Why an automatic policy could not price the fee (the fee then stays a manual quote). */
  shippingReason: ShippingReason | null;
  totalVnd: bigint | null;
  canPlaceOrder: boolean;
  blockers: QuoteBlocker[];
}

function liveRule(rules: PriceRuleInput[], qty: number, now: Date): PriceRuleInput | undefined {
  return rules
    .filter((r) => r.validFrom <= now && (r.validTo === null || r.validTo > now) && r.minQty <= qty)
    .sort((a, b) => b.minQty - a.minQty || b.priority - a.priority)[0];
}

/** Best matching price: highest min_qty not above `qty`, then highest priority; only rules valid at `now`. */
export function resolveUnitPrice(rules: PriceRuleInput[], qty: number, now: Date): bigint | null {
  return liveRule(rules, qty, now)?.unitPriceVnd ?? null;
}

/**
 * Whole-percent discount between an original and the charged price, rounded DOWN so a badge never promises more
 * than the customer gets. null when there is no original price, it is not higher, or the gap is under 1%.
 */
export function discountPercent(
  unitPriceVnd: bigint,
  compareAtVnd: bigint | null | undefined,
): number | null {
  if (compareAtVnd === null || compareAtVnd === undefined || compareAtVnd <= unitPriceVnd)
    return null;
  const pct = Number(((compareAtVnd - unitPriceVnd) * 100n) / compareAtVnd);
  return pct >= 1 ? pct : null;
}

/** Charged price plus the optional display-only original price and the derived discount, at `qty`. */
export function resolvePrice(
  rules: PriceRuleInput[],
  qty: number,
  now: Date,
): { unitPriceVnd: bigint; compareAtVnd: bigint | null; discountPercent: number | null } | null {
  const r = liveRule(rules, qty, now);
  if (!r) return null;
  const compareAt =
    r.compareAtVnd !== null && r.compareAtVnd !== undefined && r.compareAtVnd > r.unitPriceVnd
      ? r.compareAtVnd
      : null;
  return {
    unitPriceVnd: r.unitPriceVnd,
    compareAtVnd: compareAt,
    discountPercent: discountPercent(r.unitPriceVnd, compareAt),
  };
}

export function computeQuote(
  lines: QuoteLineInput[],
  address: { province: string } | null,
  policy: QuotePolicy,
  now: Date,
): QuoteResult {
  const blockers: QuoteBlocker[] = [];
  const out: QuoteLine[] = [];
  const add = (code: ErrorCode, message: string, variantId?: string) =>
    blockers.push({ code, message, ...(variantId ? { variantId } : {}) });

  if (lines.length === 0) {
    add('VALIDATION_ERROR', 'Giỏ hàng trống.');
  }

  for (const l of lines) {
    const unit = resolveUnitPrice(l.rules, l.quantity, now);
    out.push({
      variantId: l.variantId,
      sku: l.sku,
      name: l.name,
      packLabel: l.packLabel,
      quantity: l.quantity,
      unitPriceVnd: unit,
      lineTotalVnd: unit === null ? null : unit * BigInt(l.quantity),
    });

    if (!l.variantActive || !l.productActive || (l.isTest && policy.appEnv === 'production')) {
      add('SKU_NOT_READY', `${l.name} chưa được mở bán.`, l.variantId);
      continue; // no point validating price/stock of an unsellable SKU
    }
    if (unit === null) add('PRICE_NOT_SET', `${l.name} chưa có giá bán.`, l.variantId);
    if (
      !Number.isInteger(l.quantity) ||
      l.quantity < l.minQty ||
      (l.maxQty !== null && l.quantity > l.maxQty) ||
      (l.quantity - l.minQty) % l.quantityStep !== 0
    ) {
      add('QUANTITY_INVALID', `Số lượng của ${l.name} không hợp lệ.`, l.variantId);
    } else if (l.available < BigInt(l.quantity)) {
      add('OUT_OF_STOCK', `${l.name} không đủ hàng.`, l.variantId);
    }
  }

  const classes = new Set(
    lines.map((l) => l.storageClass).filter((c): c is StorageClassName => c !== null),
  );
  if (classes.size > 1) {
    add('STORAGE_CLASS_CONFLICT', 'Giỏ hàng có nhóm bảo quản khác nhau, cần tách đơn.');
  }

  if (!address) {
    add('ADDRESS_REQUIRED', 'Vui lòng chọn địa chỉ giao hàng.');
  } else {
    if (!policy.allowedProvinces.includes(address.province)) {
      add('DELIVERY_UNSUPPORTED', 'Chưa hỗ trợ giao hàng tới khu vực này.');
    }
    const needsCold = [...classes].some((c) => c === 'CHILLED' || c === 'FROZEN');
    if (needsCold && !policy.chilledProvinces.includes(address.province)) {
      add('DELIVERY_UNSUPPORTED', 'Hàng lạnh/đông lạnh chưa được giao tới khu vực này.');
    }
  }

  if (policy.shippingPolicy === 'BLOCK') {
    add('SHIPPING_FEE_UNDETERMINED', 'Chưa xác định được phí vận chuyển.');
  }
  if (policy.taxPolicy === 'UNDETERMINED') {
    add('TAX_POLICY_UNDETERMINED', 'Chưa xác định chính sách thuế.');
  }

  const priced = out.every((l) => l.lineTotalVnd !== null) && out.length > 0;
  const subtotal = priced ? out.reduce((a, l) => a + (l.lineTotalVnd as bigint), 0n) : null;
  const canPlaceOrder = blockers.length === 0;
  return {
    lines: out,
    subtotalVnd: subtotal,
    discountVnd: 0n,
    promoCode: null,
    shippingFeeVnd: null, // never fabricated: only the owner's tariff may price it (quote service, ADR-0033)
    // DISTANCE starts as a manual quote and is upgraded once a distance is known and inside the maximum
    shippingNote: policy.shippingPolicy === 'BLOCK' ? null : 'MANUAL_QUOTE',
    shipping: null,
    shippingReason: null,
    totalVnd: canPlaceOrder ? subtotal : null,
    canPlaceOrder,
    blockers,
  };
}
