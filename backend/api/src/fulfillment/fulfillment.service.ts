import { Injectable } from '@nestjs/common';
import type { Prisma } from '@bizgo/db';
import {
  AppError,
  JOB_ACTIVE_STATUSES,
  JOB_BLOCK_REASONS,
  JOB_CANCEL_REASONS,
  JOB_LABEL_STATUSES,
  JOB_REJECT_REASONS,
  nextJobStatus,
  type JobAction,
  type JobStatus,
  type OrderStatus,
  type RoleCode,
} from '@bizgo/shared';
import { canonicalHash } from '../common/crypto';
import { Paginated } from '../common/http';
import { AuditService } from '../infra/audit.service';
import { IdempotencyService } from '../infra/idempotency.service';
import { OutboxService } from '../infra/outbox.service';
import { PrismaService } from '../infra/prisma.service';
import { OrderEventsService } from '../commerce/order-events.service';
import { OrdersService, type Actor } from '../commerce/orders.service';
import type { AdminJobsQueryDto, FactoryJobsQueryDto } from './fulfillment.dto';

// ───────────────────────────── DTOs ─────────────────────────────

/**
 * What a factory user may see (ADR-0008). Built ONLY by `toFactoryJob`, from an explicit allowlist.
 * There is deliberately no price, discount, total, payment, cost, margin or customer e-mail here.
 */
export interface FactoryJobDto {
  id: string;
  jobCode: string;
  orderRef: string;
  status: JobStatus;
  slaDueAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  items: {
    sku: string;
    name: string;
    packLabel: string;
    quantity: number;
    storageClass: string | null;
  }[];
  reason: { code: string; note: string | null } | null;
  /** Receiver details, only from PACKING on (need to know). */
  shipLabel: { receiverName: string; phone: string; addressLines: string[] } | null;
  /** Actions this viewer may take right now (UX hint only: the API re-checks). */
  actions: JobAction[];
  /** The customer asked to cancel: the factory waits for staff to decide. */
  frozen: boolean;
  timeline: { from: JobStatus | null; to: JobStatus; at: Date }[];
}

