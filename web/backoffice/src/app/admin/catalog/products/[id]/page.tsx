'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { ApiError, type AdminProduct, type ProductTransition } from '@bizgo/contracts';
import { Button, ErrorState, Skeleton, cx } from '@bizgo/ui-web';
import { useToast } from '@bizgo/ui-web/toast';
import { AdminShell } from '@/components/AdminShell';
import { AuthGate, useBackoffice } from '@/components/AuthGate';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { describeHistory } from '@/components/ProductHistory';
import {
  Card,
  IconCart,
  IconClock,
  IconInfo,
  IconPencil,
  IconTrend,
  IconWarn,
  MediaTruthBadge,
  StatusPill,
  Thumb,
  canEditCatalog,
  referenceCode,
} from '@/components/ProductBits';
import { VariantsTable } from '@/components/VariantsTable';
import { dateTimeText, numText, priceRangeText, vndText } from '@/lib/format';
import { mediaSrc } from '@/lib/media';
import { useNotify } from '@/lib/use-notify';
import { costRange, useProductDetail } from '@/lib/use-product-detail';

const pct = new Intl.NumberFormat('vi-VN', {
  style: 'percent',
  maximumFractionDigits: 1,
  signDisplay: 'exceptZero',
});

function Delta({ cur, prev, days }: { cur: number; prev: number; days: number }) {
  const t = useTranslations('products');
  if (prev <= 0) return <p className="m-0 text-[12px] text-muted">{t('noPrevious')}</p>;
  const change = (cur - prev) / prev;
  return (
    <p className={cx('m-0 text-[12px]', change < 0 ? 'text-danger' : 'text-green')}>
      <span className="font-bold">{pct.format(change)}</span>{' '}
      <span className="text-muted">{t('vsPrevious', { days })}</span>
    </p>
  );
}

function SideStat({
  tone,
  icon,
  label,
  children,
}: {
  tone: 'green' | 'blue' | 'orange';
  icon: ReactNode;
  label: string;
  children: ReactNode;
}) {
  const tones = {
    green: 'border-[#cfe9d6] bg-gradient-to-r from-[#e8f6ec] to-[#f6fbf7]',
    blue: 'border-[#d3e1f5] bg-gradient-to-r from-[#e9f1fc] to-[#f7faff]',
    orange: 'border-[#f6dcc3] bg-gradient-to-r from-[#fff0e0] to-[#fff9f2]',
  } as const;
  const iconTones = {
    green: 'text-green',
    blue: 'text-[#2b5aa8]',
    orange: 'text-orange-deep',
  } as const;
  return (
    <div
      className={cx(
        'flex min-w-0 items-center gap-3 rounded-card border p-4 shadow-card',
        tones[tone],
      )}
    >
      <span
        className={cx(
          'flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-surface/70',
          iconTones[tone],
        )}
      >
        {icon}
      </span>
      <div className="min-w-0">
        <p className="m-0 text-[14px] font-bold">{label}</p>
        {children}
      </div>
    </div>
  );
}

function Lightbox({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  const t = useTranslations('products');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#102418e6] p-4"
      onClick={onClose}
    >
      <button
        type="button"
        onClick={onClose}
        autoFocus
        className="absolute right-4 top-4 min-h-tap rounded-control bg-surface px-4 text-[13px] font-bold"
      >
        {t('close')}
      </button>
      <img src={src} alt={alt} className="max-h-full max-w-full rounded-card object-contain" />
    </div>
  );
}

