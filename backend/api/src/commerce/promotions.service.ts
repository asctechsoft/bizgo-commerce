import { Injectable } from '@nestjs/common';
import { Prisma } from '@bizgo/db';
import { AppError, vndToJson } from '@bizgo/shared';
import { Clock } from '../common/clock';
import { AuditService } from '../infra/audit.service';
import { PrismaService } from '../infra/prisma.service';

type Db = PrismaService | Prisma.TransactionClient;

export const PROMO_CODE_RE = /^[A-Z0-9_-]{3,30}$/;
export type PromotionState = 'LIVE' | 'SCHEDULED' | 'ENDED' | 'PAUSED' | 'EXHAUSTED';

export interface PromotionRow {
  id: string;
  code: string;
  type: 'PERCENT' | 'FIXED';
  value: bigint;
  minSubtotalVnd: bigint | null;
  maxDiscountVnd: bigint | null;
  usageLimit: number | null;
  usedCount: number;
  perUserLimit: number;
  validFrom: Date;
  validTo: Date | null;
  isActive: boolean;
}

/**
 * Discount of one order for a promotion, in whole VND. PERCENT rounds down (never gives more than promised),
 * then the optional cap applies, and the result can never exceed the goods value or go below zero.
 */
export function discountFor(
  p: Pick<PromotionRow, 'type' | 'value' | 'maxDiscountVnd'>,
  subtotal: bigint,
): bigint {
  let d = p.type === 'PERCENT' ? (subtotal * p.value) / 100n : p.value;
  if (p.maxDiscountVnd !== null && d > p.maxDiscountVnd) d = p.maxDiscountVnd;
  if (d > subtotal) d = subtotal;
  return d < 0n ? 0n : d;
}

export function promotionState(p: PromotionRow, now: Date): PromotionState {
  if (!p.isActive) return 'PAUSED';
  if (p.validTo !== null && p.validTo <= now) return 'ENDED';
  if (p.validFrom > now) return 'SCHEDULED';
  if (p.usageLimit !== null && p.usedCount >= p.usageLimit) return 'EXHAUSTED';
  return 'LIVE';
}

const bad = (message: string) =>
  new AppError('VALIDATION_ERROR', message, [{ field: 'promoCode' }]);

export interface PromotionDto {
  id: string;
  code: string;
  name: string;
  type: 'PERCENT' | 'FIXED';
  value: number;
  minSubtotalVnd: number | null;
  maxDiscountVnd: number | null;
  usageLimit: number | null;
  usedCount: number;
  perUserLimit: number;
  validFrom: Date;
  validTo: Date | null;
  state: PromotionState;
  /** Sum of discounts given through this code. */
  discountedVnd: number;
}

