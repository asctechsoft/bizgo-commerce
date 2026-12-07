import { Injectable } from '@nestjs/common';
import { Prisma, type ProductStatus } from '@bizgo/db';
import { AppError, normalizeVi, slugify, vndToJson } from '@bizgo/shared';
import { Clock } from '../common/clock';
import { NON_SALES_STATUSES, vnDayStart } from '../commerce/dashboard.service';
import { AuditService } from '../infra/audit.service';
import { PrismaService } from '../infra/prisma.service';
import type { AdminMediaDto, ProductHistoryEntryDto, ProductSalesStatsDto } from './catalog.dto';
import { MediaStorage } from './media.storage';

const DAY_MS = 86_400_000;
export const MAX_MEDIA_PER_PRODUCT = 8;
/** Products added by staff are numbered from here so they never collide with the 82 BRD source rows. */
export const MANUAL_SOURCE_INDEX_START = 1001;

/** Allowed product status moves for staff. ACTIVE is only a *resume*: first activation goes through the SKU gate. */
const TRANSITIONS: Record<string, readonly string[]> = {
  ACTIVE: ['PAUSED'],
  PAUSED: ['ACTIVE', 'ARCHIVED'],
  DRAFT: ['ARCHIVED'],
  UNDER_REVIEW: ['ARCHIVED'],
  ARCHIVED: ['DRAFT'],
};

/** History is shown to anyone who can read the catalogue, so only these fields ever leave the audit log. */
const HISTORY_FIELDS = new Set([
  'displayName',
  'displayNote',
  'status',
  'sku',
  'unitPriceVnd',
  'minQty',
  'url',
  'isIllustrative',
  'verified',
  'order',
]);

const HIDDEN_HISTORY_ACTIONS = new Set(['cost.set']);