export interface FactoryJobListItemDto {
  id: string;
  jobCode: string;
  orderRef: string;
  status: JobStatus;
  itemCount: number;
  units: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminJobDto {
  id: string;
  jobCode: string;
  orderId: string;
  orderNumber: string;
  factoryId: string;
  factoryName: string;
  status: JobStatus;
  reasonCode: string | null;
  note: string | null;
  createdAt: Date;
  updatedAt: Date;
  timeline: {
    from: JobStatus | null;
    to: JobStatus;
    at: Date;
    reasonCode: string | null;
    note: string | null;
  }[];
}

export interface FactoryDto {
  id: string;
  code: string;
  name: string;
  warehouseId: string;
  warehouseName: string;
  isActive: boolean;
  users: { userId: string; displayName: string; roles: string[] }[];
}

const ACTIVE = [...JOB_ACTIVE_STATUSES] as JobStatus[];

/** Order states in which each job action is allowed (the order is the authority, ADR-0034). */
const ORDER_GATE: Record<JobAction, OrderStatus[]> = {
  ACCEPT: ['CONFIRMED'],
  REJECT: ['CONFIRMED'],
  CONFIRM_STOCK: ['CONFIRMED'],
  BLOCK: ['CONFIRMED'],
  RESUME: ['CONFIRMED'],
  START_PACKING: ['CONFIRMED'],
  MARK_READY: ['PACKING'],
  HAND_OVER: ['READY_TO_SHIP'],
  CANCEL: ['CONFIRMED'],
};

const FACTORY_ACTIONS: JobAction[] = [
  'ACCEPT',
  'REJECT',
  'CONFIRM_STOCK',
  'BLOCK',
  'START_PACKING',
  'MARK_READY',
];
const MANAGER_ONLY: JobAction[] = ['ACCEPT', 'REJECT'];

const lc = (s: string) => s.toLowerCase();

@Injectable()
export class FulfillmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
    private readonly orders: OrdersService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly live: OrderEventsService,
  ) {}

  // ───────────────────────────── factories (admin) ─────────────────────────────

  async listFactories(): Promise<FactoryDto[]> {
    const rows = await this.prisma.factory.findMany({
      orderBy: { createdAt: 'asc' },
      include: {
        warehouse: { select: { name: true } },
        assignments: {
          include: {
            user: {
              select: {
                id: true,
                displayName: true,
                roles: { select: { role: { select: { code: true } } } },
              },
            },
          },
        },
      },
    });
    return rows.map((f) => ({
      id: f.id,
      code: f.code,
      name: f.name,
      warehouseId: f.warehouseId,
      warehouseName: f.warehouse.name,
      isActive: f.isActive,
      users: f.assignments.map((a) => ({
        userId: a.user.id,
        displayName: a.user.displayName,
        roles: a.user.roles.map((r) => r.role.code),
      })),
    }));
  }

  async createFactory(
    actor: Actor,
    input: { code: string; name: string; warehouseId: string },
    requestId: string,
  ): Promise<{ id: string }> {
    return this.prisma.$transaction(async (tx) => {
      const wh = await tx.warehouse.findUnique({ where: { id: input.warehouseId } });
      if (!wh) throw new AppError('VALIDATION_ERROR', 'Không tìm thấy kho.');
      const code = input.code.trim().toUpperCase();
      if (await tx.factory.findUnique({ where: { code } })) {
        throw new AppError('VALIDATION_ERROR', 'Mã xưởng đã tồn tại.');
      }
      const f = await tx.factory.create({
        data: { code, name: input.name.trim(), warehouseId: wh.id },
      });
      await this.audit.record(
        {
          actorId: actor.userId,
          actorRole: actor.role ?? null,
          action: 'factory.created',
          entityType: 'factory',
          entityId: f.id,
          after: { code, name: f.name, warehouseId: wh.id },
          requestId,
          ipHash: actor.ipHash ?? null,
        },
        tx,
      );
      return { id: f.id };
    });
  }

  async updateFactory(
    actor: Actor,
    id: string,
    input: { name?: string; isActive?: boolean },
    requestId: string,
  ): Promise<{ id: string }> {
    return this.prisma.$transaction(async (tx) => {
      const f = await tx.factory.findUnique({ where: { id } });
      if (!f) throw new AppError('NOT_FOUND', 'Không tìm thấy xưởng.');
      const data: Prisma.FactoryUpdateInput = {};
      if (input.name !== undefined) data.name = input.name.trim();
      if (input.isActive !== undefined) data.isActive = input.isActive;
      await tx.factory.update({ where: { id }, data });
      await this.audit.record(
        {
          actorId: actor.userId,
          actorRole: actor.role ?? null,
          action: 'factory.updated',
          entityType: 'factory',
          entityId: id,
          before: { name: f.name, isActive: f.isActive },
          after: { name: data.name ?? f.name, isActive: data.isActive ?? f.isActive },
          requestId,
          ipHash: actor.ipHash ?? null,
        },
        tx,
      );
      return { id };
    });
  }

  /** Put a factory user (role FACTORY_MANAGER / FACTORY_STAFF) to work for this factory; moves them if they had another. */
  async assignUser(
    actor: Actor,
    factoryId: string,
    userId: string,
    requestId: string,
  ): Promise<{ factoryId: string; userId: string }> {
    return this.prisma.$transaction(async (tx) => {
      const f = await tx.factory.findUnique({ where: { id: factoryId } });
      if (!f) throw new AppError('NOT_FOUND', 'Không tìm thấy xưởng.');
      const u = await tx.user.findFirst({
        where: { id: userId, deletedAt: null },
        select: { id: true, roles: { select: { role: { select: { code: true } } } } },
      });
      if (!u) throw new AppError('NOT_FOUND', 'Không tìm thấy tài khoản.');
      const codes = u.roles.map((r) => r.role.code);
      if (!codes.some((c) => c === 'FACTORY_MANAGER' || c === 'FACTORY_STAFF')) {
        throw new AppError('VALIDATION_ERROR', 'Chỉ gán được tài khoản vai trò xưởng.');
      }
      const before = await tx.factoryAssignment.findUnique({ where: { userId } });
      await tx.factoryAssignment.upsert({
        where: { userId },
        create: { userId, factoryId },
        update: { factoryId },
      });
      await this.audit.record(
        {
          actorId: actor.userId,
          actorRole: actor.role ?? null,
          action: 'factory.user_assigned',
          entityType: 'factory',
          entityId: factoryId,
          before: { factoryId: before?.factoryId ?? null },
          after: { userId, factoryId },
          requestId,
          ipHash: actor.ipHash ?? null,
        },
        tx,
      );
      return { factoryId, userId };
    });
  }

  async unassignUser(
    actor: Actor,
    factoryId: string,
    userId: string,
    requestId: string,
  ): Promise<{ removed: boolean }> {
    return this.prisma.$transaction(async (tx) => {
      const gone = await tx.factoryAssignment.deleteMany({ where: { userId, factoryId } });
      if (gone.count === 1) {
        await this.audit.record(
          {
            actorId: actor.userId,
            actorRole: actor.role ?? null,
            action: 'factory.user_removed',
            entityType: 'factory',
            entityId: factoryId,
            before: { userId, factoryId },
            requestId,
            ipHash: actor.ipHash ?? null,
          },
          tx,
        );
      }
      return { removed: gone.count === 1 };
    });
  }

  // ───────────────────────────── assignment of an order (admin) ─────────────────────────────

  async assignOrder(
    actor: Actor,
    orderId: string,
    factoryId: string,
    idempotencyKey: string,
    requestId: string,
  ) {
    const res = await this.idempotency.execute(
      {
        actorScope: actor.userId,
        scope: 'admin.fulfillment.assign',
        key: idempotencyKey,
        requestHash: canonicalHash({ orderId, factoryId }),
      },
      async (tx) => {
        const order = await this.lockOrder(tx, orderId);
        if (order.status !== 'CONFIRMED') {
          throw new AppError('INVALID_STATE_TRANSITION', 'Chỉ giao xưởng cho đơn đã xác nhận.', [
            { from: order.status },
          ]);
        }
        const factory = await tx.factory.findUnique({ where: { id: factoryId } });
        if (!factory) throw new AppError('NOT_FOUND', 'Không tìm thấy xưởng.');
        if (!factory.isActive) {
          throw new AppError('INVALID_STATE_TRANSITION', 'Xưởng này đã ngừng hoạt động.');
        }
        const held = await tx.inventoryReservation.findMany({
          where: { orderId, status: 'HELD' },
          select: { warehouseId: true },
        });
        if (held.length === 0 || held.some((r) => r.warehouseId !== factory.warehouseId)) {
          throw new AppError(
            'INVALID_STATE_TRANSITION',
            'Hàng của đơn không nằm trong kho của xưởng này nên không thể giao việc.',
          );
        }
        const active = await tx.fulfillmentJob.count({
          where: { orderId, status: { in: ACTIVE } },
        });
        if (active > 0) {
          throw new AppError('INVALID_STATE_TRANSITION', 'Đơn này đang có việc ở một xưởng.');
        }
        const n = (await tx.fulfillmentJob.count({ where: { orderId } })) + 1;
        const job = await tx.fulfillmentJob.create({
          data: {
            jobCode: `FJ-${order.orderNumber}-${n}`,
            orderId,
            factoryId,
            assignedBy: actor.userId,
          },
        });
        await this.writeEvent(tx, {
          job,
          from: null,
          to: 'QUEUED',
          actor,
          requestId,
          action: 'assigned',
          orderId,
        });
        return {
          status: 201,
          body: { id: job.id, jobCode: job.jobCode, status: 'QUEUED' as const },
        };
      },
    );
    if (!res.replayed) await this.emitOrder(orderId);
    return res;
  }

  // ───────────────────────────── job actions (factory and admin) ─────────────────────────────

  /** Factory users act inside their own factory; a job of another factory is a plain 404. */
  async factoryAct(
    actor: Actor & { roles: RoleCode[] },
    jobId: string,
    action: JobAction,
    input: { reasonCode?: string; note?: string },
    idempotencyKey: string,
    requestId: string,
  ) {
    if (!FACTORY_ACTIONS.includes(action)) {
      throw new AppError('FORBIDDEN', 'Thao tác này không dành cho xưởng.');
    }
    if (MANAGER_ONLY.includes(action) && !actor.roles.includes('FACTORY_MANAGER')) {
      throw new AppError('FORBIDDEN', 'Chỉ quản lý xưởng được nhận hoặc từ chối việc.');
    }
    const factoryId = await this.factoryIdOf(actor.userId);
    return this.run({ actor, jobId, action, input, factoryId, idempotencyKey, requestId });
  }

  /** Staff: put a BLOCKED job back to work, or withdraw a job that has not started packing. */
  async adminAct(
    actor: Actor,
    jobId: string,
    action: 'RESUME' | 'CANCEL',
    input: { note?: string },
    idempotencyKey: string,
    requestId: string,
  ) {
    return this.run({
      actor,
      jobId,
      action,
      input: action === 'CANCEL' ? { reasonCode: 'WITHDRAWN', note: input.note } : input,
      factoryId: null,
      idempotencyKey,
      requestId,
    });
  }

  private async run(p: {
    actor: Actor;
    jobId: string;
    action: JobAction;
    input: { reasonCode?: string; note?: string };
    factoryId: string | null;
    idempotencyKey: string;
    requestId: string;
  }) {
    const reason = this.checkReason(p.action, p.input);
    const scopeName = p.factoryId ? 'factory' : 'admin';
    let orderId = '';
    const res = await this.idempotency.execute(
      {
        actorScope: p.actor.userId,
        scope: `${scopeName}.fulfillment.${lc(p.action)}`,
        key: p.idempotencyKey,
        requestHash: canonicalHash({ jobId: p.jobId, reason }),
      },
      async (tx) => {
        const probe = await tx.fulfillmentJob.findFirst({
          where: { id: p.jobId, ...(p.factoryId ? { factoryId: p.factoryId } : {}) },
          select: { orderId: true },
        });
        if (!probe) throw new AppError('NOT_FOUND', 'Không tìm thấy việc của xưởng.');
        orderId = probe.orderId;
        // lock order first, then read the job: cancel/hold/accept on the same order queue up behind each other
        const order = await this.lockOrder(tx, probe.orderId);
        const job = await tx.fulfillmentJob.findUniqueOrThrow({
          where: { id: p.jobId },
          include: { factory: { select: { warehouseId: true } } },
        });
        const to = nextJobStatus(job.status, p.action);
        if (!to) {
          throw new AppError(
            'INVALID_STATE_TRANSITION',
            'Việc này đang ở trạng thái không cho phép thao tác đó.',
            [{ from: job.status, action: p.action }],
          );
        }
        if (!ORDER_GATE[p.action].includes(order.status)) {
          throw new AppError(
            'INVALID_STATE_TRANSITION',
            order.status === 'CANCEL_REQUESTED'
              ? 'Khách đang yêu cầu hủy đơn, chờ nhân viên BizGo quyết định.'
              : 'Đơn hàng đang ở trạng thái không cho phép thao tác này.',
            [{ order: order.status, action: p.action }],
          );
        }
        if (p.action === 'CONFIRM_STOCK') {
          await this.verifyReservations(tx, order.id, job.factory.warehouseId);
        }
        if (p.action === 'START_PACKING' || p.action === 'MARK_READY') {
          await this.orders.transition(tx, {
            orderId: order.id,
            action: p.action,
            actor: p.actor,
            reasonCode: `FACTORY_${p.action}`,
            requestId: p.requestId,
            viaJob: true,
          });
        }
        const keepReason = p.action === 'REJECT' || p.action === 'BLOCK' || p.action === 'CANCEL';
        const moved = await tx.fulfillmentJob.updateMany({
          where: { id: job.id, status: job.status },
          data: {
            status: to,
            reasonCode: keepReason ? (reason.code ?? null) : null,
            note: keepReason ? (reason.note ?? null) : null,
          },
        });
        if (moved.count !== 1) {
          throw new AppError(
            'INVALID_STATE_TRANSITION',
            'Việc này vừa được cập nhật bởi thao tác khác.',
          );
        }
        await this.writeEvent(tx, {
          job,
          from: job.status,
          to,
          actor: p.actor,
          requestId: p.requestId,
          action: lc(p.action),
          orderId: order.id,
          reasonCode: reason.code ?? null,
          note: reason.note ?? null,
        });
        return { status: 200, body: { id: job.id, status: to } };
      },
    );
    if (!res.replayed && orderId) await this.emitOrder(orderId);
    return res;
  }

  private checkReason(
    action: JobAction,
    input: { reasonCode?: string; note?: string },
  ): { code?: string; note?: string } {
    const note = input.note?.trim() || undefined;
    const list: Partial<Record<JobAction, readonly string[]>> = {
      REJECT: JOB_REJECT_REASONS,
      BLOCK: JOB_BLOCK_REASONS,
      CANCEL: JOB_CANCEL_REASONS,
    };
    const allowed = list[action];
    if (!allowed) return {};
    const code = input.reasonCode;
    if (!code || !allowed.includes(code)) {
      throw new AppError('VALIDATION_ERROR', 'Cần chọn lý do hợp lệ.');
    }
    if (code === 'OTHER' && (!note || note.length < 3)) {
      throw new AppError('VALIDATION_ERROR', 'Cần ghi chú ngắn khi chọn lý do khác.');
    }
    return { code, note };
  }

  /** Stock check without lots (slice 1): every order line is still held in this factory's warehouse. */
  private async verifyReservations(
    tx: Prisma.TransactionClient,
    orderId: string,
    warehouseId: string,
  ): Promise<void> {
    const [items, held] = await Promise.all([
      tx.orderItem.findMany({ where: { orderId }, select: { id: true, qty: true } }),
      tx.inventoryReservation.findMany({
        where: { orderId, status: 'HELD' },
        select: { orderItemId: true, warehouseId: true, qty: true },
      }),
    ]);
    const heldByItem = new Map<string, bigint>();
    for (const r of held) {
      if (r.warehouseId !== warehouseId) {
        throw new AppError(
          'INSUFFICIENT_STOCK',
          'Hàng của đơn không còn được giữ trong kho của xưởng.',
        );
      }
      heldByItem.set(r.orderItemId, (heldByItem.get(r.orderItemId) ?? 0n) + r.qty);
    }
    for (const it of items) {
      if ((heldByItem.get(it.id) ?? 0n) < BigInt(it.qty)) {
        throw new AppError('INSUFFICIENT_STOCK', 'Hàng của đơn không còn được giữ đủ số lượng.');
      }
    }
  }

  // ───────────────────────────── reads ─────────────────────────────

  async factoryList(actor: { userId: string }, q: FactoryJobsQueryDto) {
    const factoryId = await this.factoryIdOrNull(actor.userId);
    if (!factoryId) return new Paginated<FactoryJobListItemDto>([], q.page ?? 1, q.limit ?? 20, 0);
    const page = q.page ?? 1;
    const limit = q.limit ?? 20;
    const where: Prisma.FulfillmentJobWhereInput = {
      factoryId,
      ...(q.status ? { status: q.status } : {}),
      ...(q.open ? { status: { in: ACTIVE } } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.fulfillmentJob.count({ where }),
      this.prisma.fulfillmentJob.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          jobCode: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          order: {
            select: { orderNumber: true, items: { select: { qty: true } } },
          },
        },
      }),
    ]);
    const items: FactoryJobListItemDto[] = rows.map((r) => ({
      id: r.id,
      jobCode: r.jobCode,
      orderRef: r.order.orderNumber,
      status: r.status,
      itemCount: r.order.items.length,
      units: r.order.items.reduce((n, i) => n + i.qty, 0),
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }));
    return new Paginated(items, page, limit, total);
  }

  /** Which factory this account works for (null until the owner assigns it). */
  async factoryMe(userId: string): Promise<{ factory: { id: string; name: string } | null }> {
    const a = await this.prisma.factoryAssignment.findUnique({
      where: { userId },
      select: { factory: { select: { id: true, name: true } } },
    });
    return { factory: a?.factory ?? null };
  }

  async factoryGet(
    actor: { userId: string; roles: RoleCode[] },
    jobId: string,
  ): Promise<FactoryJobDto> {
    const factoryId = await this.factoryIdOf(actor.userId);
    const job = await this.prisma.fulfillmentJob.findFirst({
      where: { id: jobId, factoryId },
      select: {
        id: true,
        jobCode: true,
        status: true,
        reasonCode: true,
        note: true,
        slaDueAt: true,
        createdAt: true,
        updatedAt: true,
        events: {
          orderBy: { occurredAt: 'asc' },
          select: { fromStatus: true, toStatus: true, occurredAt: true },
        },
        order: {
          select: {
            orderNumber: true,
            status: true,
            shipAddressSnapshot: true,
            items: {
              orderBy: { createdAt: 'asc' },
              select: {
                skuSnap: true,
                nameSnap: true,
                packLabelSnap: true,
                qty: true,
                storageClassSnap: true,
              },
            },
          },
        },
      },
    });
    if (!job) throw new AppError('NOT_FOUND', 'Không tìm thấy việc của xưởng.');
    return this.toFactoryJob(job, actor.roles);
  }

  /** The one mapper between a database row and what a factory sees (explicit allowlist, ADR-0008). */
  private toFactoryJob(
    job: {
      id: string;
      jobCode: string;
      status: JobStatus;
      reasonCode: string | null;
      note: string | null;
      slaDueAt: Date | null;
      createdAt: Date;
      updatedAt: Date;
      events: { fromStatus: JobStatus | null; toStatus: JobStatus; occurredAt: Date }[];
      order: {
        orderNumber: string;
        status: OrderStatus;
        shipAddressSnapshot: unknown;
        items: {
          skuSnap: string;
          nameSnap: string;
          packLabelSnap: string;
          qty: number;
          storageClassSnap: string | null;
        }[];
      };
    },
    roles: RoleCode[],
  ): FactoryJobDto {
    const frozen = job.order.status === 'CANCEL_REQUESTED';
    const isManager = roles.includes('FACTORY_MANAGER');
    const actions = frozen
      ? []
      : FACTORY_ACTIONS.filter((a) => {
          if (MANAGER_ONLY.includes(a) && !isManager) return false;
          if (nextJobStatus(job.status, a) === null) return false;
          return ORDER_GATE[a].includes(job.order.status);
        });
    return {
      id: job.id,
      jobCode: job.jobCode,
      orderRef: job.order.orderNumber,
      status: job.status,
      slaDueAt: job.slaDueAt,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
      items: job.order.items.map((i) => ({
        sku: i.skuSnap,
        name: i.nameSnap,
        packLabel: i.packLabelSnap,
        quantity: i.qty,
        storageClass: i.storageClassSnap,
      })),
      reason: job.reasonCode ? { code: job.reasonCode, note: job.note } : null,
      shipLabel: JOB_LABEL_STATUSES.includes(job.status)
        ? this.label(job.order.shipAddressSnapshot)
        : null,
      actions,
      frozen,
      timeline: job.events.map((e) => ({ from: e.fromStatus, to: e.toStatus, at: e.occurredAt })),
    };
  }

  private label(snap: unknown): FactoryJobDto['shipLabel'] {
    const a = (snap ?? {}) as Record<string, unknown>;
    const s = (k: string) => (typeof a[k] === 'string' ? (a[k] as string).trim() : '');
    const lines = [
      [s('detail'), s('building')].filter(Boolean).join(', '),
      [s('ward'), s('district'), s('province')].filter(Boolean).join(', '),
    ].filter(Boolean);
    return { receiverName: s('receiverName'), phone: s('phone'), addressLines: lines };
  }

  async adminJobs(q: AdminJobsQueryDto) {
    const page = q.page ?? 1;
    const limit = q.limit ?? 20;
    const where: Prisma.FulfillmentJobWhereInput = {
      ...(q.factoryId ? { factoryId: q.factoryId } : {}),
      ...(q.orderId ? { orderId: q.orderId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.open ? { status: { in: ACTIVE } } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.fulfillmentJob.count({ where }),
      this.prisma.fulfillmentJob.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: this.adminInclude(),
      }),
    ]);
    return new Paginated(
      rows.map((r) => this.toAdminJob(r)),
      page,
      limit,
      total,
    );
  }

  async adminJobsForOrder(orderId: string): Promise<AdminJobDto[]> {
    const rows = await this.prisma.fulfillmentJob.findMany({
      where: { orderId },
      orderBy: { createdAt: 'desc' },
      include: this.adminInclude(),
    });
    return rows.map((r) => this.toAdminJob(r));
  }

  private adminInclude() {
    return {
      factory: { select: { name: true } },
      order: { select: { orderNumber: true } },
      events: { orderBy: { occurredAt: 'asc' as const } },
    } satisfies Prisma.FulfillmentJobInclude;
  }

  private toAdminJob(
    r: Prisma.FulfillmentJobGetPayload<{ include: ReturnType<FulfillmentService['adminInclude']> }>,
  ): AdminJobDto {
    return {
      id: r.id,
      jobCode: r.jobCode,
      orderId: r.orderId,
      orderNumber: r.order.orderNumber,
      factoryId: r.factoryId,
      factoryName: r.factory.name,
      status: r.status,
      reasonCode: r.reasonCode,
      note: r.note,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      timeline: r.events.map((e) => ({
        from: e.fromStatus,
        to: e.toStatus,
        at: e.occurredAt,
        reasonCode: e.reasonCode,
        note: e.note,
      })),
    };
  }

  // ───────────────────────────── helpers ─────────────────────────────

  /** null = the account holds a factory role but nobody has put it to work for a factory yet. */
  private async factoryIdOrNull(userId: string): Promise<string | null> {
    const a = await this.prisma.factoryAssignment.findUnique({ where: { userId } });
    return a?.factoryId ?? null;
  }

  /** An unassigned account can reach nothing: every job is a 404 for it, like another factory's job. */
  private async factoryIdOf(userId: string): Promise<string> {
    const id = await this.factoryIdOrNull(userId);
    if (!id) throw new AppError('NOT_FOUND', 'Không tìm thấy việc của xưởng.');
    return id;
  }

  /** Row-lock the order so assign / accept / pack / cancel on one order run one at a time. */
  private async lockOrder(tx: Prisma.TransactionClient, orderId: string) {
    await tx.$queryRaw`SELECT "id" FROM "orders" WHERE "id" = ${orderId}::uuid FOR UPDATE`;
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) throw new AppError('NOT_FOUND', 'Không tìm thấy đơn hàng.');
    return order;
  }

  private async writeEvent(
    tx: Prisma.TransactionClient,
    e: {
      job: { id: string; jobCode: string; factoryId: string };
      from: JobStatus | null;
      to: JobStatus;
      actor: Actor;
      requestId: string;
      action: string;
      orderId: string;
      reasonCode?: string | null;
      note?: string | null;
    },
  ): Promise<void> {
    const ev = await tx.fulfillmentJobEvent.create({
      data: {
        jobId: e.job.id,
        fromStatus: e.from,
        toStatus: e.to,
        actorId: e.actor.userId,
        reasonCode: e.reasonCode ?? null,
        note: e.note ?? null,
        requestId: e.requestId,
      },
    });
    await this.audit.record(
      {
        actorId: e.actor.userId,
        actorRole: e.actor.role ?? null,
        action: `fulfillment.job_${e.action}`,
        entityType: 'fulfillment_job',
        entityId: e.job.id,
        before: { status: e.from },
        after: { status: e.to, factoryId: e.job.factoryId },
        reason: e.reasonCode ?? null,
        requestId: e.requestId,
        ipHash: e.actor.ipHash ?? null,
      },
      tx,
    );
    await this.outbox.enqueue(
      {
        aggregateType: 'fulfillment_job',
        aggregateId: e.job.id,
        type: `fulfillment.job_${lc(e.to)}`,
        payload: { jobId: e.job.id, orderId: e.orderId, from: e.from, to: e.to },
        dedupeKey: `fulfillment.job_event:${ev.id}`,
      },
      tx,
    );
  }

  private async emitOrder(orderId: string): Promise<void> {
    const o = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: { userId: true, status: true },
    });
    if (o) this.live.emit({ kind: 'order', orderId, userId: o.userId, status: o.status });
  }
}
