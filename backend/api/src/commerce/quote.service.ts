import { Injectable } from '@nestjs/common';
import type { Prisma } from '@bizgo/db';
import { AppError, vndToJson } from '@bizgo/shared';
import { Clock } from '../common/clock';
import { PrismaService } from '../infra/prisma.service';
import { InventoryService } from './inventory.service';
import {
  computeQuote,
  type QuoteBlocker,
  type QuoteLineInput,
  type QuoteResult,
  type StorageClassName,
} from './pricing.engine';
import { PromotionsService } from './promotions.service';
import { SettingsService } from './settings.service';
import { DistanceService } from './distance.service';
import {
  feeForDistance,
  gridCoord,
  type DistanceSource,
  type GeoPoint,
  type ShippingReason,
  type ShippingTariff,
} from './shipping-fee';

type Db = Prisma.TransactionClient | PrismaService;

export interface QuoteItemInput {
  variantId: string;
  quantity: number;
}

export interface QuoteDto {
  quoteId: string;
  version: number;
  expiresAt: Date;
  currency: 'VND';
  lines: {
    variantId: string;
    sku: string;
    name: string;
    packLabel: string;
    quantity: number;
    unitPriceVnd: number | null;
    lineTotalVnd: number | null;
  }[];
  subtotalVnd: number | null;
  discountVnd: number;
  promoCode: string | null;
  shippingFeeVnd: number | null;
  shippingNote: 'MANUAL_QUOTE' | null;
  /** Metres behind an automatic fee; null for a manual quote. */
  shippingDistanceM: number | null;
  /** Whole kilometres the fee was billed on (distance rounded up, minimum 1). */
  shippingBilledKm: number | null;
  shippingDistanceSource: DistanceSource | null;
  /** true = the point was found from the typed address (no pin): an estimate. */
  shippingEstimated: boolean | null;
  /** Why the fee stayed a manual quote although automatic fees are on. */
  shippingReason: ShippingReason | null;
  totalVnd: number | null;
  canPlaceOrder: boolean;
  blockers: QuoteBlocker[];
}

/**
 * Distance measured when a quote was made. It is stored in the quote snapshot so placing the order re-prices from
 * the SAME distance (no map call inside the order transaction) and only while the shop position and the address are
 * unchanged since then; otherwise the order falls back to a fresh quote.
 */
export interface StoredDistance {
  meters: number;
  source: DistanceSource;
  estimated: boolean;
  origin: GeoPoint;
  dest: GeoPoint;
  /** Address row version the point belongs to (ISO of updatedAt). */
  addressStamp: string;
}

export interface BuiltQuote {
  result: QuoteResult;
  items: QuoteItemInput[];
  address: { id: string; province: string } | null;
  /** Set when a valid promotion code is applied; consumed by order creation. */
  promotion: { id: string; code: string; discountVnd: bigint } | null;
  /** The distance the shipping fee was based on (null = none was usable). */
  distance: StoredDistance | null;
}

type AddressRow = {
  id: string;
  province: string;
  district: string;
  ward: string;
  detail: string;
  building: string | null;
  latitude: { toNumber(): number } | null;
  longitude: { toNumber(): number } | null;
  updatedAt: Date;
};

const same = (a: GeoPoint, b: GeoPoint) =>
  gridCoord(a.lat) === gridCoord(b.lat) && gridCoord(a.lng) === gridCoord(b.lng);

