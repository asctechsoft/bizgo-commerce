import type { Prisma } from '@bizgo/db';
import {
  AppError,
  JOB_ACTIVE_STATUSES,
  type JobStatus,
  type OrderAction,
  type OrderStatus,
} from '@bizgo/shared';

/**
 * The only two places where the order flow and the factory-job flow touch (ADR-0034). Kept free of
 * dependency injection so `OrdersService.transition` can call it without a module cycle.
 */

const ACTIVE = [...JOB_ACTIVE_STATUSES] as JobStatus[];

/** While a factory job is active, packing steps belong to the factory: staff get 409. */
export async function guardStaffPackingSteps(
  tx: Prisma.TransactionClient,
  orderId: string,
  action: OrderAction,
  viaJob: boolean,
): Promise<void> {
  if (viaJob || (action !== 'START_PACKING' && action !== 'MARK_READY')) return;
  const active = await tx.fulfillmentJob.count({ where: { orderId, status: { in: ACTIVE } } });
  if (active > 0) {
    throw new AppError(
      'INVALID_STATE_TRANSITION',
      'Đơn đã giao cho xưởng: xưởng sẽ thực hiện bước này. Hãy thu hồi việc của xưởng nếu muốn tự làm.',
      [{ code: 'JOB_ACTIVE', action }],
    );
  }
}

async function moveJob(
  tx: Prisma.TransactionClient,
  job: { id: string; status: JobStatus },
  to: JobStatus,
  by: { actorId: string | null; requestId: string | null },
  reasonCode: string | null,
): Promise<void> {
  const moved = await tx.fulfillmentJob.updateMany({
    where: { id: job.id, status: job.status },
    data: { status: to, reasonCode },
  });
  if (moved.count !== 1) return; // someone else already moved it; the order transition is the authority
  await tx.fulfillmentJobEvent.create({
    data: {
      jobId: job.id,
      fromStatus: job.status,
      toStatus: to,
      actorId: by.actorId,
      reasonCode,
      requestId: by.requestId,
    },
  });
}

/**
 * Called by `OrdersService.transition` after the order has moved, in the same transaction:
 * - SHIP completes the READY_FOR_HANDOVER job (the dispatch itself is done once, by the order code);
 * - an order that is cancelled, put on hold or failed takes its active jobs with it.
 */
export async function syncJobsAfterOrderMove(
  tx: Prisma.TransactionClient,
  p: {
    orderId: string;
    action: OrderAction;
    to: OrderStatus;
    actorId: string | null;
    requestId: string | null;
  },
): Promise<void> {
  const by = { actorId: p.actorId, requestId: p.requestId };
  if (p.action === 'SHIP') {
    const jobs = await tx.fulfillmentJob.findMany({
      where: { orderId: p.orderId, status: 'READY_FOR_HANDOVER' },
      select: { id: true, status: true },
    });
    for (const j of jobs) await moveJob(tx, j, 'HANDED_OVER', by, null);
    return;
  }
  const reason: Partial<Record<OrderStatus, string>> = {
    CANCELLED: 'ORDER_CANCELLED',
    ON_HOLD: 'ORDER_ON_HOLD',
    FAILED: 'ORDER_FAILED',
  };
  const code = reason[p.to];
  if (!code) return;
  const jobs = await tx.fulfillmentJob.findMany({
    where: { orderId: p.orderId, status: { in: ACTIVE } },
    select: { id: true, status: true },
  });
  for (const j of jobs) await moveJob(tx, j, 'CANCELLED', by, code);
}
