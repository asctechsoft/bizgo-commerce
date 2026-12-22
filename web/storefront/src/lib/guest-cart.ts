import type { CartLine } from '@bizgo/contracts';

/**
 * Guest cart (ADR-0032): signed-out visitors keep `{variantId, quantity}` in localStorage so the cart
 * survives reloads and tabs. It holds NO prices, names or totals — the API prices and stock-checks the
 * lines for display (`cart.preview`) and again at quote/order time. After sign-in the lines are folded
 * into the server cart (`mergeGuestCart` in cart-store).
 */

export const CART_CHANGED = 'bizgo:cart-changed';

const KEY = 'bizgo.cart.v1';
const MAX_LINES = 50;
const MAX_QTY = 100_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Used only when localStorage is unavailable (private mode, blocked storage): keeps the tab working.
let memory: CartLine[] = [];

function sane(input: unknown): CartLine[] {
  if (!Array.isArray(input)) return [];
  const out = new Map<string, number>();
  for (const l of input) {
    if (!l || typeof l !== 'object') continue;
    const { variantId, quantity } = l as Partial<CartLine>;
    if (typeof variantId !== 'string' || !UUID.test(variantId)) continue;
    if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 1) continue;
    out.set(variantId, Math.min(MAX_QTY, (out.get(variantId) ?? 0) + quantity));
    if (out.size >= MAX_LINES) break;
  }
  return [...out].map(([variantId, quantity]) => ({ variantId, quantity }));
}

export function readGuestCart(): CartLine[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? sane(JSON.parse(raw)) : [];
  } catch {
    return memory;
  }
}

function write(lines: CartLine[]) {
  const clean = sane(lines);
  memory = clean;
  try {
    if (clean.length === 0) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, JSON.stringify(clean));
  } catch {
    /* storage blocked: the in-memory copy still serves this tab */
  }
  window.dispatchEvent(new Event(CART_CHANGED));
}

export function guestCount(): number {
  return readGuestCart().reduce((s, l) => s + l.quantity, 0);
}

export function addGuestLine(variantId: string, quantity: number) {
  const lines = readGuestCart();
  const at = lines.findIndex((l) => l.variantId === variantId);
  if (at >= 0)
    lines[at] = { variantId, quantity: Math.min(MAX_QTY, lines[at]!.quantity + quantity) };
  else if (lines.length < MAX_LINES) lines.push({ variantId, quantity });
  write(lines);
}

export function setGuestLine(variantId: string, quantity: number) {
  write(readGuestCart().map((l) => (l.variantId === variantId ? { variantId, quantity } : l)));
}

export function removeGuestLine(variantId: string) {
  write(readGuestCart().filter((l) => l.variantId !== variantId));
}

export function removeGuestLines(variantIds: string[]) {
  if (variantIds.length === 0) return;
  write(readGuestCart().filter((l) => !variantIds.includes(l.variantId)));
}

/**
 * Remove what a merge already moved to the server. Quantity added to the guest cart while the merge was
 * in flight stays (only the merged snapshot is subtracted).
 */
export function consumeGuestLines(snapshot: CartLine[]) {
  const sent = new Map(snapshot.map((l) => [l.variantId, l.quantity]));
  write(
    readGuestCart()
      .map((l) => ({ variantId: l.variantId, quantity: l.quantity - (sent.get(l.variantId) ?? 0) }))
      .filter((l) => l.quantity > 0),
  );
}

// One idempotency key per merge attempt, shared by tabs, so a replay cannot double the quantities.
const MERGE_KEY = 'bizgo.cart.mergeKey';

export function mergeKey(create: () => string): string {
  try {
    const k = window.localStorage.getItem(MERGE_KEY);
    if (k) return k;
    const fresh = create();
    window.localStorage.setItem(MERGE_KEY, fresh);
    return fresh;
  } catch {
    return create();
  }
}

export function dropMergeKey() {
  try {
    window.localStorage.removeItem(MERGE_KEY);
  } catch {
    /* ignore */
  }
}

/** Mirror guest-cart changes made in another tab to this tab's header/cart views. */
export function watchOtherTabs(): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY || e.key === null) window.dispatchEvent(new Event(CART_CHANGED));
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}
