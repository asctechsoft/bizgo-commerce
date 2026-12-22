import Link from 'next/link';
import { useTranslations } from 'next-intl';

/**
 * Explains where the shipping fee comes from (ADR-0033): the distance it was priced on, and a visible warning for
 * every situation that is not clear-cut, so the customer knows what to do or what to expect. Display only: the
 * amount and the distance are computed by the server.
 */
export function ShippingInfo({
  distanceM,
  billedKm,
  source,
  estimated,
  reason,
  manual,
}: {
  distanceM: number | null;
  billedKm: number | null;
  source: 'ROAD' | 'STRAIGHT_LINE' | null;
  estimated: boolean | null;
  /** Only the checkout knows why a fee stayed manual. */
  reason?: 'NO_LOCATION' | 'TOO_FAR' | null;
  /** The fee is still "BizGo will quote". */
  manual: boolean;
}) {
  const t = useTranslations('shippingInfo');
  const priced = distanceM !== null && billedKm !== null;

  // Every uncertain state gets its own line; `pin` adds the link that lets the customer fix it.
  const warnings: { key: string; text: string }[] = [];
  let pin = false;
  if (estimated === true) {
    warnings.push({ key: 'est', text: t('pinWarnEstimated') });
    pin = true;
  }
  if (reason === 'NO_LOCATION') {
    warnings.push({ key: 'none', text: t('pinWarnNone') });
    pin = true;
  }
  if (priced && source === 'STRAIGHT_LINE') warnings.push({ key: 'line', text: t('straightWarn') });
  if (reason === 'TOO_FAR') warnings.push({ key: 'far', text: t('tooFarWarn') });
  if (manual && !priced && reason == null) warnings.push({ key: 'manual', text: t('manualWarn') });

  const km = priced ? Math.round(distanceM / 100) / 10 : 0;
  return (
    <>
      {priced ? (
        <p className="mt-1 text-[12px] leading-snug text-muted">
          {t('distance', { km, billed: billedKm })}
        </p>
      ) : null}
      {warnings.length > 0 ? (
        <div
          role="status"
          className="mt-2 rounded-control border border-orange bg-[#fff6ec] p-2.5 text-[12px] leading-snug text-orange-deep"
        >
          <b>{pin ? t('pinWarnTitle') : t('warnTitle')}</b>
          {warnings.map((w) => (
            <p key={w.key} className="m-0 mt-1">
              {w.text}
            </p>
          ))}
          {pin ? (
            <Link href="/tai-khoan/dia-chi" className="mt-1 inline-block font-bold underline">
              {t('pinLink')}
            </Link>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
