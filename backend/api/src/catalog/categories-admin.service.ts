import { Injectable } from '@nestjs/common';
import { Prisma } from '@bizgo/db';
import { AppError, normalizeVi, slugify } from '@bizgo/shared';
import { AuditService } from '../infra/audit.service';
import { PrismaService } from '../infra/prisma.service';
import type { AdminCategoryDto } from './catalog.dto';

/** Categories staff can show or hide; ARCHIVED/DRAFT are not offered because nothing needs them. */
export const CATEGORY_STATUSES = ['ACTIVE', 'PAUSED'] as const;
export type CategoryStatus = (typeof CATEGORY_STATUSES)[number];

const INCLUDE = { _count: { select: { products: true } } } as const;
type Row = Prisma.CategoryGetPayload<{ include: typeof INCLUDE }>;

function toDto(c: Row): AdminCategoryDto {
  return {
    id: c.id,
    slug: c.slug,
    sourceName: c.sourceName,
    displayName: c.displayName,
    sortOrder: c.sortOrder,
    status: c.status,
    productCount: c._count.products,
  };
}

const tidy = (s: string) => s.trim().replace(/\s+/g, ' ');

/**
 * Staff-managed product categories ("nhóm hàng"). Categories created here are plain rows: `source_name`
 * (immutable provenance column) just holds the name they were created with. Categories are hidden, never deleted,
 * because products reference them.
 */
@Injectable()
export class CategoriesAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async create(
    actorId: string,
    input: { name: string; sortOrder?: number | undefined },
    requestId: string,
  ): Promise<AdminCategoryDto> {
    const name = tidy(input.name);
    if (name.length < 2) throw new AppError('VALIDATION_ERROR', 'Tên nhóm hàng quá ngắn.');
    await this.assertNameFree(name);
    const slug = await this.uniqueSlug(slugify(name) || 'nhom-hang');
    const sortOrder =
      input.sortOrder ??
      ((await this.prisma.category.aggregate({ _max: { sortOrder: true } }))._max.sortOrder ?? 0) +
        1;
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.category.create({
        data: { sourceName: name, displayName: name, slug, sortOrder, status: 'ACTIVE' },
        include: INCLUDE,
      });
      await this.audit.record(
        {
          actorId,
          action: 'category.created',
          entityType: 'category',
          entityId: created.id,
          after: { name, slug },
          requestId,
        },
        tx,
      );
      return created;
    });
    return toDto(row);
  }

  async update(
    actorId: string,
    id: string,
    input: {
      displayName?: string | undefined;
      sortOrder?: number | undefined;
      status?: CategoryStatus | undefined;
    },
    requestId: string,
  ): Promise<AdminCategoryDto> {
    const cur = await this.prisma.category.findUnique({ where: { id } });
    if (!cur) throw new AppError('NOT_FOUND', 'Không tìm thấy nhóm hàng.');
    const data: Prisma.CategoryUpdateInput = {};
    if (input.displayName !== undefined) {
      const name = tidy(input.displayName);
      if (name.length < 2) throw new AppError('VALIDATION_ERROR', 'Tên nhóm hàng quá ngắn.');
      await this.assertNameFree(name, id);
      data.displayName = name; // slug stays: it is in customer-facing URLs
    }
    if (input.sortOrder !== undefined) data.sortOrder = input.sortOrder;
    if (input.status !== undefined) data.status = input.status;
    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.category.update({ where: { id }, data, include: INCLUDE });
      await this.audit.record(
        {
          actorId,
          action: input.status !== undefined ? 'category.status_changed' : 'category.updated',
          entityType: 'category',
          entityId: id,
          before: { displayName: cur.displayName, sortOrder: cur.sortOrder, status: cur.status },
          after: {
            displayName: updated.displayName,
            sortOrder: updated.sortOrder,
            status: updated.status,
          },
          requestId,
        },
        tx,
      );
      return updated;
    });
    return toDto(row);
  }

  /** Names compare ignoring case and diacritics ("Bột" = "bot"); the list is small, so compare in memory. */
  private async assertNameFree(name: string, exceptId?: string): Promise<void> {
    const key = normalizeVi(name);
    const all = await this.prisma.category.findMany({
      select: { id: true, displayName: true, sourceName: true },
    });
    const dup = all.some(
      (c) =>
        c.id !== exceptId &&
        (normalizeVi(c.displayName) === key || normalizeVi(c.sourceName) === key),
    );
    if (dup) throw new AppError('VALIDATION_ERROR', 'Nhóm hàng này đã có.');
  }

  private async uniqueSlug(base: string): Promise<string> {
    let slug = base;
    for (let n = 2; await this.prisma.category.findUnique({ where: { slug } }); n++) {
      slug = `${base}-${n}`;
    }
    return slug;
  }
}
