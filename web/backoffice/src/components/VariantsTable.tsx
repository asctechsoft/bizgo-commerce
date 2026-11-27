'use client';

import { useTranslations } from 'next-intl';
import type { AdminVariant } from '@bizgo/contracts';
import { numText, vndText } from '@/lib/format';

/** SKU table shared by the quick-view drawer and the detail page. Cost column only when the role may see it. */
export function VariantsTable({
  variants,
  costs,
}: {
  variants: AdminVariant[];
  costs: Map<string, number> | null;
}) {
  const t = useTranslations('products');
  const ts = useTranslations('status');
  if (variants.length === 0)
    return <p className="m-0 text-[13px] text-muted">{t('noVariantsHint')}</p>;
  return (
    <div className="overflow-x-auto rounded-control border border-line">
      <table className="w-full min-w-[420px] border-collapse text-left text-[13px]">
        <caption className="sr-only">{t('tabVariants', { n: variants.length })}</caption>
        <thead className="bg-green-soft text-muted">
          <tr>
            <th scope="col" className="px-3 py-2">
              {t('colPack')}
            </th>
            <th scope="col" className="px-3 py-2">
              {t('colSku')}
            </th>
            <th scope="col" className="px-3 py-2 text-right">
              {t('colPrice')}
            </th>
            {costs ? (
              <th scope="col" className="px-3 py-2 text-right">
                {t('colCost')}
              </th>
            ) : null}
            <th scope="col" className="px-3 py-2 text-right">
              {t('colStock')}
            </th>
            <th scope="col" className="px-3 py-2">
              {t('colStatus')}
            </th>
          </tr>
        </thead>
        <tbody>
          {variants.map((v) => {
            const cost = costs?.get(v.id);
            return (
              <tr key={v.id} className="border-t border-line">
                <td className="px-3 py-2 font-semibold">{v.packLabel}</td>
                <td className="px-3 py-2 text-muted">{v.sku}</td>
                <td className="px-3 py-2 text-right">
                  {v.priceVnd === null ? (
                    <span className="text-muted">{t('noPrice')}</span>
                  ) : (
                    vndText(v.priceVnd)
                  )}
                </td>
                {costs ? (
                  <td className="px-3 py-2 text-right">
                    {cost === undefined ? <span className="text-muted">—</span> : vndText(cost)}
                  </td>
                ) : null}
                <td className="px-3 py-2 text-right">{numText(v.availableQty)}</td>
                <td className="px-3 py-2">{ts(v.status)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