function toMedia(m: {
  id: string;
  storageKey: string;
  isIllustrative: boolean;
  verifiedAt: Date | null;
  sortOrder: number;
}): AdminMediaDto {
  return {
    id: m.id,
    url: m.storageKey,
    isIllustrative: m.isIllustrative,
    verified: m.verifiedAt !== null,
    sortOrder: m.sortOrder,
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Staff-only product maintenance: text, status, images, history, per-product sales. */
@Injectable()
export class ProductAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: MediaStorage,
    private readonly clock: Clock,
  ) {}

  private async mustFind(id: string) {
    const p = await this.prisma.product.findUnique({
      where: { id },
      include: { aliases: true },
    });
    if (!p) throw new AppError('NOT_FOUND', 'Không tìm thấy sản phẩm.');
    return p;
  }

  /**
   * Staff add a product that is not in the BRD list. It starts DRAFT with no SKU, price or stock: packaging
   * (variants) and prices are added next and the SKU gate decides when it can be sold. The immutable
   * `source_*` columns record what staff typed at creation; the index starts at 1001.
   */
  async create(
    actorId: string,
    dto: { categoryId: string; displayName: string; displayNote?: string | undefined },
    requestId: string,
  ): Promise<string> {
    const name = dto.displayName.trim().replace(/\s+/g, ' ');
    if (name.length < 2) throw new AppError('VALIDATION_ERROR', 'Tên sản phẩm quá ngắn.');
    const category = await this.prisma.category.findUnique({ where: { id: dto.categoryId } });
    if (!category) throw new AppError('VALIDATION_ERROR', 'Nhóm hàng không tồn tại.');
    const note = dto.displayNote?.trim() ?? '';
    const baseSlug = slugify(name) || 'san-pham';

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          const max = await tx.product.aggregate({
            where: { categoryId: category.id },
            _max: { sourceIndex: true },
          });
          const sourceIndex =
            Math.max(MANUAL_SOURCE_INDEX_START - 1, max._max.sourceIndex ?? 0) + 1;
          let slug = baseSlug;
          for (let n = 2; await tx.product.findUnique({ where: { slug } }); n++)
            slug = `${baseSlug}-${n}`;
          const created = await tx.product.create({
            data: {
              categoryId: category.id,
              sourceIndex,
              sourceName: name,
              sourceUnitText: '',
              sourceNoteRaw: '',
              displayName: name,
              displayNote: note,
              slug,
              status: 'DRAFT',
              searchText: normalizeVi(name),
            },
          });
          await this.audit.record(
            {
              actorId,
              action: 'product.created',
              entityType: 'product',
              entityId: created.id,
              after: { displayName: name, category: category.slug, slug },
              requestId,
            },
            tx,
          );
          return created.id;
        });
      } catch (e) {
        // two staff adding to the same category at once can race on source_index: retry
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002' && attempt < 2)
          continue;
        throw e;
      }
    }
    throw new AppError('VALIDATION_ERROR', 'Không tạo được sản phẩm, hãy thử lại.');
  }

  async update(
    actorId: string,
    id: string,
    dto: { displayName?: string | undefined; displayNote?: string | undefined },
    requestId: string,
  ): Promise<void> {
    const p = await this.mustFind(id);
    const displayName = dto.displayName?.trim();
    const displayNote = dto.displayNote?.trim();
    if (displayName !== undefined && displayName.length < 2)
      throw new AppError('VALIDATION_ERROR', 'Tên sản phẩm quá ngắn.');

    const next = {
      displayName: displayName ?? p.displayName,
      displayNote: displayNote ?? p.displayNote,
    };
    if (next.displayName === p.displayName && next.displayNote === p.displayNote) return;

    await this.prisma.$transaction(async (tx) => {
      await tx.product.update({
        where: { id },
        data: {
          displayName: next.displayName,
          displayNote: next.displayNote,
          searchText: normalizeVi(
            [next.displayName, p.sourceName, ...p.aliases.map((a) => a.alias)].join(' '),
          ),
        },
      });
      await this.audit.record(
        {
          actorId,
          action: 'product.updated',
          entityType: 'product',
          entityId: id,
          before: { displayName: p.displayName, displayNote: p.displayNote },
          after: next,
          requestId,
        },
        tx,
      );
    });
  }

  async setStatus(
    actorId: string,
    id: string,
    status: ProductStatus,
    requestId: string,
  ): Promise<void> {
    const p = await this.mustFind(id);
    if (p.status === status) return;
    if (!TRANSITIONS[p.status]?.includes(status)) {
      throw new AppError(
        'INVALID_STATE_TRANSITION',
        'Không thể chuyển trạng thái sản phẩm theo hướng này.',
      );
    }
    if (status === 'ACTIVE') {
      const live = await this.prisma.productVariant.count({
        where: { productId: id, status: 'ACTIVE' },
      });
      if (live === 0) {
        throw new AppError('SKU_NOT_READY', 'Sản phẩm chưa có SKU nào đủ điều kiện mở bán.');
      }
    }
    await this.prisma.$transaction(async (tx) => {
      // optimistic: only move from the status we validated against
      const r = await tx.product.updateMany({
        where: { id, status: p.status },
        data: { status },
      });
      if (r.count !== 1)
        throw new AppError('INVALID_STATE_TRANSITION', 'Trạng thái sản phẩm vừa được thay đổi.');
      await this.audit.record(
        {
          actorId,
          action: 'product.status',
          entityType: 'product',
          entityId: id,
          before: { status: p.status },
          after: { status },
          requestId,
        },
        tx,
      );
    });
  }

  // ───────────────────────────── media ─────────────────────────────

  async addMedia(
    actorId: string,
    id: string,
    file: Buffer,
    requestId: string,
  ): Promise<AdminMediaDto> {
    await this.mustFind(id);
    const count = await this.prisma.productMedia.count({ where: { productId: id } });
    if (count >= MAX_MEDIA_PER_PRODUCT)
      throw new AppError(
        'VALIDATION_ERROR',
        `Tối đa ${MAX_MEDIA_PER_PRODUCT} ảnh cho mỗi sản phẩm.`,
      );
    const saved = await this.storage.save(file);
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const last = await tx.productMedia.aggregate({
          where: { productId: id },
          _max: { sortOrder: true },
        });
        const created = await tx.productMedia.create({
          data: {
            productId: id,
            storageKey: saved.key,
            // an uploaded file is not an AI illustration, but it is also not verified until staff confirm it
            isIllustrative: false,
            verifiedAt: null,
            sortOrder: (last._max.sortOrder ?? -1) + 1,
          },
        });
        await this.audit.record(
          {
            actorId,
            action: 'product.media.added',
            entityType: 'product',
            entityId: id,
            after: { url: created.storageKey },
            requestId,
          },
          tx,
        );
        return created;
      });
      return toMedia(row);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new AppError('VALIDATION_ERROR', 'Ảnh này đã có trong sản phẩm.');
      }
      throw e;
    }
  }

  async updateMedia(
    actorId: string,
    id: string,
    mediaId: string,
    dto: { isIllustrative?: boolean | undefined; verified?: boolean | undefined },
    requestId: string,
  ): Promise<AdminMediaDto> {
    const m = await this.prisma.productMedia.findFirst({ where: { id: mediaId, productId: id } });
    if (!m) throw new AppError('NOT_FOUND', 'Không tìm thấy ảnh.');
    let illustrative = dto.isIllustrative ?? m.isIllustrative;
    let verified = dto.verified ?? m.verifiedAt !== null;
    if (dto.isIllustrative === true && dto.verified === undefined) verified = false;
    if (dto.verified === true && dto.isIllustrative === undefined && illustrative) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Ảnh minh họa không thể là ảnh thật đã xác minh. Hãy bỏ nhãn minh họa trước.',
      );
    }
    if (illustrative && verified) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Ảnh minh họa không thể đồng thời là ảnh đã xác minh.',
      );
    }
    illustrative = illustrative && !verified;
    const verifiedAt = verified ? (m.verifiedAt ?? this.clock.now()) : null;
    if (illustrative === m.isIllustrative && (verifiedAt !== null) === (m.verifiedAt !== null)) {
      return toMedia(m);
    }
    const row = await this.prisma.$transaction(async (tx) => {
      const u = await tx.productMedia.update({
        where: { id: mediaId },
        data: { isIllustrative: illustrative, verifiedAt },
      });
      await this.audit.record(
        {
          actorId,
          action: 'product.media.updated',
          entityType: 'product',
          entityId: id,
          before: { url: m.storageKey, isIllustrative: m.isIllustrative, verified: !!m.verifiedAt },
          after: { url: u.storageKey, isIllustrative: u.isIllustrative, verified: !!u.verifiedAt },
          requestId,
        },
        tx,
      );
      return u;
    });
    return toMedia(row);
  }

  /** `ids` must be exactly the product's media; the first one becomes the primary image. */
  async reorderMedia(
    actorId: string,
    id: string,
    ids: string[],
    requestId: string,
  ): Promise<AdminMediaDto[]> {
    await this.mustFind(id);
    const rows = await this.prisma.productMedia.findMany({ where: { productId: id } });
    const have = new Set(rows.map((r) => r.id));
    if (ids.length !== rows.length || !ids.every((x) => have.has(x))) {
      throw new AppError('VALIDATION_ERROR', 'Danh sách ảnh không khớp với ảnh hiện có.');
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      for (const [i, mid] of ids.entries()) {
        await tx.productMedia.update({ where: { id: mid }, data: { sortOrder: i } });
      }
      await this.audit.record(
        {
          actorId,
          action: 'product.media.reordered',
          entityType: 'product',
          entityId: id,
          after: { order: ids.length },
          requestId,
        },
        tx,
      );
      return tx.productMedia.findMany({ where: { productId: id }, orderBy: { sortOrder: 'asc' } });
    });
    return updated.map(toMedia);
  }

  async removeMedia(
    actorId: string,
    id: string,
    mediaId: string,
    requestId: string,
  ): Promise<void> {
    const m = await this.prisma.productMedia.findFirst({ where: { id: mediaId, productId: id } });
    if (!m) throw new AppError('NOT_FOUND', 'Không tìm thấy ảnh.');
    await this.prisma.$transaction(async (tx) => {
      await tx.productMedia.delete({ where: { id: mediaId } });
      await this.audit.record(
        {
          actorId,
          action: 'product.media.removed',
          entityType: 'product',
          entityId: id,
          before: { url: m.storageKey },
          requestId,
        },
        tx,
      );
    });
    // content-addressed files can be shared by several products: delete only when nothing references it
    const still = await this.prisma.productMedia.count({ where: { storageKey: m.storageKey } });
    if (still === 0) await this.storage.remove(m.storageKey);
  }

  // ───────────────────────────── read models ─────────────────────────────

  /** Current supplier cost per variant. Caller must hold `cost:read`. */
  async costs(id: string): Promise<{ variantId: string; costVnd: number }[]> {
    await this.mustFind(id);
    const now = this.clock.now();
    const rows = await this.prisma.supplierCost.findMany({
      where: {
        variant: { productId: id },
        validFrom: { lte: now },
        OR: [{ validTo: null }, { validTo: { gt: now } }],
      },
      orderBy: { validFrom: 'desc' },
    });
    const seen = new Set<string>();
    const out: { variantId: string; costVnd: number }[] = [];
    for (const r of rows) {
      if (seen.has(r.variantId)) continue;
      seen.add(r.variantId);
      out.push({ variantId: r.variantId, costVnd: vndToJson(r.costVnd) });
    }
    return out;
  }

  async salesStats(id: string, days: number): Promise<ProductSalesStatsDto> {
    await this.mustFind(id);
    const today = vnDayStart(this.clock.now());
    const from = new Date(today.getTime() - (days - 1) * DAY_MS);
    const to = new Date(today.getTime() + DAY_MS);
    const prevFrom = new Date(from.getTime() - days * DAY_MS);
    const excluded = [...NON_SALES_STATUSES];
    const agg = (a: Date, b: Date) =>
      this.prisma.$queryRaw<{ qty: number; revenue: bigint }[]>`
        SELECT COALESCE(SUM(oi.qty), 0)::int AS qty,
               COALESCE(SUM(oi.line_total_vnd), 0)::bigint AS revenue
          FROM order_items oi
          JOIN orders o ON o.id = oi.order_id
          JOIN product_variants v ON v.id = oi.variant_id
         WHERE v.product_id = ${id}::uuid
           AND o.is_test = false
           AND o.status::text <> ALL(${excluded}::text[])
           AND o.created_at >= ${a} AND o.created_at < ${b}`;
    const [cur, prev] = await Promise.all([agg(from, to), agg(prevFrom, from)]);
    return {
      days,
      revenueVnd: vndToJson(cur[0]?.revenue ?? 0n),
      previousRevenueVnd: vndToJson(prev[0]?.revenue ?? 0n),
      quantity: cur[0]?.qty ?? 0,
      previousQuantity: prev[0]?.qty ?? 0,
    };
  }

  /** Product + SKU audit trail, newest first. Whitelisted fields only; cost events are not exposed. */
  async history(id: string, limit: number): Promise<ProductHistoryEntryDto[]> {
    const p = await this.mustFind(id);
    const variants = await this.prisma.productVariant.findMany({
      where: { productId: id },
      select: { id: true, sku: true },
    });
    const skuById = new Map(variants.map((v) => [v.id, v.sku]));
    const rows = await this.prisma.auditLog.findMany({
      where: {
        OR: [
          { entityType: 'product', entityId: id },
          { entityType: 'variant', entityId: { in: variants.map((v) => v.id) } },
        ],
        action: { notIn: [...HIDDEN_HISTORY_ACTIONS] },
      },
      orderBy: { id: 'desc' },
      take: limit,
    });
    const actors = await this.prisma.user.findMany({
      where: {
        id: { in: [...new Set(rows.map((r) => r.actorId).filter((x): x is string => !!x))] },
      },
      select: { id: true, displayName: true },
    });
    const nameById = new Map(actors.map((a) => [a.id, a.displayName]));

    return rows.map((r) => {
      const before = isRecord(r.before) ? r.before : {};
      const after = isRecord(r.after) ? r.after : {};
      const fields = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) =>
        HISTORY_FIELDS.has(k),
      );
      const isVariant = r.entityType === 'variant';
      return {
        id: String(r.id),
        at: r.occurredAt,
        actor: r.actorId ? (nameById.get(r.actorId) ?? null) : null,
        action: r.action,
        target: isVariant
          ? { type: 'variant' as const, label: skuById.get(r.entityId) ?? 'SKU' }
          : { type: 'product' as const, label: p.displayName },
        changes: fields.map((f) => ({
          field: f,
          before: before[f] ?? null,
          after: after[f] ?? null,
        })),
      };
    });
  }
}
