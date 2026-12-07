import { describe, expect, it } from 'vitest';
import { fold, loadDivisions, matchName, parsePlace } from '@/lib/vn-divisions';

describe('fold', () => {
  it('drops accents, case and the administrative prefix', () => {
    expect(fold('Phường Thanh Xuân Trung')).toBe('thanh xuan trung');
    expect(fold('Thành phố Hà Nội')).toBe('ha noi');
    expect(fold('Đà Nẵng')).toBe('da nang');
    expect(fold('  Quận   1 ')).toBe('1');
  });

  it('does not strip a prefix that is part of a longer word', () => {
    expect(fold('Xuân Đỉnh')).toBe('xuan dinh');
    expect(fold('Tỉnh Lộ 8')).toBe('lo 8');
  });
});

describe('divisions dataset', () => {
  it('loads 63 provinces with districts and wards', async () => {
    const tree = await loadDivisions();
    expect(tree).toHaveLength(63);
    expect(tree.reduce((n, p) => n + p.d.length, 0)).toBe(696);
    expect(tree.reduce((n, p) => n + p.d.reduce((m, d) => m + d.w.length, 0), 0)).toBe(10035);
  });

  it('stores province names without the Thành phố/Tỉnh prefix (delivery rules compare exactly)', async () => {
    const tree = await loadDivisions();
    expect(tree.map((p) => p.n)).toContain('Hà Nội');
    expect(tree.some((p) => /^(Thành phố|Tỉnh)/.test(p.n))).toBe(false);
  });
});

describe('matchName', () => {
  it('matches strings and objects ignoring accents and prefix', () => {
    expect(matchName(['Phường Nhân Chính', 'Phường Khương Mai'], 'nhan chinh')).toBe(
      'Phường Nhân Chính',
    );
    expect(matchName([{ n: 'Quận Thanh Xuân' }], 'Thanh Xuân')).toEqual({ n: 'Quận Thanh Xuân' });
  });

  it('returns undefined for empty or unknown names', () => {
    expect(matchName(['Phường A'], '')).toBeUndefined();
    expect(matchName(['Phường A'], 'Phường B')).toBeUndefined();
  });
});

describe('parsePlace', () => {
  const c = (...names: string[]) => names.map((long_name) => ({ long_name }));

  it('maps flat Goong components onto dataset names and keeps the street part', async () => {
    const tree = await loadDivisions();
    expect(
      parsePlace(c('12', 'Nguyễn Trãi', 'Thượng Đình', 'Thanh Xuân', 'Hà Nội', 'Việt Nam'), tree),
    ).toEqual({
      province: 'Hà Nội',
      district: 'Quận Thanh Xuân',
      ward: 'Phường Thượng Đình',
      detail: '12 Nguyễn Trãi',
    });
  });

  it('accepts names written with their prefix', async () => {
    const tree = await loadDivisions();
    expect(
      parsePlace(c('Phường Thượng Đình', 'Quận Thanh Xuân', 'Thành phố Hà Nội'), tree),
    ).toEqual({
      province: 'Hà Nội',
      district: 'Quận Thanh Xuân',
      ward: 'Phường Thượng Đình',
    });
  });

  it('does not mistake a numbered ward for a numbered district', async () => {
    const tree = await loadDivisions();
    const out = parsePlace(c('Phường 1', 'Hồ Chí Minh'), tree);
    expect(out.province).toBe('Hồ Chí Minh');
    expect(out.district).toBeUndefined();
  });

  it('returns only what exists in the dataset', async () => {
    const tree = await loadDivisions();
    expect(parsePlace(c('Somewhere', 'Thanh Xuân', 'Hà Nội'), tree)).toEqual({
      province: 'Hà Nội',
      district: 'Quận Thanh Xuân',
      detail: 'Somewhere',
    });
  });

  it('keeps only street text in the detail, not unmatched ward or neighbourhood-group names', async () => {
    const tree = await loadDivisions();
    expect(
      parsePlace(c('Đường Nguyễn Trãi', 'Tổ dân phố 51', 'Phường Thanh Xuân', 'Hà Nội'), tree),
    ).toEqual({ province: 'Hà Nội', detail: 'Đường Nguyễn Trãi' });
  });

  it('returns nothing for a place outside the dataset', async () => {
    const tree = await loadDivisions();
    expect(parsePlace(c('Bangkok', 'Thailand'), tree)).toEqual({});
  });
});
