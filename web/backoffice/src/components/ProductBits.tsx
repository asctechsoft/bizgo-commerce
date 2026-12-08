'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type { AdminProduct, SessionSummary } from '@bizgo/contracts';
import { cx } from '@bizgo/ui-web';
import { mediaSrc } from '@/lib/media';

/** UX-only: the API enforces `catalog:write` (OWNER only today). */
export function canEditCatalog(session: SessionSummary): boolean {
  return session.user.roles.includes('OWNER');
}

/** Catalogue reference code shown to staff, e.g. BIZ-031. Same format as the storefront; it is not a SKU. */
export function referenceCode(sourceIndex: number): string {
  return `BIZ-${String(sourceIndex).padStart(3, '0')}`;
}

const STATUS_TONE: Record<string, string> = {
  ACTIVE: 'bg-[#e3f5e8] text-green',
  DRAFT: 'bg-[#eef1ef] text-muted',
  UNDER_REVIEW: 'bg-[#e8f0fb] text-[#2b5aa8]',
  PAUSED: 'bg-[#fff1e6] text-orange-deep',
  ARCHIVED: 'bg-[#f1ecec] text-[#7a6666]',
};

export function StatusPill({ status }: { status: string }) {
  const t = useTranslations('status');
  return (
    <span
      className={cx(
        'inline-flex items-center whitespace-nowrap rounded-full px-3 py-1 text-[12px] font-bold',
        STATUS_TONE[status] ?? STATUS_TONE.DRAFT,
      )}
    >
      {t(status)}
    </span>
  );
}

/** Product image, or a neutral box icon while a product has no picture. */
export function Thumb({
  media,
  alt,
  className,
}: {
  media: AdminProduct['media'][number] | undefined;
  alt: string;
  className?: string;
}) {
  return (
    <span
      className={cx(
        'relative flex shrink-0 items-center justify-center overflow-hidden rounded-[12px] bg-green-soft',
        className,
      )}
    >
      {media ? (
        <img
          src={mediaSrc(media.url)}
          alt={alt}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover"
        />
      ) : (
        <IconBox className="h-1/2 w-1/2 text-[#9db3a5]" />
      )}
    </span>
  );
}

/** "Ảnh minh họa" label whenever the primary picture is not a verified real photo. */
export function MediaTruthBadge({ media }: { media: AdminProduct['media'][number] | undefined }) {
  const t = useTranslations('products');
  if (!media) return <span className="text-[12px] text-muted">{t('noImage')}</span>;
  if (media.verified)
    return <span className="text-[12px] font-semibold text-green">{t('imageVerified')}</span>;
  return (
    <span className="text-[12px] font-semibold text-orange-deep">
      {media.isIllustrative ? t('imageIllustrative') : t('imageUnverified')}
    </span>
  );
}

export function Card({
  title,
  icon,
  actions,
  children,
  className,
  id,
}: {
  title: string;
  icon?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section
      aria-labelledby={id}
      className={cx(
        'min-w-0 rounded-card border border-line bg-surface p-4 shadow-card sm:p-5',
        className,
      )}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 id={id} className="m-0 flex items-center gap-2 text-[15px] font-extrabold">
          {icon ? <span className="text-green">{icon}</span> : null}
          {title}
        </h2>
        {actions}
      </div>
      {children}
    </section>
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

export const IconEye = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);
export const IconPencil = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z" />
    <path d="m13.5 6.5 4 4" />
  </svg>
);
export const IconBox = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <path d="M21 8 12 3 3 8v8l9 5 9-5V8Z" />
    <path d="m3 8 9 5 9-5M12 13v8" />
  </svg>
);
export const IconSearch = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </svg>
);
export const IconClose = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);
export const IconWarn = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <path d="M12 3 2 20h20L12 3Z" />
    <path d="M12 10v4M12 17.5v.01" />
  </svg>
);
export const IconImage = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <rect x="3" y="4" width="18" height="16" rx="3" />
    <circle cx="9" cy="10" r="1.8" />
    <path d="m4 18 5-5 4 4 3-3 4 4" />
  </svg>
);
export const IconClock = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </svg>
);
export const IconInfo = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5M12 8v.01" />
  </svg>
);
export const IconPlus = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);
export const IconChevron = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <path d="m9 6 6 6-6 6" />
  </svg>
);
export const IconTrash = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
  </svg>
);
export const IconStar = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9L12 3Z" />
  </svg>
);
export const IconCart = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <path d="M3 4h2l2.4 11h10.2L20 8H6.2" />
    <circle cx="9" cy="19.5" r="1.4" />
    <circle cx="17" cy="19.5" r="1.4" />
  </svg>
);
export const IconTrend = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <path d="M4 20V10M10 20V4M16 20v-8M22 20H2" />
  </svg>
);