function Gallery({ p }: { p: AdminProduct }) {
  const t = useTranslations('products');
  const [i, setI] = useState(0);
  const [zoom, setZoom] = useState(false);
  const count = p.media.length;
  const cur = p.media[Math.min(i, Math.max(0, count - 1))];
  return (
    <div>
      <div className="relative">
        <Thumb media={cur} alt={p.displayName} className="aspect-square w-full" />
        {cur ? (
          <button
            type="button"
            onClick={() => setZoom(true)}
            aria-label={t('zoomImage')}
            className="absolute right-2 top-2 flex h-11 w-11 items-center justify-center rounded-full bg-surface/90 text-[18px] shadow hover:bg-surface"
          >
            ⤢
          </button>
        ) : null}
      </div>
      {count > 1 ? (
        <div className="mt-2 flex items-center gap-1.5">
          <button
            type="button"
            aria-label={t('prevImage')}
            onClick={() => setI((x) => (x - 1 + count) % count)}
            className="h-11 w-8 shrink-0 rounded-control text-[18px] text-muted hover:bg-green-soft"
          >
            ‹
          </button>
          <ul className="m-0 grid min-w-0 flex-1 list-none grid-cols-4 gap-1.5 p-0">
            {p.media.slice(0, 4).map((m, idx) => (
              <li key={m.id}>
                <button
                  type="button"
                  onClick={() => setI(idx)}
                  aria-label={t('showImage', { n: idx + 1 })}
                  aria-pressed={idx === i}
                  className={cx(
                    'block aspect-square w-full overflow-hidden rounded-[8px] border-2 bg-green-soft',
                    idx === i ? 'border-green' : 'border-transparent',
                  )}
                >
                  <img src={mediaSrc(m.url)} alt="" className="h-full w-full object-cover" />
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            aria-label={t('nextImage')}
            onClick={() => setI((x) => (x + 1) % count)}
            className="h-11 w-8 shrink-0 rounded-control text-[18px] text-muted hover:bg-green-soft"
          >
            ›
          </button>
        </div>
      ) : null}
      <div className="mt-2">
        <MediaTruthBadge media={cur} />
      </div>
      {zoom && cur ? (
        <Lightbox src={mediaSrc(cur.url)} alt={p.displayName} onClose={() => setZoom(false)} />
      ) : null}
    </div>
  );
}

/** Which status moves the UI offers (the API re-checks every one of them). */
const ACTIONS: Record<
  string,
  { to: ProductTransition; key: string; tone: 'primary' | 'orange' }[]
> = {
  ACTIVE: [{ to: 'PAUSED', key: 'pause', tone: 'orange' }],
  PAUSED: [
    { to: 'ACTIVE', key: 'resume', tone: 'primary' },
    { to: 'ARCHIVED', key: 'archive', tone: 'orange' },
  ],
  DRAFT: [{ to: 'ARCHIVED', key: 'archive', tone: 'orange' }],
  UNDER_REVIEW: [{ to: 'ARCHIVED', key: 'archive', tone: 'orange' }],
  ARCHIVED: [{ to: 'DRAFT', key: 'restore', tone: 'primary' }],
};

function Detail() {
  const t = useTranslations('products');
  const { id } = useParams<{ id: string }>();
  const { api, session } = useBackoffice();
  const notify = useNotify();
  const toast = useToast();
  const {
    product: p,
    variants,
    costs,
    stats,
    history,
    error,
    reload,
  } = useProductDetail(id, {
    historyLimit: 30,
    statsDays: 7,
  });
  const [confirm, setConfirm] = useState<{
    to: ProductTransition;
    key: string;
    tone: 'primary' | 'orange';
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const canEdit = canEditCatalog(session);

  async function applyStatus() {
    if (!confirm || !p) return;
    setBusy(true);
    try {
      await api.admin.setProductStatus(p.id, confirm.to);
      notify.ok(`product_${confirm.key}`);
      setConfirm(null);
      reload();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'SKU_NOT_READY') {
        toast.error(t('resumeBlocked'));
        setConfirm(null);
      } else {
        notify.fail(e);
      }
    } finally {
      setBusy(false);
    }
  }

  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard may be blocked; the code is visible anyway */
    }
  }

  const price = p ? priceRangeText(p.priceFromVnd, p.priceToVnd) : null;
  const cost = costRange(costs, variants);
  const actions = p ? (ACTIONS[p.status] ?? []) : [];

  return (
    <AdminShell>
      <nav aria-label={t('breadcrumb')} className="text-[13px] text-muted">
        <ol className="m-0 flex flex-wrap items-center gap-2 p-0">
          <li className="list-none">
            <Link href="/admin" className="hover:text-green">
              {t('breadcrumbHome')}
            </Link>
          </li>
          <li aria-hidden="true" className="list-none">
            ›
          </li>
          <li className="list-none">
            <Link href="/admin/catalog/products" className="hover:text-green">
              {t('title')}
            </Link>
          </li>
          <li aria-hidden="true" className="list-none">
            ›
          </li>
          <li aria-current="page" className="list-none font-semibold text-ink">
            {t('detailTitle')}
          </li>
        </ol>
      </nav>

      <div className="admin-head mt-2 flex flex-wrap items-center justify-between gap-3">
        <h1 className="m-0 text-[30px] font-extrabold leading-tight max-sm:text-[24px]">
          {t('detailTitle')}
        </h1>
        {p ? (
          <div className="flex flex-wrap gap-2">
            {canEdit ? (
              <Link
                href={`/admin/catalog/products/${p.id}/edit`}
                className="inline-flex min-h-tap items-center justify-center gap-2 rounded-control border border-green bg-surface px-4 py-2 text-[13px] font-bold text-green hover:bg-green-mint"
              >
                <IconPencil className="h-4 w-4" />
                {t('edit')}
              </Link>
            ) : null}
            {canEdit
              ? actions.map((a) => (
                  <Button
                    key={a.to}
                    variant={a.tone === 'orange' ? 'secondary' : 'primary'}
                    className={
                      a.tone === 'orange'
                        ? 'border-orange-deep text-orange-deep hover:bg-[#fff1e6]'
                        : ''
                    }
                    onClick={() => setConfirm(a)}
                  >
                    {t(`action_${a.key}`)}
                  </Button>
                ))
              : null}
          </div>
        ) : null}
      </div>

      {error && !p ? (
        <div className="mt-4">
          <ErrorState
            title={t('loadFailed')}
            description=""
            action={<Button onClick={reload}>{t('retry')}</Button>}
          />
        </div>
      ) : !p ? (
        <div aria-busy="true" className="mt-4 space-y-4">
          <Skeleton className="h-72" />
          <Skeleton className="h-48" />
        </div>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-1 items-start gap-4 min-[1200px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <div className="grid min-w-0 grid-cols-1 gap-4 rounded-card border border-line bg-surface p-4 shadow-card sm:grid-cols-[minmax(0,260px)_minmax(0,1fr)] sm:p-5">
              <Gallery p={p} />
              <div className="min-w-0">
                <h2 className="m-0 break-words text-[24px] font-extrabold leading-tight max-sm:text-[20px]">
                  {p.displayName}
                </h2>
                <dl className="m-0 mt-3 space-y-2 text-[14px]">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <dt className="w-28 shrink-0 text-muted">{t('code')}</dt>
                    <dd className="m-0 flex items-center gap-2 font-semibold">
                      {referenceCode(p.sourceIndex)}
                      <button
                        type="button"
                        onClick={() => void copyCode(referenceCode(p.sourceIndex))}
                        className="min-h-tap rounded-control px-2 text-[12px] font-bold text-green hover:bg-green-mint"
                      >
                        {copied ? t('copied') : t('copy')}
                      </button>
                    </dd>
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1">
                    <dt className="w-28 shrink-0 text-muted">{t('category')}</dt>
                    <dd className="m-0 break-words font-semibold">{p.category.displayName}</dd>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <dt className="w-28 shrink-0 text-muted">{t('status')}</dt>
                    <dd className="m-0">
                      <StatusPill status={p.status} />
                    </dd>
                  </div>
                </dl>
                <div className="mt-4 grid grid-cols-1 divide-y divide-line border-t border-line pt-3 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                  <div className="py-2 sm:py-0 sm:pr-3">
                    <p className="m-0 text-[13px] text-muted">{t('colPrice')}</p>
                    <p className="m-0 mt-1 break-words text-[20px] font-extrabold leading-tight text-green">
                      {price ?? (
                        <span className="text-[14px] font-semibold text-muted">{t('noPrice')}</span>
                      )}
                    </p>
                  </div>
                  <div className="py-2 sm:px-3 sm:py-0">
                    <p className="m-0 text-[13px] text-muted">{t('colCost')}</p>
                    <p className="m-0 mt-1 break-words text-[20px] font-extrabold leading-tight">
                      {cost ? (
                        priceRangeText(cost.from, cost.to)
                      ) : (
                        <span className="text-[14px] font-semibold text-muted">
                          {costs ? t('noCost') : t('costHidden')}
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="py-2 sm:py-0 sm:pl-3">
                    <p className="m-0 text-[13px] text-muted">{t('colStock')}</p>
                    <p className="m-0 mt-1 text-[20px] font-extrabold leading-tight">
                      {p.variantCount === 0 ? (
                        <span className="text-[14px] font-semibold text-muted">
                          {t('noVariants')}
                        </span>
                      ) : (
                        numText(p.availableQty)
                      )}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="grid min-w-0 grid-cols-1 gap-3">
              {stats ? (
                <>
                  <SideStat
                    tone="green"
                    icon={<IconTrend className="h-6 w-6" />}
                    label={t('statRevenue', { days: stats.days })}
                  >
                    <p className="m-0 break-words text-[24px] font-extrabold leading-tight text-green">
                      {vndText(stats.revenueVnd)}
                    </p>
                    <Delta
                      cur={stats.revenueVnd}
                      prev={stats.previousRevenueVnd}
                      days={stats.days}
                    />
                  </SideStat>
                  <SideStat
                    tone="blue"
                    icon={<IconCart className="h-6 w-6" />}
                    label={t('statSold', { days: stats.days })}
                  >
                    <p className="m-0 text-[24px] font-extrabold leading-tight text-[#2b5aa8]">
                      {numText(stats.quantity)}
                    </p>
                    <Delta cur={stats.quantity} prev={stats.previousQuantity} days={stats.days} />
                  </SideStat>
                  <p className="m-0 px-1 text-[12px] text-muted">{t('statNote')}</p>
                </>
              ) : null}
              <SideStat
                tone="orange"
                icon={<IconWarn className="h-6 w-6" />}
                label={t('stockState')}
              >
                <p className="m-0 text-[20px] font-extrabold leading-tight text-orange-deep">
                  {p.variantCount === 0
                    ? t('stockNone')
                    : p.availableQty <= 0
                      ? t('stockOut')
                      : t('stockIn')}
                </p>
                <p className="m-0 text-[12px] text-muted">
                  {p.variantCount === 0
                    ? t('stockNoneHint')
                    : t('stockAvailable', { qty: numText(p.availableQty), n: p.variantCount })}
                </p>
              </SideStat>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 items-start gap-4 min-[1200px]:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
            <Card id="d-desc" title={t('detailDesc')} icon={<IconInfo className="h-5 w-5" />}>
              <p className="m-0 whitespace-pre-line break-words text-[14px]">
                {p.displayNote || <span className="text-muted">{t('noNote')}</span>}
              </p>
              <h3 className="m-0 mb-2 mt-5 text-[14px] font-extrabold">{t('sourceBlock')}</h3>
              <dl className="m-0 divide-y divide-line rounded-control border border-line text-[13px]">
                {[
                  [t('sourceName'), p.sourceName],
                  [t('sourceUnit'), p.sourceUnitText],
                  [t('sourceNote'), p.sourceNoteRaw || '—'],
                  [t('aliases'), p.aliases.join(' · ') || '—'],
                ].map(([k, v]) => (
                  <div
                    key={k}
                    className="grid grid-cols-1 gap-1 px-3 py-2 sm:grid-cols-[140px_1fr]"
                  >
                    <dt className="text-muted">{k}</dt>
                    <dd className="m-0 break-words font-semibold">{v}</dd>
                  </div>
                ))}
              </dl>
            </Card>

            <Card
              id="d-var"
              title={t('detailVariants', { n: variants?.length ?? p.variantCount })}
              icon={<IconPencil className="h-5 w-5" />}
              actions={
                canEdit ? (
                  <Link
                    href={`/admin/catalog/products/${p.id}/edit?tab=variants`}
                    className="inline-flex min-h-tap items-center rounded-control border border-green px-3 text-[13px] font-bold text-green hover:bg-green-mint"
                  >
                    {t('manageVariants')}
                  </Link>
                ) : undefined
              }
            >
              {variants ? (
                <VariantsTable variants={variants} costs={costs} />
              ) : (
                <Skeleton className="h-24" />
              )}
            </Card>
          </div>

          <Card
            id="d-hist"
            title={t('tabHistory')}
            icon={<IconClock className="h-5 w-5" />}
            className="mt-4"
          >
            {history === null ? (
              <Skeleton className="h-32" />
            ) : history.length === 0 ? (
              <p className="m-0 text-[13px] text-muted">{t('historyEmpty')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] border-collapse text-left text-[13px]">
                  <caption className="sr-only">{t('tabHistory')}</caption>
                  <thead className="bg-green-soft text-muted">
                    <tr>
                      <th scope="col" className="rounded-l-control px-3 py-2">
                        {t('histTime')}
                      </th>
                      <th scope="col" className="px-3 py-2">
                        {t('histWhat')}
                      </th>
                      <th scope="col" className="rounded-r-control px-3 py-2">
                        {t('histBy')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((e) => (
                      <HistoryRow key={e.id} e={e} />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      {confirm && p ? (
        <ConfirmDialog
          title={t(`confirm_${confirm.key}_title`)}
          confirmLabel={t(`action_${confirm.key}`)}
          cancelLabel={t('cancel')}
          tone={confirm.tone}
          busy={busy}
          onConfirm={() => void applyStatus()}
          onCancel={() => setConfirm(null)}
        >
          <p className="m-0">{t(`confirm_${confirm.key}_text`, { name: p.displayName })}</p>
        </ConfirmDialog>
      ) : null}
    </AdminShell>
  );
}

function HistoryRow({ e }: { e: import('@bizgo/contracts').ProductHistoryEntry }) {
  const t = useTranslations();
  const d = describeHistory(t, e);
  return (
    <tr className="border-t border-line align-top">
      <td className="whitespace-nowrap px-3 py-2.5 text-muted">{dateTimeText(e.at)}</td>
      <td className="px-3 py-2.5">
        <p className="m-0 break-words font-semibold">{d.title}</p>
        {d.detail ? <p className="m-0 mt-0.5 break-words text-muted">{d.detail}</p> : null}
      </td>
      <td className="px-3 py-2.5">{e.actor ?? t('products.history.system')}</td>
    </tr>
  );
}

export default function ProductDetailPage() {
  return (
    <AuthGate realm="ADMIN">
      <Detail />
    </AuthGate>
  );
}
