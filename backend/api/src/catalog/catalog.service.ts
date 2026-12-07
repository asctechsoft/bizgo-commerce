import { Injectable } from '@nestjs/common';
import type { Prisma } from '@bizgo/db';
import { AppError, normalizeVi, vndToJson } from '@bizgo/shared';
import { Paginated } from '../common/http';
import { Clock } from '../common/clock';
import { resolvePrice, resolveUnitPrice } from '../commerce/pricing.engine';
import { PrismaService } from '../infra/prisma.service';
import type {
  AdminCategoryDto,
  AdminProductDto,
  AdminProductSummaryDto,
  PublicCategoryDto,
  PublicProductDetailDto,
  PublicProductDto,
  PublicProductPricingDto,
} from './catalog.dto';

const DEFAULT_LIMIT = 24;

/** Turn user text into AND-ed substring filters over the normalised search column. */
function searchFilter(search: string | undefined): Prisma.ProductWhereInput[] {
  if (!search) return [];
  const tokens = normalizeVi(search)
    .split(/\s+/)
    .map((t) => t.replace(/[^a-z0-9]/g, ''))
    .filter(Boolean)
    .slice(0, 6);
  return tokens.map((t) => ({ searchText: { contains: t } }));
}

function publicSort(sort: string | undefined): Prisma.ProductOrderByWithRelationInput[] {
  switch (sort) {
    case '-name':
      return [{ displayName: 'desc' }, { id: 'asc' }];
    case 'newest':
      return [{ createdAt: 'desc' }, { id: 'asc' }];
    default:
      return [{ displayName: 'asc' }, { id: 'asc' }];
  }
}

function adminSort(sort: string | undefined): Prisma.ProductOrderByWithRelationInput[] {
  switch (sort) {
    case 'name':
      return [{ displayName: 'asc' }, { id: 'asc' }];
    case '-name':
      return [{ displayName: 'desc' }, { id: 'asc' }];
    case 'newest':
      return [{ createdAt: 'desc' }, { id: 'asc' }];
    case 'updated':
      return [{ updatedAt: 'desc' }, { id: 'asc' }];
    case 'status':
      return [{ status: 'asc' }, { sourceIndex: 'asc' }];
    default:
      return [{ sourceIndex: 'asc' }];
  }
}

const ADMIN_INCLUDE = {
  category: true,
  media: true,
  aliases: true,
  variants: {
    include: { priceRules: { where: { channel: 'RETAIL' as const } }, balances: true },
  },
} satisfies Prisma.ProductInclude;

type AdminProductRow = Prisma.ProductGetPayload<{ include: typeof ADMIN_INCLUDE }>;

const SELLING_INCLUDE = {
  priceRules: { where: { channel: 'RETAIL' as const } },
  balances: true,
} satisfies Prisma.ProductVariantInclude;

type SellingVariant = Prisma.ProductVariantGetPayload<{ include: typeof SELLING_INCLUDE }>;

/**
 * Card-level price/stock summary over a product's ACTIVE variants. Only live retail prices count; nothing is
 * invented for variants without one. The representative variant is the cheapest one.
 */
function summariseSelling(
  variants: SellingVariant[],
  now: Date,
): {
  pricing: PublicProductPricingDto | null;
  inStock: boolean;
  quickAdd: PublicProductDto['quickAdd'];
} {
  const priced = variants
    .map((v) => ({ v, price: resolvePrice(v.priceRules, v.minQty, now) }))
    .filter((x): x is { v: SellingVariant; price: NonNullable<typeof x.price> } => x.price !== null)
    .sort((a, b) =>
      a.price.unitPriceVnd < b.price.unitPriceVnd
        ? -1
        : a.price.unitPriceVnd > b.price.unitPriceVnd
          ? 1
          : 0,
    );
  const inStock = priced.some(({ v }) => {
    const available = v.balances.reduce((a, b) => a + (b.onHand - b.reserved - b.quarantined), 0n);
    return available >= BigInt(v.minQty);
  });
  const best = priced[0];
  if (!best) return { pricing: null, inStock: false, quickAdd: null };
  // One-tap add targets exactly the variant the card advertises (cheapest priced one, same price + pack label),
  // and only when that variant itself is in stock. Other packs are chosen on the detail page.
  const bestAvailable = best.v.balances.reduce(
    (a, b) => a + (b.onHand - b.reserved - b.quarantined),
    0n,
  );
  return {
    inStock,
    quickAdd:
      bestAvailable >= BigInt(best.v.minQty)
        ? { variantId: best.v.id, quantity: best.v.minQty, packLabel: best.v.packLabel }
        : null,
    pricing: {
      fromVnd: vndToJson(best.price.unitPriceVnd),
      // "Từ …" only when another variant is priced differently; several packs at one price show one price
      hasPriceRange: priced.some((x) => x.price.unitPriceVnd !== best.price.unitPriceVnd),
      compareAtVnd: best.price.compareAtVnd === null ? null : vndToJson(best.price.compareAtVnd),
      discountPercent: best.price.discountPercent,
      unitLabel: best.v.packLabel,
    },
  };
}

