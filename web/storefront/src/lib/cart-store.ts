import { ApiError, NetworkError, type Cart, type CartItem } from '@bizgo/contracts';
import { browserApi } from './api';
import { newIdempotencyKey } from './format';
import {
  addGuestLine,
  consumeGuestLines,
  dropMergeKey,
  mergeKey,
  readGuestCart,
  removeGuestLine,
  removeGuestLines,
  setGuestLine,
} from './guest-cart';

/**
 * One cart API for the UI (ADR-0032): signed-in customers use the server cart, everyone else the
 * browser-held guest cart. Sign-in is only required at checkout. Prices/stock always come from the API.
 */

const SESSION_TTL_MS = 30_000;
let session: { value: boolean; at: number } | null = null;

export function markSignedIn(value: boolean) {
  session = { value, at: Date.now() };
}

export async function isSignedIn(force = false): Promise<boolean> {
  if (!force && session && Date.now() - session.at < SESSION_TTL_MS) return session.value;
  try {
    await browserApi().auth.session();
    markSignedIn(true);
  } catch (e) {
    // a network blip must not flip a signed-in customer into guest mode
    if (e instanceof NetworkError && session) return session.value;
    markSignedIn(false);
  }
  return session!.value;
}

const isUnauthorized = (e: unknown) => e instanceof ApiError && e.status === 401;

export interface MergeOutcome {
  merged: number;
  skipped: number;
}

let merging: Promise<MergeOutcome | null> | null = null;

/**
 * Fold the guest cart into the signed-in cart. Safe to call often: it does nothing for guests or an
 * empty guest cart, and tabs share one idempotency key so a replay cannot double quantities.
 */
export function mergeGuestCart(): Promise<MergeOutcome | null> {
  merging ??= (async () => {
    const lines = readGuestCart();
    if (lines.length === 0 || !(await isSignedIn())) return null;
    try {
      const r = await browserApi().cart.merge(lines, mergeKey(newIdempotencyKey));
      consumeGuestLines(lines);
      dropMergeKey();
      return { merged: r.merged, skipped: r.skipped.length };
    } catch (e) {
      if (isUnauthorized(e)) markSignedIn(false);
      // Network failure: keep lines and key so the retry is the same request. A definitive API answer
      // (validation, rate limit) drops the key so the next attempt is a fresh one.
      else if (!(e instanceof NetworkError)) dropMergeKey();
      return null;
    }
  })().finally(() => {
    merging = null;
  });
  return merging;
}

/**
 * Call right after any successful customer sign-in, BEFORE navigating: folds the guest cart in so the
 * next page (checkout quotes the server cart) already sees it.
 */
export async function afterSignIn(notify: { ok: (key: string) => void }): Promise<void> {
  markSignedIn(true);
  const r = await mergeGuestCart();
  if (r && r.merged > 0) notify.ok(r.skipped > 0 ? 'cartMergedSkipped' : 'cartMerged');
}

export async function addToCart(variantId: string, quantity: number): Promise<void> {
  if (await isSignedIn()) {
    try {
      await browserApi().cart.add(variantId, quantity);
      return;
    } catch (e) {
      if (!isUnauthorized(e)) throw e;
      markSignedIn(false); // session expired: keep the item in the guest cart instead of losing it
    }
  }
  addGuestLine(variantId, quantity);
}

export interface CartSnapshot {
  cart: Cart;
  signedIn: boolean;
}

export async function loadCart(): Promise<CartSnapshot> {
  if (await isSignedIn()) {
    await mergeGuestCart();
    try {
      return { cart: await browserApi().cart.get(), signedIn: true };
    } catch (e) {
      if (!isUnauthorized(e)) throw e;
      markSignedIn(false);
    }
  }
  const lines = readGuestCart();
  if (lines.length === 0) return { cart: { items: [], note: 'ESTIMATE_ONLY' }, signedIn: false };
  const view = await browserApi().cart.preview(lines);
  // lines the catalogue no longer sells would otherwise linger in the header count forever
  removeGuestLines(view.missingVariantIds);
  return { cart: { items: view.items, note: view.note }, signedIn: false };
}

export async function setCartQuantity(
  item: CartItem,
  quantity: number,
  signedIn: boolean,
): Promise<void> {
  if (signedIn) {
    await browserApi().cart.setQuantity(item.id, quantity);
  } else {
    setGuestLine(item.variantId, quantity);
  }
}

export async function removeCartItem(item: CartItem, signedIn: boolean): Promise<void> {
  if (signedIn) {
    await browserApi().cart.remove(item.id);
  } else {
    removeGuestLine(item.variantId);
  }
}