@Injectable()
export class PromotionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  // ───────────── checkout side ─────────────

  /**
   * Validates a code for a basket and returns the discount. Throws a VALIDATION_ERROR (field promoCode) with a
   * customer-readable reason. Read-only: usage is only consumed by `redeem` when the order is placed.
   */
  async evaluate(
    db: Db,
    input: { code: string; subtotal: bigint; userId: string },
  ): Promise<{ promotion: PromotionRow; discountVnd: bigint }> {
    const code = input.code.trim().toUpperCase();
    const p = await db.promotion.findUnique({ where: { code } });
    if (!p) throw bad('Mã khuyến mại không đúng.');
    const now = this.clock.now();
    const state = promotionState(p, now);
    if (state === 'PAUSED' || state === 'ENDED') throw bad('Mã khuyến mại đã hết hiệu lực.');
    if (state === 'SCHEDULED') throw bad('Mã khuyến mại chưa đến thời gian áp dụng.');
    if (state === 'EXHAUSTED') throw bad('Mã khuyến mại đã hết lượt dùng.');
    if (p.minSubtotalVnd !== null && input.subtotal < p.minSubtotalVnd) {
      throw bad('Đơn hàng chưa đạt giá trị tối thiểu để dùng mã này.');
    }
    const used = await db.promotionRedemption.count({
      where: { promotionId: p.id, userId: input.userId },
    });
    if (used >= p.perUserLimit) throw bad('Bạn đã dùng hết lượt của mã này.');
    return { promotion: p, discountVnd: discountFor(p, input.subtotal) };
  }

  /**
   * Consumes one use inside the order transaction. The conditional UPDATE takes the promotion's row lock, so two
   * orders racing for the last use (or one customer racing their own limit) are serialised: the loser throws and
   * its whole order rolls back.
   */
  async redeem(
    tx: Prisma.TransactionClient,
    input: { promotionId: string; orderId: string; userId: string; discountVnd: bigint },
  ): Promise<void> {
    const now = this.clock.now();
    const n = await tx.$executeRaw`
      UPDATE promotions SET used_count = used_count + 1, updated_at = ${now}
      WHERE id = ${input.promotionId}::uuid AND is_active
        AND valid_from <= ${now} AND (valid_to IS NULL OR valid_to > ${now})
        AND (usage_limit IS NULL OR used_count < usage_limit)`;
    if (n !== 1) throw bad('Mã khuyến mại đã hết lượt dùng hoặc hết hiệu lực.');
    const p = await tx.promotion.findUniqueOrThrow({ where: { id: input.promotionId } });
    const used = await tx.promotionRedemption.count({
      where: { promotionId: p.id, userId: input.userId },
    });
    if (used >= p.perUserLimit) throw bad('Bạn đã dùng hết lượt của mã này.');
    await tx.promotionRedemption.create({
      data: {
        promotionId: p.id,
        orderId: input.orderId,
        userId: input.userId,
        discountVnd: input.discountVnd,
      },
    });
  }

  // ───────────── back office ─────────────

  private toDto(
    p: Prisma.PromotionGetPayload<object>,
    discounted: bigint,
    now: Date,
  ): PromotionDto {
    return {
      id: p.id,
      code: p.code,
      name: p.name,
      type: p.type,
      value: vndToJson(p.value),
      minSubtotalVnd: p.minSubtotalVnd === null ? null : vndToJson(p.minSubtotalVnd),
      maxDiscountVnd: p.maxDiscountVnd === null ? null : vndToJson(p.maxDiscountVnd),
      usageLimit: p.usageLimit,
      usedCount: p.usedCount,
      perUserLimit: p.perUserLimit,
      validFrom: p.validFrom,
      validTo: p.validTo,
      state: promotionState(p, now),
      discountedVnd: vndToJson(discounted),
    };
  }

  async list(q: { q?: string | undefined; state?: PromotionState | undefined; limit: number }) {
    const now = this.clock.now();
    const needle = q.q?.trim();
    const rows = await this.prisma.promotion.findMany({
      where: needle
        ? {
            OR: [
              { code: { contains: needle.toUpperCase() } },
              { name: { contains: needle, mode: 'insensitive' } },
            ],
          }
        : {},
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: 500,
    });
    const sums = await this.prisma.promotionRedemption.groupBy({
      by: ['promotionId'],
      _sum: { discountVnd: true },
    });
    const sumBy = new Map(sums.map((s) => [s.promotionId, s._sum.discountVnd ?? 0n]));
    const all = rows.map((p) => this.toDto(p, sumBy.get(p.id) ?? 0n, now));
    const counts = { LIVE: 0, SCHEDULED: 0, ENDED: 0, PAUSED: 0, EXHAUSTED: 0 };
    for (const d of all) counts[d.state] += 1;
    const items = (q.state ? all.filter((d) => d.state === q.state) : all).slice(0, q.limit);
    return { items, total: all.length, counts };
  }

  async create(
    actorId: string,
    p: {
      code: string;
      name: string;
      type: 'PERCENT' | 'FIXED';
      value: number;
      minSubtotalVnd?: number | undefined;
      maxDiscountVnd?: number | undefined;
      usageLimit?: number | undefined;
      perUserLimit?: number | undefined;
      validFrom?: Date | undefined;
      validTo?: Date | undefined;
    },
    requestId: string,
  ): Promise<PromotionDto> {
    const code = p.code.trim().toUpperCase();
    if (!PROMO_CODE_RE.test(code)) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Mã gồm 3-30 ký tự chữ, số, gạch ngang hoặc gạch dưới.',
      );
    }
    if (p.type === 'PERCENT' && (p.value < 1 || p.value > 100)) {
      throw new AppError('VALIDATION_ERROR', 'Phần trăm giảm phải từ 1 đến 100.');
    }
    const validFrom = p.validFrom ?? this.clock.now();
    if (p.validTo && p.validTo <= validFrom) {
      throw new AppError('VALIDATION_ERROR', 'Ngày kết thúc phải sau ngày bắt đầu.');
    }
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const r = await tx.promotion.create({
          data: {
            code,
            name: p.name.trim(),
            type: p.type,
            value: BigInt(p.value),
            minSubtotalVnd: p.minSubtotalVnd === undefined ? null : BigInt(p.minSubtotalVnd),
            maxDiscountVnd: p.maxDiscountVnd === undefined ? null : BigInt(p.maxDiscountVnd),
            usageLimit: p.usageLimit ?? null,
            perUserLimit: p.perUserLimit ?? 1,
            validFrom,
            validTo: p.validTo ?? null,
            createdBy: actorId,
          },
        });
        await this.audit.record(
          {
            actorId,
            action: 'promotion.created',
            entityType: 'promotion',
            entityId: r.id,
            after: {
              code,
              type: p.type,
              value: p.value,
              usageLimit: p.usageLimit ?? null,
              validFrom,
              validTo: p.validTo ?? null,
            },
            requestId,
          },
          tx,
        );
        return r;
      });
      return this.toDto(row, 0n, this.clock.now());
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002') {
        throw new AppError('VALIDATION_ERROR', 'Mã này đã tồn tại.');
      }
      throw e;
    }
  }

  /** pause = stop accepting the code now (can resume); end = close the period now (cannot resume). */
  async transition(
    actorId: string,
    id: string,
    action: 'pause' | 'resume' | 'end',
    requestId: string,
  ): Promise<PromotionDto> {
    const now = this.clock.now();
    const row = await this.prisma.$transaction(async (tx) => {
      const p = await tx.promotion.findUnique({ where: { id } });
      if (!p) throw new AppError('NOT_FOUND', 'Không tìm thấy khuyến mại.');
      const state = promotionState(p, now);
      if (state === 'SCHEDULED' && action === 'end') {
        throw new AppError(
          'INVALID_STATE_TRANSITION',
          'Khuyến mại chưa bắt đầu, hãy tạm dừng thay vì kết thúc.',
        );
      }
      if (state === 'ENDED') {
        throw new AppError('INVALID_STATE_TRANSITION', 'Khuyến mại này đã kết thúc.');
      }
      if (action === 'pause' && !p.isActive) {
        throw new AppError('INVALID_STATE_TRANSITION', 'Khuyến mại đang tạm dừng.');
      }
      if (action === 'resume' && p.isActive) {
        throw new AppError('INVALID_STATE_TRANSITION', 'Khuyến mại không bị tạm dừng.');
      }
      const data: Prisma.PromotionUpdateInput =
        action === 'end'
          ? { validTo: new Date(Math.max(now.getTime(), p.validFrom.getTime() + 1)) }
          : { isActive: action === 'resume' };
      const r = await tx.promotion.update({ where: { id }, data });
      await this.audit.record(
        {
          actorId,
          action: `promotion.${action}`,
          entityType: 'promotion',
          entityId: id,
          before: { state },
          requestId,
        },
        tx,
      );
      return r;
    });
    const sum = await this.prisma.promotionRedemption.aggregate({
      where: { promotionId: id },
      _sum: { discountVnd: true },
    });
    return this.toDto(row, sum._sum.discountVnd ?? 0n, now);
  }
}
