import { Injectable } from '@nestjs/common';
import { Prisma } from '@bizgo/db';
import { AppError } from '@bizgo/shared';
import { AuditService } from '../infra/audit.service';
import { PrismaService } from '../infra/prisma.service';

export interface CarrierDto {
  id: string;
  name: string;
  phone: string | null;
  note: string | null;
  isActive: boolean;
  /** Shipments already handed to this carrier (why it can be deactivated but never deleted). */
  shipmentCount: number;
}

export interface CarrierInput {
  name?: string | undefined;
  phone?: string | null | undefined;
  note?: string | null | undefined;
  isActive?: boolean | undefined;
}

type Row = Prisma.CarrierGetPayload<{ include: { _count: { select: { shipments: true } } } }>;

const INCLUDE = { _count: { select: { shipments: true } } } as const;

/** "  Giao  Hàng Nhanh " and "giao hàng nhanh" are the same carrier. */
export function carrierKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');
}

function clean(v: string | null | undefined): string | null {
  const t = v?.trim();
  return t ? t : null;
}

function toDto(c: Row): CarrierDto {
  return {
    id: c.id,
    name: c.name,
    phone: c.phone,
    note: c.note,
    isActive: c.isActive,
    shipmentCount: c._count.shipments,
  };
}

/**
 * Shipping partners the owner configures (D05: BizGo never invents carriers or fees). Carriers are only
 * ever deactivated, so past shipments keep their history. Every write is audited.
 */
@Injectable()
export class CarriersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(opts: { activeOnly?: boolean } = {}): Promise<CarrierDto[]> {
    const rows = await this.prisma.carrier.findMany({
      where: opts.activeOnly ? { isActive: true } : {},
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
      include: INCLUDE,
    });
    return rows.map(toDto);
  }

  async create(actorId: string, input: CarrierInput, requestId: string): Promise<CarrierDto> {
    const name = (input.name ?? '').trim().replace(/\s+/g, ' ');
    if (name.length < 2) throw new AppError('VALIDATION_ERROR', 'Cần nhập tên đơn vị vận chuyển.');
    await this.assertNameFree(carrierKey(name));
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const created = await tx.carrier.create({
          data: {
            name,
            nameKey: carrierKey(name),
            phone: clean(input.phone),
            note: clean(input.note),
            isActive: input.isActive ?? true,
          },
          include: INCLUDE,
        });
        await this.audit.record(
          {
            actorId,
            action: 'carrier.created',
            entityType: 'carrier',
            entityId: created.id,
            after: { name: created.name, isActive: created.isActive },
            requestId,
          },
          tx,
        );
        return created;
      });
      return toDto(row);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')
        throw new AppError('VALIDATION_ERROR', 'Đơn vị vận chuyển này đã có trong danh sách.');
      throw e;
    }
  }

  async update(
    actorId: string,
    id: string,
    input: CarrierInput,
    requestId: string,
  ): Promise<CarrierDto> {
    const current = await this.prisma.carrier.findUnique({ where: { id } });
    if (!current) throw new AppError('NOT_FOUND', 'Không tìm thấy đơn vị vận chuyển.');
    const data: Prisma.CarrierUpdateInput = {};
    if (input.name !== undefined) {
      const name = input.name.trim().replace(/\s+/g, ' ');
      if (name.length < 2)
        throw new AppError('VALIDATION_ERROR', 'Cần nhập tên đơn vị vận chuyển.');
      if (carrierKey(name) !== current.nameKey) await this.assertNameFree(carrierKey(name), id);
      data.name = name;
      data.nameKey = carrierKey(name);
    }
    if (input.phone !== undefined) data.phone = clean(input.phone);
    if (input.note !== undefined) data.note = clean(input.note);
    if (input.isActive !== undefined) data.isActive = input.isActive;
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const updated = await tx.carrier.update({ where: { id }, data, include: INCLUDE });
        await this.audit.record(
          {
            actorId,
            action: input.isActive !== undefined ? 'carrier.status_changed' : 'carrier.updated',
            entityType: 'carrier',
            entityId: id,
            before: { name: current.name, isActive: current.isActive },
            after: { name: updated.name, isActive: updated.isActive },
            requestId,
          },
          tx,
        );
        return updated;
      });
      return toDto(row);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')
        throw new AppError('VALIDATION_ERROR', 'Đơn vị vận chuyển này đã có trong danh sách.');
      throw e;
    }
  }

  private async assertNameFree(key: string, exceptId?: string): Promise<void> {
    const dup = await this.prisma.carrier.findUnique({ where: { nameKey: key } });
    if (dup && dup.id !== exceptId)
      throw new AppError('VALIDATION_ERROR', 'Đơn vị vận chuyển này đã có trong danh sách.');
  }
}
