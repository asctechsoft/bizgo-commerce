'use client';

import { useTranslations } from 'next-intl';
import type { CustomerListItem } from '@bizgo/contracts';
import { cx } from '@bizgo/ui-web';

const PILL =
  'inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-bold';

/** "Đã mua" / "Chưa mua": derived from real orders, never stored. */
export function PurchasePill({ purchased }: { purchased: boolean }) {
  const t = useTranslations('customers');
  return (
    <span
      className={cx(
        PILL,
        purchased ? 'bg-green-mint text-[#1c7a38]' : 'bg-[#fff1e6] text-orange-deep',
      )}
    >
      {purchased ? t('purchased') : t('notPurchased')}
    </span>
  );
}

/** "Khách sỉ" only for accounts holding the wholesale role; otherwise "Cá nhân". */
export function TypePill({ type }: { type: CustomerListItem['customerType'] }) {
  const t = useTranslations('customers');
  return (
    <span
      className={cx(
        PILL,
        type === 'WHOLESALE' ? 'bg-[#e8efff] text-[#2b4fa3]' : 'bg-line/60 text-ink',
      )}
    >
      {type === 'WHOLESALE' ? t('typeWholesale') : t('typeRetail')}
    </span>
  );
}

/** "Mới" (registered within the last 30 days) / "Lâu năm". */
export function AgePill({ isNew }: { isNew: boolean }) {
  const t = useTranslations('customers');
  return (
    <span className={cx(PILL, isNew ? 'bg-[#e6f7ee] text-[#1c7a38]' : 'bg-line/60 text-muted')}>
      {isNew ? t('ageNew') : t('ageEstablished')}
    </span>
  );
}

export function CustomerKindPills({ c }: { c: CustomerListItem }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <PurchasePill purchased={c.purchased} />
      <TypePill type={c.customerType} />
      <AgePill isNew={c.isNew} />
    </span>
  );
}
