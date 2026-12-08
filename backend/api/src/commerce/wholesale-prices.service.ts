import { Injectable } from '@nestjs/common';
import { Prisma } from '@bizgo/db';
import { AppError, vndToJson } from '@bizgo/shared';
import { Clock } from '../common/clock';
import { AuditService } from '../infra/audit.service';
import { PrismaService } from '../infra/prisma.service';
import { resolveUnitPrice } from './pricing.engine';

export type WholesaleRuleState = 'LIVE' | 'SCHEDULED' | 'ENDED';

export interface WholesalePriceDto {
  id: string;
  variantId: string;
  sku: string;
  productName: string;
  packLabel: string;
  minQty: number;
  unitPriceVnd: number;
  /** Retail price in force at this quantity (the ceiling a tier price must stay under); null = no retail price. */
  retailPriceVnd: number | null;
  validFrom: Date;
  validTo: Date | null;
  state: WholesaleRuleState;
}

/** A wholesale tier must buy more than one pack: tier 1 is the retail price itself. */
export const MIN_WHOLESALE_QTY = 2;

/**
 * Staff-managed wholesale price tiers (price_rules with channel WHOLESALE). Management only: checkout still
 * prices every order as RETAIL until the owner approves who counts as a wholesale customer (D08), so nothing
 * here changes what a customer is charged today.
 */
@Injectable()
export class WholesalePricesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  async list(q: { q?: string | undefined; state?: WholesaleRuleState | undefined; limit: number }) {
    const now = this.clock.now();
    const needle = q.q?.trim();
    const where: Prisma.PriceRuleWhereInput = {
      channel: 'WHOLESALE',
      ...(needle
        ? {
            variant: {
              OR: [
                { sku: { contains: needle, mode: 'insensitive' } },
                { product: { displayName: { contains: needle, mode: 'insensitive' } } },
              ],
            },
          }
        : {}),
      ...(q.state === 'LIVE'
        ? { validFrom: { lte: now }, OR: [{ validTo: null }, { validTo: { gt: now } }] }
        : q.state === 'SCHEDULED'
          ? { validFrom: { gt: now } }
          : q.state === 'ENDED'
            ? { validTo: { lte: now } }
            : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.priceRule.findMany({
        where,
        orderBy: [{ validFrom: 'desc' }, { id: 'asc' }],
        take: q.limit,
        include: {
          variant: {
            include: {
              product: { select: { displayName: true } },
              priceRules: { where: { channel: 'RETAIL' } },
            },
          },
        },
      }),
      this.prisma.priceRule.count({ where }),
    ]);
    const items: WholesalePriceDto[] = rows.map((r) => {
      const retail = resolveUnitPrice(r.variant.priceRules, r.minQty, now);
      return {
        id: r.id,
        variantId: r.variantId,
        sku: r.variant.sku,
        productName: r.variant.product.displayName,
        packLabel: r.variant.packLabel,
        minQty: r.minQty,
        unitPriceVnd: vndToJson(r.unitPriceVnd),
        retailPriceVnd: retail === null ? null : vndToJson(retail),
        validFrom: r.validFrom,
        validTo: r.validTo,
        state:
          r.validFrom > now
            ? 'SCHEDULED'
            : r.validTo !== null && r.validTo <= now
              ? 'ENDED'
              : 'LIVE',
      };
    });
    return { items, total };
  }

  /**
   * Sets the wholesale price for a quantity break from `validFrom` (default now). Like retail prices, the rule
   * currently in force for the same break is closed at `validFrom`, so there are no gaps or overlaps.
   */
  async set(
    actorId: string,
    p: {
      variantId: string;
      minQty: number;
      unitPriceVnd: number;
      validFrom?: Date | undefined;
    },
    requestId: string,
  ) {
    if (p.minQty < MIN_WHOLESALE_QTY) {
      throw new AppError(
        'VALIDATION_ERROR',
        `Bậc giá sỉ bắt đầu từ ${MIN_WHOLESALE_QTY} đơn vị trở lên.`,
      );
    }
    const variant = await this.prisma.productVariant.findUnique({
      where: { id: p.variantId },
      include: { priceRules: { where: { channel: 'RETAIL' } } },
    });
    if (!variant) throw new AppError('NOT_FOUND', 'Không tìm thấy biến thể SKU.');
    const validFrom = p.validFrom ?? this.clock.now();
    const retail = resolveUnitPrice(variant.priceRules, p.minQty, validFrom);
    if (retail === null) {
      throw new AppError('VALIDATION_ERROR', 'SKU này chưa có giá bán lẻ, hãy đặt giá lẻ trước.');
    }
    if (BigInt(p.unitPriceVnd) >= retail) {
      throw new AppError('VALIDATION_ERROR', 'Giá sỉ phải thấp hơn giá bán lẻ đang áp dụng.');
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        const open = await tx.priceRule.findMany({
          where: {
            variantId: p.variantId,
            channel: 'WHOLESALE',
            minQty: p.minQty,
            tierId: null,
            validFrom: { lt: validFrom },
            OR: [{ validTo: null }, { validTo: { gt: validFrom } }],
          },
        });
        for (const o of open) {
          await tx.priceRule.update({ where: { id: o.id }, data: { validTo: validFrom } });
        }
        const r = await tx.priceRule.create({
          data: {
            variantId: p.variantId,
            channel: 'WHOLESALE',
            minQty: p.minQty,
            unitPriceVnd: BigInt(p.unitPriceVnd),
            validFrom,
            createdBy: actorId,
          },
        });
        await this.audit.record(
          {
            actorId,
            action: 'wholesale_price.set',
            entityType: 'variant',
            entityId: p.variantId,
            after: {
              ruleId: r.id,
              minQty: r.minQty,
              unitPriceVnd: p.unitPriceVnd,
              validFrom: r.validFrom,
              replacedRuleIds: open.map((o) => o.id),
            },
            requestId,
          },
          tx,
        );
        return { id: r.id, variantId: r.variantId, minQty: r.minQty, validFrom: r.validFrom };
      });
    } catch (e) {
      if (String((e as Error).message).includes('price_rules_no_overlap_ex')) {
        throw new AppError(
          'VALIDATION_ERROR',
          'Khoảng hiệu lực bị chồng lấn với một mức giá sỉ đang có.',
        );
      }
      throw e;
    }
  }

  /** Stops a wholesale price now. History is kept: the rule is closed, never deleted. */
  async end(actorId: string, id: string, requestId: string) {
    const now = this.clock.now();
    return this.prisma.$transaction(async (tx) => {
      const rule = await tx.priceRule.findFirst({ where: { id, channel: 'WHOLESALE' } });
      if (!rule) throw new AppError('NOT_FOUND', 'Không tìm thấy mức giá sỉ.');
      if (rule.validTo !== null && rule.validTo <= now) {
        throw new AppError('INVALID_STATE_TRANSITION', 'Mức giá sỉ này đã kết thúc.');
      }
      // a rule that has not started yet is closed at its own start so it never applies
      const closeAt = rule.validFrom > now ? rule.validFrom : now;
      await tx.priceRule.update({ where: { id }, data: { validTo: closeAt } });
      await this.audit.record(
        {
          actorId,
          action: 'wholesale_price.ended',
          entityType: 'variant',
          entityId: rule.variantId,
          after: { ruleId: id, minQty: rule.minQty, endedAt: closeAt },
          requestId,
        },
        tx,
      );
      return { id, validTo: closeAt };
    });
  }
}
