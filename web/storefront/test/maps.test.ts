import { describe, expect, it } from 'vitest';
import { photonHit, type PhotonFeature } from '@/lib/maps';
import { loadDivisions, parsePlace } from '@/lib/vn-divisions';

const feature = (properties: PhotonFeature['properties']): PhotonFeature => ({
  geometry: { coordinates: [105.85, 21.02] },
  properties: { countrycode: 'VN', ...properties },
});

describe('photonHit', () => {
  it('shows a city result wide, with only the province as a component', () => {
    const hit = photonHit(feature({ type: 'city', name: 'Hà Nội', city: 'Hà Nội' }));
    expect(hit.components).toEqual([{ long_name: 'Hà Nội' }]);
    expect(hit.formatted).toBe('Hà Nội');
    expect(hit.zoom).toBe(11);
    expect(hit.lat).toBe(21.02);
    expect(hit.lng).toBe(105.85);
  });

  it('orders street parts low to high and feeds parsePlace', async () => {
    const hit = photonHit(
      feature({
        type: 'house',
        housenumber: '128',
        street: 'Nguyễn Trãi',
        district: 'Thanh Xuân',
        city: 'Hà Nội',
      }),
    );
    expect(hit.formatted).toBe('128 Nguyễn Trãi, Thanh Xuân, Hà Nội');
    expect(hit.zoom).toBe(18);
    const parsed = parsePlace(hit.components, await loadDivisions());
    expect(parsed).toEqual({
      province: 'Hà Nội',
      district: 'Quận Thanh Xuân',
      detail: '128 Nguyễn Trãi',
    });
  });

  it('finds the district from a ward when the map gives none (OSM after the 2025 reform)', async () => {
    const tree = await loadDivisions();
    const parsed = parsePlace(
      [
        { long_name: 'Vincom Center' },
        { long_name: '119 Đường Trần Duy Hưng' },
        { long_name: 'Tổ dân phố 26' },
        { long_name: 'Yên Hoà' },
        { long_name: 'Hà Nội' },
      ],
      tree,
    );
    expect(parsed).toMatchObject({
      province: 'Hà Nội',
      district: 'Quận Cầu Giấy',
      ward: 'Phường Yên Hoà',
    });
    expect(parsed.detail).toContain('119 Đường Trần Duy Hưng');
    expect(parsed.detail).not.toContain('Yên Hoà');
  });

  it('leaves district and ward empty when the ward name is shared by several districts', async () => {
    const tree = await loadDivisions();
    const parsed = parsePlace(
      [{ long_name: '5 Phố A' }, { long_name: 'Phường 1' }, { long_name: 'Hồ Chí Minh' }],
      tree,
    );
    expect(parsed.province).toBe('Hồ Chí Minh');
    expect(parsed.district).toBeUndefined();
    expect(parsed.ward).toBeUndefined();
  });

  it('keeps a landmark name only when there is no street', () => {
    const hit = photonHit(feature({ type: 'locality', name: 'Royal City', city: 'Hà Nội' }));
    expect(hit.components.map((c) => c.long_name)).toEqual(['Royal City', 'Hà Nội']);
  });
});
