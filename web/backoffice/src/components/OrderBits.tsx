'use client';

import { useTranslations } from 'next-intl';
import type { AdminOrderTab, OrderGroup, OrderStatus } from '@bizgo/contracts';
import { cx } from '@bizgo/ui-web';

const GROUP_TAB: Record<OrderGroup, AdminOrderTab> = {
  pending: 'pending',
  confirmed: 'processing',
  preparing: 'processing',
  shipping: 'shipping',
  delivered: 'delivered',
  cancelled: 'cancelled',
  other: 'other',
};

export const tabOfGroup = (g: OrderGroup): AdminOrderTab => GROUP_TAB[g];

/** Tab colours: yellow = needs a decision, blue = in progress, violet = on its way, green = done, red = cancelled. */
export const TAB_TONE: Record<
  AdminOrderTab,
  { pill: string; card: string; icon: string; text: string }
> = {
  pending: {
    pill: 'bg-[#fff4d6] text-[#9a6200]',
    card: 'border-[#f5e2b4] bg-gradient-to-br from-[#fff6df] to-[#fffbf1]',
    icon: 'text-[#c98400]',
    text: 'text-[#9a6200]',
  },
  processing: {
    pill: 'bg-[#e6effc] text-[#2b5aa8]',
    card: 'border-[#d3e1f5] bg-gradient-to-br from-[#e9f1fc] to-[#f7faff]',
    icon: 'text-[#2b5aa8]',
    text: 'text-[#2b5aa8]',
  },
  shipping: {
    pill: 'bg-[#efe8fb] text-[#6a3fb5]',
    card: 'border-[#ddd0f3] bg-gradient-to-br from-[#f1ebfc] to-[#faf7fe]',
    icon: 'text-[#6a3fb5]',
    text: 'text-[#6a3fb5]',
  },
  delivered: {
    pill: 'bg-[#e3f5e8] text-green',
    card: 'border-[#cfe9d6] bg-gradient-to-br from-[#e6f6ea] to-[#f4fbf6]',
    icon: 'text-green',
    text: 'text-green',
  },
  cancelled: {
    pill: 'bg-[#fdecea] text-danger',
    card: 'border-[#f3cfcb] bg-gradient-to-br from-[#fde9e7] to-[#fff6f5]',
    icon: 'text-danger',
    text: 'text-danger',
  },
  other: {
    pill: 'bg-[#eef1ef] text-muted',
    card: 'border-line bg-green-soft',
    icon: 'text-muted',
    text: 'text-muted',
  },
};

/** Donut/legend colours per tab (same family as TAB_TONE). */
export const TAB_COLOR: Record<AdminOrderTab, string> = {
  pending: '#f2b134',
  processing: '#4f86f7',
  shipping: '#8e63d6',
  delivered: '#1b9a45',
  cancelled: '#e5574c',
  other: '#b7c0ba',
};

export function OrderStatusPill({ status, group }: { status: OrderStatus; group: OrderGroup }) {
  const t = useTranslations('orders.statusLabels');
  return (
    <span
      className={cx(
        'inline-flex items-center whitespace-nowrap rounded-full px-3 py-1 text-[12px] font-bold',
        TAB_TONE[GROUP_TAB[group]].pill,
      )}
    >
      {t(status)}
    </span>
  );
}

/** COD stays neutral until collected; a verified transfer / collected COD is green. */
export function PaymentPill({ method, status }: { method: string; status: string }) {
  const t = useTranslations('orders');
  const paid = status === 'PAID';
  const label = paid
    ? t('payStatus.PAID')
    : method === 'COD' && status === 'PENDING'
      ? t('payMethod.COD')
      : method === 'BANK_TRANSFER' && status === 'PENDING'
        ? t('payWaitingTransfer')
        : t(`payStatus.${status}`);
  const tone = paid
    ? 'bg-[#e3f5e8] text-green'
    : status === 'FAILED' || status === 'EXPIRED'
      ? 'bg-[#fdecea] text-danger'
      : status === 'PENDING' && method === 'COD'
        ? 'bg-[#eef1ef] text-ink'
        : 'bg-[#fff4d6] text-[#9a6200]';
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-3 py-1 text-[12px] font-bold',
        tone,
      )}
    >
      {paid ? (
        <svg
          viewBox="0 0 24 24"
          className="h-3.5 w-3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m5 12 5 5 9-10" />
        </svg>
      ) : null}
      {label}
    </span>
  );
}

/** First letter of the buyer's name in a soft circle (no photo data exists for customers). */
export function Avatar({ name }: { name: string | null }) {
  const letter = (name ?? '?').trim().charAt(0).toLocaleUpperCase('vi') || '?';
  return (
    <span
      aria-hidden="true"
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-green-mint text-[14px] font-extrabold text-green"
    >
      {letter}
    </span>
  );
}

type IconProps = { className?: string };
const base = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  focusable: false,
};

export const IconTruck = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <path d="M3 6h11v10H3zM14 9h4l3 3v4h-7" />
    <circle cx="7.5" cy="18" r="1.8" />
    <circle cx="17.5" cy="18" r="1.8" />
  </svg>
);
export const IconCheckCircle = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <circle cx="12" cy="12" r="9" />
    <path d="m8 12.5 3 3 5-6" />
  </svg>
);
export const IconXCircle = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <circle cx="12" cy="12" r="9" />
    <path d="m9 9 6 6M15 9l-6 6" />
  </svg>
);
export const IconGear = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M18.4 5.6l-1.8 1.8M7.4 16.6l-1.8 1.8" />
  </svg>
);
export const IconClockO = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </svg>
);
export const IconList = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <rect x="4" y="4" width="16" height="16" rx="3" />
    <path d="M8 9h8M8 13h8M8 17h5" />
  </svg>
);
export const IconUser = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <circle cx="12" cy="8" r="3.5" />
    <path d="M5 20c0-3.6 3.1-6 7-6s7 2.4 7 6" />
  </svg>
);
export const IconPhone = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z" />
  </svg>
);
export const IconPin = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21Z" />
    <circle cx="12" cy="9.5" r="2.5" />
  </svg>
);
export const IconPrinter = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <path d="M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-2" />
    <rect x="7" y="14" width="10" height="6" rx="1" />
  </svg>
);
export const IconCalendar = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <rect x="4" y="5" width="16" height="15" rx="3" />
    <path d="M8 3v4M16 3v4M4 10h16" />
  </svg>
);
export const IconBag = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <path d="M6 8h12l1 12H5L6 8Z" />
    <path d="M9 8V6a3 3 0 0 1 6 0v2" />
  </svg>
);
