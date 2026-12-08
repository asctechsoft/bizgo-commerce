import type { RevenueCategory, RevenueDay } from '@bizgo/contracts';

/** Pure helpers for the revenue report screen. Dates are Vietnamese calendar days as YYYY-MM-DD. */

const DAY_MS = 86_400_000;
const MAX_DAYS = 366;

export type RangePreset = '7d' | '30d' | 'quarter';
export interface DateRange {
  from: string;
  to: string;
}

/** Today in Vietnam (YYYY-MM-DD), whatever the browser's own time zone is. */
export function todayVn(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(now);
}

function utc(ymd: string): number {
  return Date.parse(`${ymd}T00:00:00Z`);
}

export function addDays(ymd: string, n: number): string {
  return new Date(utc(ymd) + n * DAY_MS).toISOString().slice(0, 10);
}

/** Number of days in the inclusive range. */
export function rangeDays(r: DateRange): number {
  return Math.round((utc(r.to) - utc(r.from)) / DAY_MS) + 1;
}

export function presetRange(preset: RangePreset, today: string = todayVn()): DateRange {
  if (preset === '7d') return { from: addDays(today, -6), to: today };
  if (preset === '30d') return { from: addDays(today, -29), to: today };
  const [y, m] = today.split('-').map(Number) as [number, number];
  const firstMonth = Math.floor((m - 1) / 3) * 3 + 1;
  return { from: `${y}-${String(firstMonth).padStart(2, '0')}-01`, to: today };
}

/** Which preset (if any) the range equals, to highlight its pill. */
export function matchPreset(r: DateRange, today: string = todayVn()): RangePreset | null {
  for (const p of ['7d', '30d', 'quarter'] as const) {
    const x = presetRange(p, today);
    if (x.from === r.from && x.to === r.to) return p;
  }
  return null;
}

/** null = valid; otherwise the message key under `revenue.range`. */
export function rangeError(r: DateRange): 'invalid' | 'order' | 'tooLong' | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.from) || !/^\d{4}-\d{2}-\d{2}$/.test(r.to)) return 'invalid';
  if (Number.isNaN(utc(r.from)) || Number.isNaN(utc(r.to))) return 'invalid';
  if (utc(r.from) > utc(r.to)) return 'order';
  if (rangeDays(r) > MAX_DAYS) return 'tooLong';
  return null;
}

/** 2026-12-01 -> 01/12/2026 */
export function dmy(ymd: string): string {
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}

/** 2026-12-01 -> 01/12 (axis label) */
export function dm(ymd: string): string {
  const [, m, d] = ymd.split('-');
  return `${d}/${m}`;
}

/** Period-over-period change in percent (one decimal). null when there is nothing to compare with. */
export function deltaPct(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

/** Keep the `keep` largest groups, sum the rest into one trailing "other" entry (only if it is non-empty). */
export function foldCategories(
  items: RevenueCategory[],
  keep: number,
  otherName: string,
): { name: string; revenueVnd: number; other?: true }[] {
  const sorted = [...items].sort((a, b) => b.revenueVnd - a.revenueVnd);
  const head = sorted.slice(0, keep).map((c) => ({ name: c.name, revenueVnd: c.revenueVnd }));
  const rest = sorted.slice(keep).reduce((s, c) => s + c.revenueVnd, 0);
  return rest > 0 ? [...head, { name: otherName, revenueVnd: rest, other: true as const }] : head;
}

/** 1.234.567 (no currency sign), for tables and the CSV. */
const nf = new Intl.NumberFormat('vi-VN');
export const money = (n: number) => `${nf.format(n)} đ`;

/** Excel-friendly CSV (UTF-8 BOM, `;`-free: values are plain integers and percent numbers). */
export function toCsv(
  days: RevenueDay[],
  head: {
    date: string;
    revenue: string;
    cost: string;
    profit: string;
    margin: string;
    orders: string;
  },
): string {
  const q = (v: string | number | null) => {
    const s = v === null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [
    [head.date, head.revenue, head.cost, head.profit, head.margin, head.orders],
    ...days.map((d) => [d.date, d.revenueVnd, d.costVnd, d.profitVnd, d.marginPct, d.orders]),
  ];
  return '﻿' + rows.map((r) => r.map(q).join(',')).join('\r\n') + '\r\n';
}
