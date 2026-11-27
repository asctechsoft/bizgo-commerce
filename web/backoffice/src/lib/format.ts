const nf = new Intl.NumberFormat('vi-VN');
const dtf = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Asia/Ho_Chi_Minh',
});

/** 7200000 -> "7.200.000 ₫". Integer VND only (ADR-0003). */
export function vndText(n: number): string {
  return `${nf.format(n)} ₫`;
}

export function numText(n: number): string {
  return nf.format(n);
}

export function dateTimeText(iso: string): string {
  return dtf.format(new Date(iso));
}

/** "6.990.000 ₫" or "6.990.000 – 7.200.000 ₫"; null when nothing is priced yet. */
export function priceRangeText(from: number | null, to: number | null): string | null {
  if (from === null || to === null) return null;
  return from === to ? vndText(from) : `${nf.format(from)} – ${vndText(to)}`;
}
