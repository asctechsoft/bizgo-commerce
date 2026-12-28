'use client';

import { useTranslations } from 'next-intl';
import type { FactoryJobStatus } from '@bizgo/contracts';
import { cx } from '@bizgo/ui-web';

const TONE: Record<FactoryJobStatus, string> = {
  QUEUED: 'bg-[#fff1dc] text-[#9a5a00]',
  ACCEPTED: 'bg-[#e4eefc] text-[#1d4f9c]',
  STOCK_CONFIRMED: 'bg-[#e4eefc] text-[#1d4f9c]',
  PACKING: 'bg-[#efe6fb] text-[#5a2fa0]',
  READY_FOR_HANDOVER: 'bg-[#e1f3e6] text-[#1d6b34]',
  HANDED_OVER: 'bg-[#e1f3e6] text-[#1d6b34]',
  BLOCKED: 'bg-[#fde4e1] text-[#a3261b]',
  REJECTED: 'bg-[#eceff1] text-[#4b5560]',
  CANCELLED: 'bg-[#eceff1] text-[#4b5560]',
};

/** Status chip shared by the factory portal and the back-office order page. */
export function JobStatusPill({ status }: { status: FactoryJobStatus }) {
  const t = useTranslations('jobs.status');
  return (
    <span
      className={cx(
        'inline-flex items-center whitespace-nowrap rounded-full px-3 py-1 text-[12px] font-bold',
        TONE[status],
      )}
    >
      {t(status)}
    </span>
  );
}

export const OPEN_JOB: FactoryJobStatus[] = [
  'QUEUED',
  'ACCEPTED',
  'STOCK_CONFIRMED',
  'BLOCKED',
  'PACKING',
  'READY_FOR_HANDOVER',
];
