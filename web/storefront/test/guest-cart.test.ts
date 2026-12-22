import { beforeEach, describe, expect, it, vi } from 'vitest';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

function fakeWindow() {
  const store = new Map<string, string>();
  const events: string[] = [];
  const win = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
    dispatchEvent: (e: Event) => {
      events.push(e.type);
      return true;
    },
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  };
  vi.stubGlobal('window', win);
  return { store, events };
}

let lib: typeof import('../src/lib/guest-cart');
let env: ReturnType<typeof fakeWindow>;
beforeEach(async () => {
  vi.resetModules();
  env = fakeWindow();
  lib = await import('../src/lib/guest-cart');
});

describe('guest cart (browser-held, ADR-0032)', () => {
  it('stores only variant id + quantity — never a price, name or total', () => {
    lib.addGuestLine(A, 2);
    const raw = JSON.parse(env.store.get('bizgo.cart.v1')!) as unknown[];
    expect(raw).toEqual([{ variantId: A, quantity: 2 }]);
  });

  it('adds up repeated adds of the same variant and counts units', () => {
    lib.addGuestLine(A, 2);
    lib.addGuestLine(A, 3);
    lib.addGuestLine(B, 1);
    expect(lib.readGuestCart()).toEqual([
      { variantId: A, quantity: 5 },
      { variantId: B, quantity: 1 },
    ]);
    expect(lib.guestCount()).toBe(6);
  });

  it('announces every change so the header and cart page refresh', () => {
    lib.addGuestLine(A, 1);
    lib.setGuestLine(A, 4);
    lib.removeGuestLine(A);
    expect(env.events).toEqual([lib.CART_CHANGED, lib.CART_CHANGED, lib.CART_CHANGED]);
    expect(lib.readGuestCart()).toEqual([]);
    expect(env.store.has('bizgo.cart.v1')).toBe(false);
  });

  it('ignores tampered storage: bad ids, non-integer or non-positive quantities, junk', () => {
    env.store.set(
      'bizgo.cart.v1',
      JSON.stringify([
        { variantId: 'not-a-uuid', quantity: 1 },
        { variantId: A, quantity: 0 },
        { variantId: A, quantity: 1.5 },
        { variantId: A, quantity: '3' },
        { variantId: B, quantity: 2 },
        null,
        'x',
      ]),
    );
    expect(lib.readGuestCart()).toEqual([{ variantId: B, quantity: 2 }]);
    env.store.set('bizgo.cart.v1', '{not json');
    expect(lib.readGuestCart()).toEqual([]);
  });

  it('caps quantity and number of lines', () => {
    lib.addGuestLine(A, 99_999);
    lib.addGuestLine(A, 99_999);
    expect(lib.readGuestCart()[0]!.quantity).toBe(100_000);
    for (let i = 0; i < 60; i++) {
      const id = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
      lib.addGuestLine(id, 1);
    }
    expect(lib.readGuestCart().length).toBe(50);
  });

  it('after a merge only the merged snapshot is removed; units added meanwhile stay', () => {
    lib.addGuestLine(A, 2);
    const snapshot = lib.readGuestCart();
    lib.addGuestLine(A, 1); // added while the merge request was in flight
    lib.addGuestLine(B, 4); // a new line, also not part of the snapshot
    lib.consumeGuestLines(snapshot);
    expect(lib.readGuestCart()).toEqual([
      { variantId: A, quantity: 1 },
      { variantId: B, quantity: 4 },
    ]);
  });

  it('drops lines the catalogue no longer sells', () => {
    lib.addGuestLine(A, 1);
    lib.addGuestLine(B, 1);
    lib.removeGuestLines([A]);
    expect(lib.readGuestCart()).toEqual([{ variantId: B, quantity: 1 }]);
  });

  it('reuses one merge idempotency key until it is dropped', () => {
    let n = 0;
    const make = () => `key-${++n}`;
    expect(lib.mergeKey(make)).toBe('key-1');
    expect(lib.mergeKey(make)).toBe('key-1');
    lib.dropMergeKey();
    expect(lib.mergeKey(make)).toBe('key-2');
  });
});