/** Quote = server-side, versioned, expiring snapshot. The client never supplies a price (ADR-0006/0010). */
@Injectable()
export class QuoteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly settings: SettingsService,
    private readonly promotions: PromotionsService,
    private readonly clock: Clock,
    private readonly distances: DistanceService,
  ) {}

  /** Re-prices from live data. Reused by order creation (inside its transaction) to re-validate. */
  async build(
    db: Db,
    userId: string,
    input: {
      items?: QuoteItemInput[] | undefined;
      addressId?: string | null | undefined;
      promoCode?: string | null | undefined;
      /**
       * Distance already measured for this quote (order placement passes the snapshot's). `undefined` = measure now,
       * which may call a map service: only do that OUTSIDE a database transaction.
       */
      distance?: StoredDistance | null | undefined;
    },
  ): Promise<BuiltQuote> {
    let items = input.items;
    if (!items) {
      const cart = await db.cart.findUnique({ where: { userId }, include: { items: true } });
      items = (cart?.items ?? []).map((i) => ({ variantId: i.variantId, quantity: i.quantity }));
    }
    // merge duplicate variants so a client cannot dodge per-variant limits by splitting lines
    const merged = new Map<string, number>();
    for (const i of items) merged.set(i.variantId, (merged.get(i.variantId) ?? 0) + i.quantity);
    const normalized = [...merged.entries()]
      .map(([variantId, quantity]) => ({ variantId, quantity }))
      .sort((a, b) => a.variantId.localeCompare(b.variantId));

    const now = this.clock.now();
    const variants = await db.productVariant.findMany({
      where: { id: { in: normalized.map((i) => i.variantId) } },
      include: {
        product: true,
        priceRules: { where: { channel: 'RETAIL', validFrom: { lte: now } } },
      },
    });
    const byId = new Map(variants.map((v) => [v.id, v]));
    const stock = await this.inventory.bestStock(db, [...byId.keys()]);

    const lines: QuoteLineInput[] = [];
    for (const i of normalized) {
      const v = byId.get(i.variantId);
      if (!v)
        throw new AppError('NOT_FOUND', 'Không tìm thấy sản phẩm trong giỏ hàng.', [
          { variantId: i.variantId },
        ]);
      lines.push({
        variantId: v.id,
        sku: v.sku,
        name: v.product.displayName,
        packLabel: v.packLabel,
        netWeightG: v.netWeightG,
        storageClass: (v.storageClass as StorageClassName | null) ?? null,
        variantActive: v.status === 'ACTIVE',
        productActive: v.product.status === 'ACTIVE',
        isTest: v.isTest,
        minQty: v.minQty,
        maxQty: v.maxQty,
        quantityStep: v.quantityStep,
        quantity: i.quantity,
        rules: v.priceRules.map((r) => ({
          minQty: r.minQty,
          unitPriceVnd: r.unitPriceVnd,
          validFrom: r.validFrom,
          validTo: r.validTo,
          priority: r.priority,
        })),
        available: stock.get(v.id)?.available ?? 0n,
      });
    }

    let address: { id: string; province: string } | null = null;
    let addressRow: AddressRow | null = null;
    if (input.addressId) {
      const a = await db.address.findFirst({
        where: { id: input.addressId, userId, deletedAt: null },
      });
      if (!a) throw new AppError('NOT_FOUND', 'Không tìm thấy địa chỉ.');
      address = { id: a.id, province: a.province };
      addressRow = a;
    }

    const { policy, tariff } = await this.settings.commerce(db);
    let result = computeQuote(lines, address, policy, now);
    let promotion: BuiltQuote['promotion'] = null;
    const code = input.promoCode?.trim();
    if (code && result.subtotalVnd !== null) {
      try {
        const ev = await this.promotions.evaluate(db, {
          code,
          subtotal: result.subtotalVnd,
          userId,
        });
        promotion = {
          id: ev.promotion.id,
          code: ev.promotion.code,
          discountVnd: ev.discountVnd,
        };
        result = {
          ...result,
          discountVnd: ev.discountVnd,
          promoCode: ev.promotion.code,
          totalVnd: result.canPlaceOrder ? result.subtotalVnd - ev.discountVnd : null,
        };
      } catch (err) {
        if (!(err instanceof AppError)) throw err;
        // an unusable code blocks the order until the customer removes or fixes it
        result = {
          ...result,
          canPlaceOrder: false,
          totalVnd: null,
          blockers: [...result.blockers, { code: err.code, message: err.message }],
        };
      }
    }
    let distance: StoredDistance | null = null;
    if (policy.shippingPolicy === 'DISTANCE' && tariff && addressRow) {
      const priced = await this.priceShipping(result, tariff, addressRow, input.distance);
      result = priced.result;
      distance = priced.distance;
    }
    return { result, items: normalized, address, promotion, distance };
  }

  /**
   * Automatic shipping fee (ADR-0033): distance from the shop to the delivery point x the owner's tariff.
   * Anything that prevents a price (no position, too far) leaves the fee as the usual manual quote, with the reason.
   */
  private async priceShipping(
    result: QuoteResult,
    tariff: ShippingTariff,
    a: AddressRow,
    given: StoredDistance | null | undefined,
  ): Promise<{ result: QuoteResult; distance: StoredDistance | null }> {
    const origin = { lat: tariff.originLat, lng: tariff.originLng };
    const stamp = a.updatedAt.toISOString();
    let distance: StoredDistance | null;
    if (given !== undefined) {
      // Re-use only if nothing it depends on has changed; else treat as unknown (the order then asks for a new quote).
      distance = given && same(given.origin, origin) && given.addressStamp === stamp ? given : null;
    } else {
      distance = await this.measure(origin, a, stamp);
    }
    if (!distance) return { result: { ...result, shippingReason: 'NO_LOCATION' }, distance: null };

    const goods = (result.subtotalVnd ?? 0n) - result.discountVnd;
    const fee = feeForDistance(tariff, distance.meters, goods);
    if (!fee) return { result: { ...result, shippingReason: 'TOO_FAR' }, distance };
    return {
      distance,
      result: {
        ...result,
        shippingFeeVnd: fee.feeVnd,
        shippingNote: null,
        shipping: {
          distanceM: distance.meters,
          billedKm: fee.billedKm,
          source: distance.source,
          estimated: distance.estimated,
        },
        totalVnd:
          result.canPlaceOrder && result.subtotalVnd !== null
            ? result.subtotalVnd - result.discountVnd + fee.feeVnd
            : null,
      },
    };
  }

  /** The customer's pin when there is one, else the typed address looked up on the map (an estimate). */
  private async measure(
    origin: GeoPoint,
    a: AddressRow,
    stamp: string,
  ): Promise<StoredDistance | null> {
    let dest: GeoPoint | null = null;
    let estimated = false;
    if (a.latitude !== null && a.longitude !== null) {
      dest = { lat: a.latitude.toNumber(), lng: a.longitude.toNumber() };
    } else {
      dest = await this.distances.geocode([
        a.detail,
        a.building ?? '',
        a.ward,
        a.district,
        a.province,
      ]);
      estimated = true;
    }
    if (!dest) return null;
    const d = await this.distances.between(origin, dest);
    return { meters: d.meters, source: d.source, estimated, origin, dest, addressStamp: stamp };
  }

  toDto(q: { id: string; version: number; expiresAt: Date }, r: QuoteResult): QuoteDto {
    const n = (v: bigint | null) => (v === null ? null : vndToJson(v));
    return {
      quoteId: q.id,
      version: q.version,
      expiresAt: q.expiresAt,
      currency: 'VND',
      lines: r.lines.map((l) => ({
        variantId: l.variantId,
        sku: l.sku,
        name: l.name,
        packLabel: l.packLabel,
        quantity: l.quantity,
        unitPriceVnd: n(l.unitPriceVnd),
        lineTotalVnd: n(l.lineTotalVnd),
      })),
      subtotalVnd: n(r.subtotalVnd),
      discountVnd: vndToJson(r.discountVnd),
      promoCode: r.promoCode,
      shippingFeeVnd: n(r.shippingFeeVnd),
      shippingNote: r.shippingNote,
      shippingDistanceM: r.shipping?.distanceM ?? null,
      shippingBilledKm: r.shipping?.billedKm ?? null,
      shippingDistanceSource: r.shipping?.source ?? null,
      shippingEstimated: r.shipping ? r.shipping.estimated : null,
      shippingReason: r.shippingReason,
      totalVnd: n(r.totalVnd),
      canPlaceOrder: r.canPlaceOrder,
      blockers: r.blockers,
    };
  }

  async create(
    userId: string,
    input: {
      items?: QuoteItemInput[] | undefined;
      addressId?: string | null | undefined;
      promoCode?: string | null | undefined;
      distance?: StoredDistance | null | undefined;
    },
    db: Db = this.prisma,
  ): Promise<QuoteDto> {
    const built = await this.build(db, userId, input);
    const { flags } = await this.settings.commerce(db);
    const expiresAt = new Date(this.clock.now().getTime() + flags.quoteTtlSeconds * 1000);
    const dto0 = this.toDto({ id: 'pending', version: 1, expiresAt }, built.result);
    const row = await db.checkoutQuote.create({
      data: {
        userId,
        addressId: built.address?.id ?? null,
        snapshot: {
          items: built.items,
          promoCode: built.promotion?.code ?? null,
          lines: dto0.lines,
          subtotalVnd: dto0.subtotalVnd,
          shippingFeeVnd: dto0.shippingFeeVnd,
          distance: built.distance,
          totalVnd: dto0.totalVnd,
        } as unknown as Prisma.InputJsonValue,
        canPlaceOrder: built.result.canPlaceOrder,
        totalVnd: built.result.totalVnd,
        expiresAt,
      },
    });
    return this.toDto({ id: row.id, version: row.version, expiresAt }, built.result);
  }
}
