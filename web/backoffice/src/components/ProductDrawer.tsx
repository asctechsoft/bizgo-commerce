'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslations } from 'next-intl';
import type { AdminProduct } from '@bizgo/contracts';
import { Button, ErrorState, Skeleton, cx } from '@bizgo/ui-web';
import { useBackoffice } from '@/components/AuthGate';
import { HistoryList } from '@/components/ProductHistory';
import { VariantsTable } from '@/components/VariantsTable';
import {
  IconClose,
  IconPencil,
  MediaTruthBadge,
  StatusPill,
  Thumb,
  canEditCatalog,
  referenceCode,
} from '@/components/ProductBits';
import { mediaSrc } from '@/lib/media';
import { numText, priceRangeText } from '@/lib/format';
import { costRange, useProductDetail } from '@/lib/use-product-detail';

type Tab = 'info' | 'variants' | 'history';

function Metric({
  label,
  children,
  tone,
}: {
  label: string;
  children: React.ReactNode;
  tone?: 'green';
}) {
  return (
    <div className="min-w-0 flex-1 px-3 first:pl-0">
      <p className="m-0 text-[12px] text-muted">{label}</p>
      <p
        className={cx(
          'm-0 mt-1 break-words text-[15px] font-extrabold leading-tight',
          tone === 'green' && 'text-green',
        )}
      >
        {children}
      </p>
    </div>
  );
}

