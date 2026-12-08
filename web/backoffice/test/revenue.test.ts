import type { RevenueDay } from '@bizgo/contracts';
import {
  addDays,
  deltaPct,
  foldCategories,
  matchPreset,
  presetRange,
  rangeDays,
  rangeError,
  toCsv,
  todayVn,
} from '../src/lib/revenue';

describe('revenue helpers', () => {
  it('today is the Vietnamese calendar day, not the browser one', () => {
    // 20:00 UTC on the 6th is already 03:00 on the 7th in Vietnam
    expect(todayVn(new Date('2026-12-06T20:00:00Z'))).toBe('2026-12-07');
    expect(todayVn(new Date('2026-12-06T16:59:00Z'))).toBe('2026-12-06');
  });

  it('adds days across month and year ends', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('presets: 7 and 30 days end today, the quarter starts on its first day', () => {
    expect(presetRange('7d', '2026-12-30')).toEqual({ from: '2026-12-24', to: '2026-12-30' });
    expect(presetRange('30d', '2026-12-30')).toEqual({ from: '2026-12-01', to: '2026-12-30' });
    expect(presetRange('quarter', '2026-12-30')).toEqual({ from: '2026-10-01', to: '2026-12-30' });
    expect(presetRange('quarter', '2026-02-10')).toEqual({ from: '2026-01-01', to: '2026-02-10' });
    expect(rangeDays(presetRange('30d', '2026-12-30'))).toBe(30);
    expect(matchPreset({ from: '2026-12-24', to: '2026-12-30' }, '2026-12-30')).toBe('7d');
    expect(matchPreset({ from: '2026-12-02', to: '2026-12-30' }, '2026-12-30')).toBeNull();
  });

  it('validates a custom range', () => {
    expect(rangeError({ from: '2026-12-01', to: '2026-12-30' })).toBeNull();
    expect(rangeError({ from: '2026-12-31', to: '2026-12-01' })).toBe('order');
    expect(rangeError({ from: '', to: '2026-12-01' })).toBe('invalid');
    expect(rangeError({ from: '2024-01-01', to: '2026-01-01' })).toBe('tooLong');
  });

  it('period change: null without a previous period, one decimal otherwise', () => {
    expect(deltaPct(100, 0)).toBeNull();
    expect(deltaPct(112_800, 100_000)).toBe(12.8);
    expect(deltaPct(50, 100)).toBe(-50);
  });

  it('folds small groups into one trailing "other" row', () => {
    const items = ['a', 'b', 'c', 'd', 'e', 'f'].map((n, i) => ({
      categoryId: n,
      name: n,
      revenueVnd: (6 - i) * 10,
    }));
    const folded = foldCategories(items, 4, 'Khác');
    expect(folded.map((x) => x.name)).toEqual(['a', 'b', 'c', 'd', 'Khác']);
    expect(folded[4]).toMatchObject({ revenueVnd: 30, other: true });
    // nothing to fold -> no empty "other" row
    expect(foldCategories(items.slice(0, 3), 4, 'Khác')).toHaveLength(3);
  });

  it('CSV: BOM, header, empty cells for unknown cost, quotes escaped', () => {
    const days: RevenueDay[] = [
      {
        date: '2026-12-01',
        orders: 2,
        revenueVnd: 140_000,
        costVnd: 60_000,
        profitVnd: 30_000,
        marginPct: 33.3,
      },
      {
        date: '2026-12-02',
        orders: 0,
        revenueVnd: 0,
        costVnd: null,
        profitVnd: null,
        marginPct: null,
      },
    ];
    const csv = toCsv(days, {
      date: 'Ngày',
      revenue: 'Doanh thu',
      cost: 'Giá vốn, đ',
      profit: 'Lợi nhuận',
      margin: 'Biên (%)',
      orders: 'Số đơn',
    });
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const lines = csv.slice(1).trimEnd().split('\r\n');
    expect(lines[0]).toBe('Ngày,Doanh thu,"Giá vốn, đ",Lợi nhuận,Biên (%),Số đơn');
    expect(lines[1]).toBe('2026-12-01,140000,60000,30000,33.3,2');
    expect(lines[2]).toBe('2026-12-02,0,,,,0');
  });
});
