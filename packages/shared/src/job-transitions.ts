/**
 * Factory job transition table (ADR-0034, docs/architecture/STATE_MACHINES.md "Fulfillment").
 * Like the order table there is no generic "set status": every edge has an action name.
 * PICKING / PACKED / PARTIAL are not built yet (they need lots, parcels and photos).
 */
export const JOB_STATUSES = [
  'QUEUED',
  'ACCEPTED',
  'STOCK_CONFIRMED',
  'PACKING',
  'READY_FOR_HANDOVER',
  'HANDED_OVER',
  'BLOCKED',
  'REJECTED',
  'CANCELLED',
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/** A job in one of these states holds the order: no second job can be created for it. */
export const JOB_ACTIVE_STATUSES: readonly JobStatus[] = [
  'QUEUED',
  'ACCEPTED',
  'STOCK_CONFIRMED',
  'BLOCKED',
  'PACKING',
  'READY_FOR_HANDOVER',
];

export type JobAction =
  | 'ACCEPT'
  | 'REJECT'
  | 'CONFIRM_STOCK'
  | 'BLOCK'
  | 'RESUME'
  | 'START_PACKING'
  | 'MARK_READY'
  | 'HAND_OVER'
  | 'CANCEL';

export interface JobEdge {
  from: JobStatus;
  action: JobAction;
  to: JobStatus;
}

export const JOB_EDGES: readonly JobEdge[] = [
  { from: 'QUEUED', action: 'ACCEPT', to: 'ACCEPTED' },
  { from: 'QUEUED', action: 'REJECT', to: 'REJECTED' },
  { from: 'ACCEPTED', action: 'CONFIRM_STOCK', to: 'STOCK_CONFIRMED' },
  { from: 'ACCEPTED', action: 'BLOCK', to: 'BLOCKED' },
  { from: 'STOCK_CONFIRMED', action: 'BLOCK', to: 'BLOCKED' },
  { from: 'BLOCKED', action: 'RESUME', to: 'ACCEPTED' },
  { from: 'STOCK_CONFIRMED', action: 'START_PACKING', to: 'PACKING' },
  { from: 'PACKING', action: 'MARK_READY', to: 'READY_FOR_HANDOVER' },
  { from: 'READY_FOR_HANDOVER', action: 'HAND_OVER', to: 'HANDED_OVER' },
  { from: 'QUEUED', action: 'CANCEL', to: 'CANCELLED' },
  { from: 'ACCEPTED', action: 'CANCEL', to: 'CANCELLED' },
  { from: 'STOCK_CONFIRMED', action: 'CANCEL', to: 'CANCELLED' },
  { from: 'BLOCKED', action: 'CANCEL', to: 'CANCELLED' },
  { from: 'PACKING', action: 'CANCEL', to: 'CANCELLED' },
  { from: 'READY_FOR_HANDOVER', action: 'CANCEL', to: 'CANCELLED' },
];

export function nextJobStatus(from: JobStatus, action: JobAction): JobStatus | null {
  return JOB_EDGES.find((e) => e.from === from && e.action === action)?.to ?? null;
}

/** Fixed whitelists: reasons are codes plus a short note, never free text shown to customers. */
export const JOB_REJECT_REASONS = ['CAPACITY', 'OUT_OF_STOCK', 'OUT_OF_SCOPE', 'OTHER'] as const;
export const JOB_BLOCK_REASONS = ['SHORTAGE', 'QUALITY_HOLD', 'OTHER'] as const;
/** Written by the system when the order moves on, or by staff when they withdraw a job. */
export const JOB_CANCEL_REASONS = [
  'ORDER_CANCELLED',
  'ORDER_ON_HOLD',
  'ORDER_FAILED',
  'WITHDRAWN',
] as const;

/** The ship label (receiver name, phone, address) is shown to the factory from this state on (ADR-0008). */
export const JOB_LABEL_STATUSES: readonly JobStatus[] = [
  'PACKING',
  'READY_FOR_HANDOVER',
  'HANDED_OVER',
];
