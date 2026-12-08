import { Injectable } from '@nestjs/common';
import { PrismaService } from '../infra/prisma.service';

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  async audit(before: number | undefined, limit: number, entityType?: string) {
    const rows = await this.prisma.auditLog.findMany({
      where: {
        ...(before ? { id: { lt: BigInt(before) } } : {}),
        ...(entityType ? { entityType } : {}),
      },
      orderBy: { id: 'desc' },
      take: limit,
    });
    return {
      items: rows.map((r) => ({
        id: Number(r.id),
        occurredAt: r.occurredAt,
        actorId: r.actorId,
        actorRole: r.actorRole,
        action: r.action,
        entityType: r.entityType,
        entityId: r.entityId,
        requestId: r.requestId,
        reason: r.reason,
      })),
      nextBefore: rows.length === limit ? Number(rows[rows.length - 1]?.id ?? 0) : null,
    };
  }
}
