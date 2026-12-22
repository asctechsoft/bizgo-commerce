/**
 * Automatic shipping fee (ADR-0033). Pure functions: no I/O, integer maths only, one documented rounding rule.
 * The tariff is whatever the owner typed in the back-office; nothing here has a default price.
 */

export interface ShippingTariff {
  originLat: number;
  originLng: number;
  originAddress: string;
  baseFeeVnd: bigint;
  perKmVnd: bigint;
  /** Longest distance priced automatically; beyond it the fee stays a manual quote. */
  maxKm: number;
  /** Goods value (after discount) from which shipping is free for every km. null = never fully free. */
  freeOverVnd: bigint | null;
  /** Goods value (after discount) from which the first `freeKm` kilometres are free. null = no allowance. */
  freeKmOverVnd: bigint | null;
  /** Free kilometres for orders reaching `freeKmOverVnd`. 0 when there is no allowance. */
  freeKm: number;
}

/** ROAD = measured by a routing service; STRAIGHT_LINE = great-circle fallback (shorter than the real road). */
export type DistanceSource = 'ROAD' | 'STRAIGHT_LINE';

/** Why no automatic fee could be given (the checkout falls back to "BizGo will quote after confirming"). */
export type ShippingReason = 'NO_LOCATION' | 'TOO_FAR';

/** What an automatic fee was based on. `estimated` = the point came from the typed address, not a pin. */
export interface ShippingBreakdown {
  distanceM: number;
  billedKm: number;
  source: DistanceSource;
  estimated: boolean;
}

export interface ShippingFee {
  feeVnd: bigint;
  billedKm: number;
}

/**
 * Whole kilometres are billed: distance rounds UP to the next km, minimum 1 km.
 * Standard fee = base + perKm x billedKm. Goods value is measured after discount:
 * - at or above `freeOverVnd`: free for every km;
 * - at or above `freeKmOverVnd`: the first `freeKm` km are free. Within them the fee is 0; beyond them only the km
 *   past `freeKm` are charged (perKm x extra km) and the base fee is waived along with the free allowance.
 * Returns null when the distance is over the owner's maximum.
 */
export function feeForDistance(
  tariff: ShippingTariff,
  distanceM: number,
  goodsAfterDiscountVnd: bigint,
): ShippingFee | null {
  const billedKm = Math.max(1, Math.ceil(distanceM / 1000));
  if (billedKm > tariff.maxKm) return null;
  const goods = goodsAfterDiscountVnd;
  if (tariff.freeOverVnd !== null && goods >= tariff.freeOverVnd) return { billedKm, feeVnd: 0n };
  if (tariff.freeKmOverVnd !== null && tariff.freeKm > 0 && goods >= tariff.freeKmOverVnd) {
    const extra = Math.max(0, billedKm - tariff.freeKm);
    return { billedKm, feeVnd: tariff.perKmVnd * BigInt(extra) };
  }
  return { billedKm, feeVnd: tariff.baseFeeVnd + tariff.perKmVnd * BigInt(billedKm) };
}

/** Coordinate on a 1e-5 degree grid (about 1 m) as an integer: a stable key and equality test, no toFixed. */
export const gridCoord = (deg: number): number => Math.round(deg * 1e5);

/** Great-circle distance in metres (haversine), rounded to a whole metre. */
export function straightLineMeters(a: GeoPoint, b: GeoPoint): number {
  const R = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(h))));
}

export interface GeoPoint {
  lat: number;
  lng: number;
}

/** Vietnam bounds, the same limits the address API enforces for pins. */
export function inVietnam(p: GeoPoint): boolean {
  return p.lat >= 8 && p.lat <= 24 && p.lng >= 102 && p.lng <= 118;
}

/** `settings` keys of the owner's tariff (ADR-0033). One row each; nothing is seeded. */
export const SHIPPING_KEYS = {
  enabled: 'shipping.auto_enabled',
  originAddress: 'shipping.origin_address',
  originLat: 'shipping.origin_lat',
  originLng: 'shipping.origin_lng',
  baseFeeVnd: 'shipping.base_fee_vnd',
  perKmVnd: 'shipping.per_km_vnd',
  maxKm: 'shipping.max_km',
  freeOverVnd: 'shipping.free_over_vnd',
  freeKmOverVnd: 'shipping.free_km_over_vnd',
  freeKm: 'shipping.free_km',
} as const;

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * The tariff in force, or null when automatic fees are off or any required number is missing. Base fee, fee per km,
 * maximum distance and the shop position must ALL be set by the owner: a half-filled tariff must never price an order.
 */
export function tariffFromSettings(get: (key: string) => unknown): ShippingTariff | null {
  if (get(SHIPPING_KEYS.enabled) !== true) return null;
  const lat = num(get(SHIPPING_KEYS.originLat));
  const lng = num(get(SHIPPING_KEYS.originLng));
  const base = num(get(SHIPPING_KEYS.baseFeeVnd));
  const perKm = num(get(SHIPPING_KEYS.perKmVnd));
  const maxKm = num(get(SHIPPING_KEYS.maxKm));
  const freeOver = num(get(SHIPPING_KEYS.freeOverVnd));
  const freeKmOver = num(get(SHIPPING_KEYS.freeKmOverVnd));
  const freeKm = num(get(SHIPPING_KEYS.freeKm));
  // the km allowance needs both numbers; a half-set pair is ignored, never guessed
  const allowance =
    freeKmOver !== null &&
    freeKmOver >= 0 &&
    Number.isInteger(freeKmOver) &&
    freeKm !== null &&
    freeKm >= 1 &&
    Number.isInteger(freeKm);
  const address = get(SHIPPING_KEYS.originAddress);
  if (lat === null || lng === null || !inVietnam({ lat, lng })) return null;
  if (base === null || base < 0 || !Number.isInteger(base)) return null;
  if (perKm === null || perKm < 0 || !Number.isInteger(perKm)) return null;
  if (maxKm === null || maxKm < 1 || !Number.isInteger(maxKm)) return null;
  return {
    originLat: lat,
    originLng: lng,
    originAddress: typeof address === 'string' ? address : '',
    baseFeeVnd: BigInt(base),
    perKmVnd: BigInt(perKm),
    maxKm,
    freeOverVnd:
      freeOver !== null && freeOver >= 0 && Number.isInteger(freeOver) ? BigInt(freeOver) : null,
    freeKmOverVnd: allowance ? BigInt(freeKmOver) : null,
    freeKm: allowance ? freeKm : 0,
  };
}