/** Right-hand quick view opened from the eye icon of the product list. */
export function ProductDrawer({
  productId,
  seed,
  onClose,
}: {
  productId: string;
  seed?: AdminProduct | undefined;
  onClose: () => void;
}) {
  const t = useTranslations('products');
  const to = useTranslations('origin');
  const { session } = useBackoffice();
  const {
    product: p,
    variants,
    costs,
    history,
    error,
    reload,
  } = useProductDetail(productId, {
    seed,
    historyLimit: 12,
  });
  const [tab, setTab] = useState<Tab>('info');
  const [active, setActive] = useState(0);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  // reset when another product is opened in the same drawer
  useEffect(() => {
    setTab('info');
    setActive(0);
  }, [productId]);

  // focus the dialog, restore focus to the eye button on close, lock background scroll
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = overflow;
      prev?.focus?.();
    };
  }, []);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== 'Tab') return;
    const els = panelRef.current?.querySelectorAll<HTMLElement>(
      'a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])',
    );
    if (!els || els.length === 0) return;
    const first = els[0] as HTMLElement;
    const last = els[els.length - 1] as HTMLElement;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  const tabs: { id: Tab; label: string }[] = [
    { id: 'info', label: t('tabInfo') },
    { id: 'variants', label: t('tabVariants', { n: variants?.length ?? p?.variantCount ?? 0 }) },
    { id: 'history', label: t('tabHistory') },
  ];
  const main = p?.media[active] ?? p?.media[0];
  const price = p ? priceRangeText(p.priceFromVnd, p.priceToVnd) : null;
  const cost = costRange(costs, variants);

  return (
    <div className="fixed inset-0 z-40" role="presentation">
      <div
        className="absolute inset-0 bg-[#10241880] backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pd-title"
        onKeyDown={onKeyDown}
        className="absolute inset-y-0 right-0 flex w-full max-w-[480px] flex-col bg-surface shadow-[-12px_0_40px_#10241826]"
      >
        <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          <h2 id="pd-title" className="m-0 text-xl font-extrabold">
            {t('drawerTitle')}
          </h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="flex h-11 w-11 items-center justify-center rounded-full text-muted hover:bg-green-soft"
          >
            <IconClose className="h-5 w-5" />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {error && !p ? (
            <ErrorState
              title={t('loadFailed')}
              description=""
              action={<Button onClick={reload}>{t('retry')}</Button>}
            />
          ) : !p ? (
            <div aria-busy="true" className="space-y-3">
              <Skeleton className="h-40" />
              <Skeleton className="h-24" />
              <Skeleton className="h-40" />
            </div>
          ) : (
            <>
              <div className="flex gap-4">
                <div className="w-[38%] max-w-[170px] shrink-0">
                  <Thumb media={main} alt={p.displayName} className="aspect-square w-full" />
                  {p.media.length > 1 ? (
                    <ul className="m-0 mt-2 grid list-none grid-cols-4 gap-1.5 p-0">
                      {p.media.slice(0, 4).map((m, i) => (
                        <li key={m.id}>
                          <button
                            type="button"
                            onClick={() => setActive(i)}
                            aria-label={t('showImage', { n: i + 1 })}
                            aria-pressed={i === active}
                            className={cx(
                              'block aspect-square w-full overflow-hidden rounded-[8px] border-2 bg-green-soft',
                              i === active ? 'border-green' : 'border-transparent',
                            )}
                          >
                            <img
                              src={mediaSrc(m.url)}
                              alt=""
                              className="h-full w-full object-cover"
                            />
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <div className="mt-2">
                    <MediaTruthBadge media={main} />
                  </div>
                </div>
                <div className="min-w-0 flex-1">
                  <StatusPill status={p.status} />
                  <h3 className="m-0 mt-2 break-words text-lg font-extrabold leading-snug">
                    {p.displayName}
                  </h3>
                  <dl className="m-0 mt-2 space-y-1 text-[13px]">
                    <div className="flex flex-wrap gap-x-2">
                      <dt className="text-muted">{t('code')}:</dt>
                      <dd className="m-0 font-semibold">{referenceCode(p.sourceIndex)}</dd>
                    </div>
                    <div className="flex flex-wrap gap-x-2">
                      <dt className="text-muted">{t('category')}:</dt>
                      <dd className="m-0 break-words font-semibold">{p.category.displayName}</dd>
                    </div>
                  </dl>
                </div>
              </div>

              <div className="mt-4 flex divide-x divide-line rounded-control border border-line bg-green-soft px-3 py-3">
                <Metric label={t('colPrice')} tone="green">
                  {price ?? (
                    <span className="text-[13px] font-semibold text-muted">{t('noPrice')}</span>
                  )}
                </Metric>
                {cost ? (
                  <Metric label={t('colCost')}>{priceRangeText(cost.from, cost.to)}</Metric>
                ) : null}
                <Metric label={t('colStock')}>{numText(p.availableQty)}</Metric>
              </div>

              <div
                role="tablist"
                aria-label={t('drawerTitle')}
                className="mt-5 flex gap-1 border-b border-line"
              >
                {tabs.map((x) => (
                  <button
                    key={x.id}
                    id={`pd-tab-${x.id}`}
                    role="tab"
                    type="button"
                    aria-selected={tab === x.id}
                    aria-controls={`pd-panel-${x.id}`}
                    onClick={() => setTab(x.id)}
                    className={cx(
                      '-mb-px min-h-tap whitespace-nowrap border-b-2 px-3 text-[13px] font-bold',
                      tab === x.id
                        ? 'border-green text-green'
                        : 'border-transparent text-muted hover:text-ink',
                    )}
                  >
                    {x.label}
                  </button>
                ))}
              </div>

              <div
                id={`pd-panel-${tab}`}
                role="tabpanel"
                aria-labelledby={`pd-tab-${tab}`}
                className="pt-4"
              >
                {tab === 'info' ? (
                  <div className="space-y-5">
                    <section aria-labelledby="pd-desc">
                      <h4 id="pd-desc" className="m-0 mb-2 text-[14px] font-extrabold">
                        {t('displayNote')}
                      </h4>
                      <p className="m-0 whitespace-pre-line break-words rounded-control border border-line p-3 text-[13px]">
                        {p.displayNote || <span className="text-muted">{t('noNote')}</span>}
                      </p>
                    </section>
                    <section aria-labelledby="pd-src">
                      <h4 id="pd-src" className="m-0 mb-2 text-[14px] font-extrabold">
                        {t('sourceBlock')}
                      </h4>
                      <dl className="m-0 divide-y divide-line rounded-control border border-line text-[13px]">
                        {(
                          [
                            [t('sourceName'), p.sourceName],
                            [t('sourceUnit'), p.sourceUnitText],
                            [t('origin'), to(p.originType)],
                          ] as const
                        ).map(([k, v]) => (
                          <div key={k} className="grid grid-cols-[120px_1fr] gap-2 px-3 py-2">
                            <dt className="text-muted">{k}</dt>
                            <dd className="m-0 break-words font-semibold">{v}</dd>
                          </div>
                        ))}
                      </dl>
                    </section>
                  </div>
                ) : tab === 'variants' ? (
                  variants ? (
                    <VariantsTable variants={variants} costs={costs} />
                  ) : (
                    <Skeleton className="h-24" />
                  )
                ) : history === null ? (
                  <Skeleton className="h-32" />
                ) : history.length === 0 ? (
                  <p className="m-0 text-[13px] text-muted">{t('historyEmpty')}</p>
                ) : (
                  <HistoryList items={history} />
                )}
              </div>
            </>
          )}
        </div>

        {p ? (
          <footer className="grid gap-3 border-t border-line px-5 py-4 sm:grid-cols-2">
            {canEditCatalog(session) ? (
              <Link
                href={`/admin/catalog/products/${p.id}/edit`}
                className="inline-flex min-h-tap items-center justify-center gap-2 rounded-control border border-green bg-surface px-4 py-2 text-[13px] font-bold text-green hover:bg-green-mint"
              >
                <IconPencil className="h-4 w-4" />
                {t('edit')}
              </Link>
            ) : null}
            <Link
              href={`/admin/catalog/products/${p.id}`}
              className={cx(
                'inline-flex min-h-tap items-center justify-center rounded-control border px-4 py-2 text-[13px] font-bold',
                canEditCatalog(session)
                  ? 'border-green-mint bg-green-mint text-green hover:bg-[#d9efe0]'
                  : 'border-green bg-green text-white hover:bg-green-deep sm:col-span-2',
              )}
            >
              {t('openDetail')}
            </Link>
          </footer>
        ) : null}
      </div>
    </div>
  );
}
