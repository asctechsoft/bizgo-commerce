'use client';

import Link from 'next/link';
import { notFound, useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { AdminShell } from '@/components/AdminShell';
import { AuthGate } from '@/components/AuthGate';

/**
 * Menu entries whose back-office screen is not built yet. They open (the menu has no dead items) but say
 * plainly that nothing is there, instead of showing fake data.
 */
const PLANNED_SECTIONS = [
  'wholesalePricing',
  'channels',
  'agents',
  'payments',
  'revenue',
  'reports',
  'settings',
] as const;

function Planned({ section }: { section: (typeof PLANNED_SECTIONS)[number] }) {
  const t = useTranslations('planned');
  const n = useTranslations('nav');
  return (
    <AdminShell>
      <h1 className="m-0 text-2xl font-extrabold">{n(section)}</h1>
      <div
        role="status"
        className="mt-5 max-w-[70ch] rounded-card border border-line bg-white p-5 shadow-card"
      >
        <p className="m-0 flex items-center gap-2 text-[14px] font-extrabold text-orange-deep">
          <span aria-hidden="true">🛠</span> {t('badge')}
        </p>
        <p className="mb-0 mt-2 text-[14px] leading-[1.7]">{t(`${section}.what`)}</p>
        <p className="mb-0 mt-3 text-[13px] leading-[1.7] text-muted">{t('honest')}</p>
        <p className="mb-0 mt-4">
          <Link href="/admin" className="text-[13px] font-semibold text-green">
            ← {t('back')}
          </Link>
        </p>
      </div>
    </AdminShell>
  );
}

export default function SectionPage() {
  const { section } = useParams<{ section: string }>();
  const known = (PLANNED_SECTIONS as readonly string[]).includes(section);
  if (!known) notFound();
  return (
    <AuthGate realm="ADMIN">
      <Planned section={section as (typeof PLANNED_SECTIONS)[number]} />
    </AuthGate>
  );
}
