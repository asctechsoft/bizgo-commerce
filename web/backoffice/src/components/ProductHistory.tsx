'use client';

import { useTranslations } from 'next-intl';
import type { ProductHistoryEntry } from '@bizgo/contracts';
import { dateTimeText, vndText } from '@/lib/format';

type T = ReturnType<typeof useTranslations>;

const str = (v: unknown): string =>
  typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v);
const field = (e: ProductHistoryEntry, f: string) => e.changes.find((c) => c.field === f);

/** One readable sentence (+ optional detail line) per audit entry. Unknown actions fall back to the raw code. */
export function describeHistory(t: T, e: ProductHistoryEntry): { title: string; detail?: string } {
  const sku = e.target.label;
  switch (e.action) {
    case 'product.updated': {
      const name = field(e, 'displayName');
      const note = field(e, 'displayNote');
      const parts: string[] = [];
      if (name && name.before !== name.after)
        parts.push(
          t('products.history.nameChange', { before: str(name.before), after: str(name.after) }),
        );
      if (note && note.before !== note.after) parts.push(t('products.history.noteChange'));
      return {
        title: t('products.history.updated'),
        ...(parts.length ? { detail: parts.join(' · ') } : {}),
      };
    }
    case 'product.status': {
      const s = field(e, 'status');
      return {
        title: t('products.history.status', {
          before: s?.before ? t(`status.${str(s.before)}`) : '—',
          after: s?.after ? t(`status.${str(s.after)}`) : '—',
        }),
      };
    }
    case 'product.media.added':
      return { title: t('products.history.mediaAdded') };
    case 'product.media.removed':
      return { title: t('products.history.mediaRemoved') };
    case 'product.media.reordered':
      return { title: t('products.history.mediaReordered') };
    case 'product.media.updated': {
      const ill = field(e, 'isIllustrative');
      const ver = field(e, 'verified');
      const detail =
        ver && ver.after === true
          ? t('products.history.markedVerified')
          : ill && ill.after === true
            ? t('products.history.markedIllustrative')
            : ill && ill.after === false
              ? t('products.history.unmarkedIllustrative')
              : t('products.history.unmarkedVerified');
      return { title: t('products.history.mediaUpdated'), detail };
    }
    case 'price.set': {
      const p = field(e, 'unitPriceVnd');
      return {
        title: t('products.history.priceSet', { sku }),
        ...(typeof p?.after === 'number' ? { detail: vndText(p.after) } : {}),
      };
    }
    case 'variant.created':
      return { title: t('products.history.variantCreated', { sku }) };
    case 'variant.published':
      return { title: t('products.history.variantPublished', { sku }) };
    default:
      return { title: e.action };
  }
}

/** Timeline used by the quick-view drawer (compact) and the detail page. */
export function HistoryList({ items, limit }: { items: ProductHistoryEntry[]; limit?: number }) {
  const t = useTranslations();
  const rows = limit ? items.slice(0, limit) : items;
  return (
    <ol className="m-0 list-none p-0">
      {rows.map((e, i) => {
        const d = describeHistory(t, e);
        return (
          <li key={e.id} className="relative flex gap-3 pb-4 last:pb-0">
            <span
              aria-hidden="true"
              className="relative z-[1] mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-green"
            />
            {i < rows.length - 1 ? (
              <span aria-hidden="true" className="absolute left-[4px] top-4 h-full w-px bg-line" />
            ) : null}
            <div className="min-w-0">
              <p className="m-0 break-words text-[13px] font-bold">{d.title}</p>
              {d.detail ? <p className="m-0 mt-0.5 break-words text-[12px]">{d.detail}</p> : null}
              <p className="m-0 mt-0.5 text-[12px] text-muted">
                {t('products.history.by', { actor: e.actor ?? t('products.history.system') })} ·{' '}
                {dateTimeText(e.at)}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
