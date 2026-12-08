import type { RevenueDay } from '@bizgo/contracts';
import { todayVn, type DateRange } from './revenue';

/** Pure helpers for the period sales report (month / quarter / year). Days are Vietnamese YYYY-MM-DD. */

export type PeriodKind = 'month' | 'quarter' | 'year';
export interface Period {
  kind: PeriodKind;
  year: number;
  /** month: 1-12, quarter: 1-4, year: ignored (1). */
  index: number;
}

const p2 = (n: number) => String(n).padStart(2, '0');
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

export function currentPeriod(kind: PeriodKind, today: string = todayVn()): Period {
  const [y, m] = today.split('-').map(Number) as [number, number];
  return { kind, year: y, index: kind === 'month' ? m : kind === 'quarter' ? Math.ceil(m / 3) : 1 };
}

/** Full calendar range of the period (may end after today). */
export function fullRange(p: Period): DateRange {
  if (p.kind === 'year') return { from: `${p.year}-01-01`, to: `${p.year}-12-31` };
  if (p.kind === 'quarter') {
    const m1 = (p.index - 1) * 3 + 1;
    const m3 = m1 + 2;
    return { from: `${p.year}-${p2(m1)}-01`, to: `${p.year}-${p2(m3)}-${p2(lastDay(p.year, m3))}` };
  }
  return {
    from: `${p.year}-${p2(p.index)}-01`,
    to: `${p.year}-${p2(p.index)}-${p2(lastDay(p.year, p.index))}`,
  };
}

/** The range to ask the API for: a running period stops today (nothing to report for the future). */
export function queryRange(p: Period, today: string = todayVn()): DateRange {
  const r = fullRange(p);
  return { from: r.from, to: r.to > today ? today : r.to };
}

export function isFuture(p: Period, today: string = todayVn()): boolean {
  return fullRange(p).from > today;
}

export function shiftPeriod(p: Period, by: 1 | -1): Period {
  if (p.kind === 'year') return { ...p, year: p.year + by };
  const per = p.kind === 'month' ? 12 : 4;
  const i = p.index + by;
  if (i < 1) return { ...p, year: p.year - 1, index: per };
  if (i > per) return { ...p, year: p.year + 1, index: 1 };
  return { ...p, index: i };
}

export interface ReportRow {
  /** YYYY-MM-DD for a day, YYYY-MM for a month. */
  key: string;
  orders: number;
  revenueVnd: number;
  costVnd: number | null;
  profitVnd: number | null;
}

/** Year and quarter reports roll days up into months; a month report keeps its days. */
export function bucketSeries(series: RevenueDay[], kind: PeriodKind): ReportRow[] {
  const byMonth = kind !== 'month';
  const map = new Map<string, ReportRow>();
  for (const d of series) {
    const key = byMonth ? d.date.slice(0, 7) : d.date;
    const r = map.get(key) ?? { key, orders: 0, revenueVnd: 0, costVnd: null, profitVnd: null };
    r.orders += d.orders;
    r.revenueVnd += d.revenueVnd;
    // cost/profit stay null while no day of the bucket has a known value
    if (d.costVnd !== null) r.costVnd = (r.costVnd ?? 0) + d.costVnd;
    if (d.profitVnd !== null) r.profitVnd = (r.profitVnd ?? 0) + d.profitVnd;
    map.set(key, r);
  }
  return [...map.values()].sort((a, b) => a.key.localeCompare(b.key));
}

/** CSV cell: quotes when needed, and a leading = + - @ is neutralised so a product name cannot run as a formula. */
export function csvCell(v: string | number | null): string {
  if (v === null) return '';
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/** Excel-friendly CSV: UTF-8 BOM + CRLF. Sections are written one after another with a blank line between. */
export function sectionsToCsv(sections: (string | number | null)[][][]): string {
  const body = sections
    .map((rows) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n'))
    .join('\r\n\r\n');
  return '﻿' + body + '\r\n';
}
