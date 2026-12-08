import { describe, expect, it } from 'vitest';
import {
  bucketSeries,
  csvCell,
  currentPeriod,
  fullRange,
  isFuture,
  queryRange,
  sectionsToCsv,
  shiftPeriod,
} from '../src/lib/report-period';

const day = (date: string, orders: number, revenueVnd: number, costVnd: number | null = null) => ({
  date,
  orders,
  revenueVnd,
  costVnd,
  profitVnd: costVnd === null ? null : revenueVnd - costVnd,
  marginPct: null,
});

describe('report periods', () => {
  it('computes full calendar ranges incl. leap February', () => {
    expect(fullRange({ kind: 'month', year: 2028, index: 2 })).toEqual({
      from: '2028-02-01',
      to: '2028-02-29',
    });
    expect(fullRange({ kind: 'quarter', year: 2026, index: 4 })).toEqual({
      from: '2026-10-01',
      to: '2026-12-31',
    });
    expect(fullRange({ kind: 'year', year: 2026, index: 1 })).toEqual({
      from: '2026-01-01',
      to: '2026-12-31',
    });
  });
  it('stops a running period at today and flags future ones', () => {
    const p = currentPeriod('month', '2026-12-08');
    expect(queryRange(p, '2026-12-08')).toEqual({ from: '2026-12-01', to: '2026-12-08' });
    expect(isFuture(shiftPeriod(p, 1), '2026-12-08')).toBe(true);
    expect(isFuture(p, '2026-12-08')).toBe(false);
  });
  it('shifts across year boundaries', () => {
    expect(shiftPeriod({ kind: 'month', year: 2026, index: 1 }, -1)).toEqual({
      kind: 'month',
      year: 2025,
      index: 12,
    });
    expect(shiftPeriod({ kind: 'quarter', year: 2026, index: 4 }, 1)).toEqual({
      kind: 'quarter',
      year: 2027,
      index: 1,
    });
  });
  it('rolls days up into months for year/quarter, keeps days for a month', () => {
    const s = [day('2026-10-30', 1, 100, 60), day('2026-10-31', 2, 200), day('2026-11-01', 1, 50)];
    const m = bucketSeries(s, 'quarter');
    expect(m.map((r) => [r.key, r.orders, r.revenueVnd, r.costVnd, r.profitVnd])).toEqual([
      ['2026-10', 3, 300, 60, 40],
      ['2026-11', 1, 50, null, null],
    ]);
    expect(bucketSeries(s, 'month')).toHaveLength(3);
  });
  it('keeps revenue totals exact when bucketing', () => {
    const s = Array.from({ length: 90 }, (_, i) =>
      day(`2026-0${1 + Math.floor(i / 30)}-${String((i % 30) + 1).padStart(2, '0')}`, 1, 1000 + i),
    );
    const sum = (a: { revenueVnd: number }[]) => a.reduce((x, r) => x + r.revenueVnd, 0);
    expect(sum(bucketSeries(s, 'year'))).toBe(sum(s));
  });
});

describe('csv', () => {
  it('quotes separators and neutralises formulas', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('he said "x"')).toBe('"he said ""x"""');
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell(null)).toBe('');
  });
  it('writes BOM, CRLF and a blank line between sections', () => {
    expect(sectionsToCsv([[['a', 1]], [['b', 2]]])).toBe('﻿a,1\r\n\r\nb,2\r\n');
  });
});
