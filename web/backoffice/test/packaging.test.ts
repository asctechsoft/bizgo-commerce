import {
  CUSTOM,
  composeLabel,
  emptyPack,
  packError,
  suggestSku,
  toVariantFields,
  updatePack,
} from '../src/lib/packaging';

const NAME = 'Bột năng Tài Ký';

describe('packaging pick-lists', () => {
  it('composes the name from unit + size and suggests an ASCII SKU', () => {
    const p = updatePack(emptyPack(), { unit: 'Bao', amount: 'w:15' }, NAME); // 25 kg
    expect(composeLabel(p)).toBe('Bao 25 kg');
    expect(p.label).toBe('Bao 25 kg');
    expect(p.sku).toBe('BOT-NANG-TAI-KY-BAO-25KG');
    expect(suggestSku(NAME, p)).toBe(p.sku);
  });

  it('maps weights to grams and leaves volumes without a weight', () => {
    const w = updatePack(emptyPack(), { unit: 'Túi', amount: 'w:7' }, NAME); // 1 kg
    expect(toVariantFields(w)).toMatchObject({ sellableUnit: 'Túi', netWeightG: 1000 });
    const v = updatePack(emptyPack(), { unit: 'Chai', amount: 'v:3' }, NAME); // 500 ml
    expect(v.label).toBe('Chai 500 ml');
    expect(toVariantFields(v)).not.toHaveProperty('netWeightG');
  });

  it('supports a custom unit and a custom gram value', () => {
    const p = updatePack(
      emptyPack(),
      { unit: CUSTOM, unitCustom: 'Cuộn lớn', amount: 'custom', customGrams: '2500' },
      NAME,
    );
    expect(p.label).toBe('Cuộn lớn 2500 g');
    expect(toVariantFields(p)).toMatchObject({ netWeightG: 2500 });
    expect(packError({ ...p, customGrams: 'abc' })).toBe(true);
  });

  it('keeps a name or SKU the staff typed when other choices change', () => {
    let p = updatePack(emptyPack(), { unit: 'Bao', amount: 'w:15' }, NAME);
    p = { ...p, label: 'Bao đặc biệt', labelTouched: true, sku: 'MY-SKU-1', skuTouched: true };
    p = updatePack(p, { unit: 'Thùng' }, NAME);
    expect(p.label).toBe('Bao đặc biệt');
    expect(p.sku).toBe('MY-SKU-1');
  });

  it('refreshes an untouched SKU when the product name changes', () => {
    const p = updatePack(emptyPack(), { unit: 'Bao', amount: 'w:15' }, NAME);
    expect(updatePack(p, {}, 'Bột mịn').sku).toBe('BOT-MIN-BAO-25KG');
    expect(updatePack(p, {}, '').sku).toBe('');
  });

  it('validates: unit, name and a 3-64 char SKU are required', () => {
    expect(packError(emptyPack())).toBe(true);
    const ok = updatePack(emptyPack(), { unit: 'Bao', amount: 'w:15' }, NAME);
    expect(packError(ok)).toBe(false);
    expect(packError({ ...ok, sku: 'a b' })).toBe(true);
  });
});
