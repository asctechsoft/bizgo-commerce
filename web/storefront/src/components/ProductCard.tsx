import Image from 'next/image';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import type { PublicProduct } from '@bizgo/contracts';
import { formatVnd } from '@/lib/format';
import { QuickAddButton } from './QuickAddButton';

function IconLayers({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M12 3 3 8l9 5 9-5-9-5Z" />
      <path d="m3 13 9 5 9-5" />
      <path d="m3 17.5 9 5 9-5" opacity=".55" />
    </svg>
  );
}

function IconCheck({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className={className}>
      <circle cx="10" cy="10" r="9" fill="currentColor" />
      <path
        d="m6 10.2 2.6 2.6L14 7.4"
        fill="none"
        stroke="#fff"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Catalogue card. Prices, the struck-through original price and the discount percent are all produced by the
 * API from back-office data; this component only formats them. A DRAFT/unpriced item shows no price at all.
 * Image area uses object-contain on a neutral surface (no mix-blend-mode; prototype issue P06).
 */
export async function ProductCard({ product }: { product: PublicProduct }) {
  const t = await getTranslations('common');
  const p = await getTranslations('product');
  const c = await getTranslations('catalog');
  const pricing = product.pricing;
  const price = pricing ? formatVnd(pricing.fromVnd) : null;
  const compareAt = pricing?.compareAtVnd != null ? formatVnd(pricing.compareAtVnd) : null;
  const percent = pricing?.discountPercent ?? null;
  const href = `/san-pham/${product.slug}`;

  let statusText: string;
  let statusClass: string;
  if (!product.sellable) {
    statusText = p('notForSale');
    statusClass = 'text-orange-deep';
  } else if (product.inStock) {
    statusText = c('inStock');
    statusClass = 'text-green';
  } else {
    statusText = p('outOfStock');
    statusClass = 'text-orange-deep';
  }

  return (
    <article className="flex h-full flex-col overflow-hidden rounded-[17px] border border-line bg-white transition hover:-translate-y-0.5 hover:shadow-card">
      <Link href={href} className="block" aria-label={product.name}>
        <div className="relative grid h-40 place-items-center bg-gradient-to-br from-green-soft to-white sm:h-[205px]">
          {product.image ? (
            <Image
              src={product.image.url}
              alt={
                product.image.isIllustrative
                  ? `${product.name} (${t('illustrativeImage')})`
                  : product.name
              }
              fill
              sizes="(max-width: 680px) 50vw, (max-width: 1200px) 33vw, 25vw"
              className="object-contain p-4"
            />
          ) : (
            <span className="text-sm text-muted">{t('noImage')}</span>
          )}
          {product.image?.isIllustrative ? (
            <span className="absolute bottom-2 left-2 rounded-md bg-green-mint px-2 py-1 text-[10px] font-bold text-green">
              {t('illustrativeImage')}
            </span>
          ) : null}
          {percent !== null ? (
            <span className="absolute right-2.5 top-2.5 rounded-md bg-danger px-2 py-1 text-[11px] font-extrabold leading-none text-white">
              {c('badgeOff', { n: percent })}
            </span>
          ) : null}
        </div>
      </Link>
      <div className="flex flex-1 flex-col gap-1.5 p-3 sm:p-4">
        <h3 className="m-0 min-h-[40px] text-[15px] font-extrabold leading-snug">
          <Link href={href} className="hover:text-green">
            {product.name}
          </Link>
        </h3>
        <p className="m-0 flex items-center gap-1.5 text-[12px] text-muted">
          <IconLayers className="h-4 w-4 shrink-0" />
          <span className="min-w-0 truncate">{product.category.name}</span>
        </p>
        <p className={`m-0 flex items-center gap-1.5 text-[12px] font-bold ${statusClass}`}>
          {product.sellable && product.inStock ? <IconCheck className="h-4 w-4 shrink-0" /> : null}
          {statusText}
        </p>
        {pricing && price ? (
          <div className="mt-1">
            <p className="m-0 flex flex-wrap items-baseline gap-x-1 leading-tight">
              {pricing.hasPriceRange ? (
                <span className="text-[11px] font-semibold text-muted">{c('from')}</span>
              ) : null}
              <span className="text-[18px] font-extrabold text-green">{price}</span>
              <span className="text-[12px] text-muted">/{pricing.unitLabel}</span>
            </p>
            {compareAt ? (
              <p className="m-0 mt-1 flex items-center justify-between gap-2">
                <s className="text-[12px] text-muted">{compareAt}</s>
                {percent !== null ? (
                  <span className="rounded-full bg-[#fde9e7] px-2 py-0.5 text-[11px] font-bold text-danger">
                    {c('off', { n: percent })}
                  </span>
                ) : null}
              </p>
            ) : null}
          </div>
        ) : null}
        <div className="mt-auto flex gap-2">
          <Link
            href={href}
            className="flex min-h-[40px] min-w-0 flex-1 items-center justify-center rounded-[11px] border border-green bg-white px-2 text-[12px] font-bold text-green hover:bg-green-mint"
          >
            {c('viewDetails')}
          </Link>
          {product.quickAdd ? (
            <QuickAddButton
              variantId={product.quickAdd.variantId}
              quantity={product.quickAdd.quantity}
              name={product.name}
            />
          ) : null}
        </div>
      </div>
    </article>
  );
}

export async function ProductGrid({ products }: { products: PublicProduct[] }) {
  return (
    <ul className="m-0 grid list-none grid-cols-2 gap-2.5 p-0 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
      {products.map((p) => (
        <li key={p.id}>
          <ProductCard product={p} />
        </li>
      ))}
    </ul>
  );
}