/** Source catalogue items stay browsable while DRAFT, but only ACTIVE items (passed the SKU gate) can be sold. */
const BROWSABLE: Array<'ACTIVE' | 'DRAFT'> = ['ACTIVE', 'DRAFT'];

@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  // ───────────────────────────── Public (browsable: ACTIVE + DRAFT; only ACTIVE is sellable) ─────────────────────────────

  async listCategories(): Promise<PublicCategoryDto[]> {
    const cats = await this.prisma.category.findMany({
      where: { status: 'ACTIVE' },
      orderBy: { sortOrder: 'asc' },
    });
    const counts = await this.prisma.product.groupBy({
      by: ['categoryId'],
      where: { status: { in: BROWSABLE } },
      _count: { _all: true },
    });
    const byCat = new Map(counts.map((c) => [c.categoryId, c._count._all]));
    return cats.map((c) => ({
      id: c.id,
      slug: c.slug,
      name: c.displayName,
      activeProductCount: byCat.get(c.id) ?? 0,
    }));
  }

  async listProducts(q: {
    category?: string;
    search?: string;
    sort?: string;
    page?: number;
    limit?: number;
  }): Promise<Paginated<PublicProductDto>> {
    const page = q.page ?? 1;
    const limit = q.limit ?? DEFAULT_LIMIT;
    const where: Prisma.ProductWhereInput = {
      status: { in: BROWSABLE },
      category: { status: 'ACTIVE', ...(q.category ? { slug: q.category } : {}) },
      AND: searchFilter(q.search),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({
        where,
        orderBy: publicSort(q.sort),
        skip: (page - 1) * limit,
        take: limit,
        include: {
          category: true,
          media: { orderBy: { sortOrder: 'asc' }, take: 1 },
          variants: { where: { status: 'ACTIVE' }, include: SELLING_INCLUDE },
        },
      }),
      this.prisma.product.count({ where }),
    ]);
    const now = this.clock.now();
    return new Paginated(
      rows.map((p) => this.toPublic(p, now)),
      page,
      limit,
      total,
    );
  }

  async getProduct(slug: string): Promise<PublicProductDetailDto> {
    const now = this.clock.now();
    const p = await this.prisma.product.findFirst({
      where: { slug, status: { in: BROWSABLE }, category: { status: 'ACTIVE' } },
      include: {
        category: true,
        media: { orderBy: { sortOrder: 'asc' }, take: 1 },
        variants: {
          where: { status: 'ACTIVE' },
          orderBy: { createdAt: 'asc' },
          include: SELLING_INCLUDE,
        },
      },
    });
    if (!p) throw new AppError('NOT_FOUND', 'Không tìm thấy sản phẩm.');
    const variants = p.variants.map((v) => {
      const price = resolvePrice(v.priceRules, v.minQty, now);
      const available = v.balances.reduce(
        (a, b) => a + (b.onHand - b.reserved - b.quarantined),
        0n,
      );
      return {
        id: v.id,
        sku: v.sku,
        packLabel: v.packLabel,
        netWeightG: v.netWeightG,
        storageClass: v.storageClass,
        minQty: v.minQty,
        maxQty: v.maxQty,
        quantityStep: v.quantityStep,
        unitPriceVnd: price === null ? null : vndToJson(price.unitPriceVnd),
        compareAtVnd: price?.compareAtVnd == null ? null : vndToJson(price.compareAtVnd),
        discountPercent: price?.discountPercent ?? null,
        isTest: v.isTest,
        inStock: available >= BigInt(v.minQty),
      };
    });
    return {
      ...this.toPublic(p, now),
      referenceCode: `BIZ-${String(p.sourceIndex).padStart(3, '0')}`,
      note: p.displayNote || null,
      variants,
    };
  }

  private toPublic(
    p: {
      id: string;
      slug: string;
      displayName: string;
      status: string;
      category: { slug: string; displayName: string };
      media: { storageKey: string; isIllustrative: boolean }[];
      variants?: SellingVariant[];
    },
    now: Date,
  ): PublicProductDto {
    const m = p.media[0];
    const sellable = p.status === 'ACTIVE';
    const selling = sellable ? summariseSelling(p.variants ?? [], now) : null;
    return {
      id: p.id,
      slug: p.slug,
      name: p.displayName,
      sellable,
      category: { slug: p.category.slug, name: p.category.displayName },
      image: m ? { url: m.storageKey, isIllustrative: m.isIllustrative } : null,
      pricing: selling?.pricing ?? null,
      inStock: selling?.inStock ?? false,
      quickAdd: selling?.quickAdd ?? null,
    };
  }

  // ───────────────────────────── Admin (all statuses) ─────────────────────────────

  async adminCategories(): Promise<AdminCategoryDto[]> {
    const cats = await this.prisma.category.findMany({
      orderBy: { sortOrder: 'asc' },
      include: { _count: { select: { products: true } } },
    });
    return cats.map((c) => ({
      id: c.id,
      slug: c.slug,
      sourceName: c.sourceName,
      displayName: c.displayName,
      sortOrder: c.sortOrder,
      status: c.status,
      productCount: c._count.products,
    }));
  }

  async adminProducts(q: {
    category?: string;
    search?: string;
    status?: string;
    sort?: string;
    page?: number;
    limit?: number;
  }): Promise<Paginated<AdminProductDto>> {
    const page = q.page ?? 1;
    const limit = q.limit ?? DEFAULT_LIMIT;
    const where: Prisma.ProductWhereInput = {
      ...(q.status ? { status: q.status as Prisma.ProductWhereInput['status'] } : {}),
      ...(q.category ? { category: { slug: q.category } } : {}),
      AND: searchFilter(q.search),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({
        where,
        orderBy: adminSort(q.sort),
        skip: (page - 1) * limit,
        take: limit,
        include: ADMIN_INCLUDE,
      }),
      this.prisma.product.count({ where }),
    ]);
    const now = this.clock.now();
    return new Paginated(
      rows.map((p) => this.toAdmin(p, now)),
      page,
      limit,
      total,
    );
  }

  async adminProduct(id: string): Promise<AdminProductDto> {
    const p = await this.prisma.product.findUnique({
      where: { id },
      include: ADMIN_INCLUDE,
    });
    if (!p) throw new AppError('NOT_FOUND', 'Không tìm thấy sản phẩm.');
    return this.toAdmin(p, this.clock.now());
  }

  /** Counters for the product list header cards. */
  async adminSummary(): Promise<AdminProductSummaryDto> {
    const [byStatus, withoutImage, outOfStock] = await Promise.all([
      this.prisma.product.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.product.count({ where: { media: { none: {} } } }),
      this.prisma.$queryRaw<{ n: number }[]>`
        SELECT COUNT(*)::int AS n
          FROM products p
         WHERE p.status = 'ACTIVE'
           AND COALESCE((
                 SELECT SUM(b.on_hand - b.reserved - b.quarantined)
                   FROM inventory_balances b
                   JOIN product_variants v ON v.id = b.variant_id
                  WHERE v.product_id = p.id), 0) <= 0`,
    ]);
    const n = (st: string) => byStatus.find((r) => r.status === st)?._count._all ?? 0;
    const total = byStatus.reduce((a, r) => a + r._count._all, 0);
    return {
      total,
      active: n('ACTIVE'),
      draft: n('DRAFT'),
      other: n('UNDER_REVIEW') + n('PAUSED') + n('ARCHIVED'),
      outOfStock: outOfStock[0]?.n ?? 0,
      withoutImage,
    };
  }

  private toAdmin(p: AdminProductRow, now: Date): AdminProductDto {
    let from: bigint | null = null;
    let to: bigint | null = null;
    let available = 0n;
    for (const v of p.variants) {
      const price = resolveUnitPrice(v.priceRules, v.minQty, now);
      if (price !== null) {
        if (from === null || price < from) from = price;
        if (to === null || price > to) to = price;
      }
      for (const b of v.balances) available += b.onHand - b.reserved - b.quarantined;
    }
    return {
      id: p.id,
      slug: p.slug,
      sourceIndex: p.sourceIndex,
      sourceName: p.sourceName,
      sourceUnitText: p.sourceUnitText,
      sourceNoteRaw: p.sourceNoteRaw,
      displayName: p.displayName,
      displayNote: p.displayNote,
      originType: p.originType,
      status: p.status,
      category: { id: p.category.id, slug: p.category.slug, displayName: p.category.displayName },
      media: [...p.media]
        .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.getTime() - b.createdAt.getTime())
        .map((m) => ({
          id: m.id,
          url: m.storageKey,
          isIllustrative: m.isIllustrative,
          verified: !!m.verifiedAt,
          sortOrder: m.sortOrder,
        })),
      aliases: p.aliases.map((a) => a.alias),
      variantCount: p.variants.length,
      priceFromVnd: from === null ? null : vndToJson(from),
      priceToVnd: to === null ? null : vndToJson(to),
      availableQty: Number(available < 0n ? 0n : available),
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    };
  }
}
