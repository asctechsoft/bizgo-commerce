/** Marks the element the cart icon animation lands on (header cart, phone bottom bar). */
export const CART_TARGET_ATTR = 'data-cart-target';

const ICON = '/load/img_load.png';
const START = 44;
const END = 16;
const DURATION = 850;

function visibleTarget(): HTMLElement | null {
  const nodes = document.querySelectorAll<HTMLElement>(`[${CART_TARGET_ATTR}]`);
  for (const el of nodes) {
    const r = el.getBoundingClientRect();
    const onScreen =
      r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight && r.right > 0;
    if (onScreen) return el;
  }
  return null;
}

function bump(el: HTMLElement) {
  el.animate(
    [
      { transform: 'scale(1)' },
      { transform: 'scale(1.35)', offset: 0.4 },
      { transform: 'scale(0.95)', offset: 0.7 },
      { transform: 'scale(1)' },
    ],
    { duration: 420, easing: 'ease-out' },
  );
}

/**
 * Flies the small BizGo loading icon from `from` (the button the customer pressed) into the visible cart icon, then
 * makes the cart icon bounce. Purely decorative: it never throws, does nothing without a visible target or when the
 * customer asked for reduced motion, and is called only after the API accepted the item.
 */
export function flyToCart(from: HTMLElement): void {
  try {
    if (typeof window === 'undefined') return;
    const target = visibleTarget();
    if (!target) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      bump(target);
      return;
    }
    const a = from.getBoundingClientRect();
    const b = target.getBoundingClientRect();
    const x0 = a.left + a.width / 2 - START / 2;
    const y0 = a.top + a.height / 2 - START / 2;
    const dx = b.left + b.width / 2 - END / 2 - x0 - (START - END) / 2;
    const dy = b.top + b.height / 2 - END / 2 - y0 - (START - END) / 2;

    // Two layers: the outer one moves horizontally at constant speed, the inner one vertically with an ease, which
    // makes a curved path without any path maths.
    const outer = document.createElement('div');
    const inner = document.createElement('div');
    const img = document.createElement('img');
    Object.assign(outer.style, {
      position: 'fixed',
      left: `${x0}px`,
      top: `${y0}px`,
      width: `${START}px`,
      height: `${START}px`,
      pointerEvents: 'none',
      zIndex: '2147483000',
    });
    inner.style.cssText = 'width:100%;height:100%;';
    img.src = ICON;
    img.alt = '';
    img.setAttribute('aria-hidden', 'true');
    img.style.cssText =
      'width:100%;height:100%;object-fit:contain;filter:drop-shadow(0 4px 8px rgba(0,0,0,.25));';
    inner.appendChild(img);
    outer.appendChild(inner);
    document.body.appendChild(outer);

    const opts = { duration: DURATION, fill: 'forwards' as const };
    outer.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${dx}px)` }], {
      ...opts,
      easing: 'cubic-bezier(0.4, 0, 0.9, 0.6)',
    });
    const lift = Math.min(90, Math.abs(dy) * 0.4 + 30);
    inner.animate(
      [
        { transform: 'translateY(0) scale(1) rotate(0deg)', opacity: 1 },
        { transform: `translateY(${-lift}px) scale(0.85) rotate(120deg)`, opacity: 1, offset: 0.3 },
        {
          transform: `translateY(${dy}px) scale(${END / START}) rotate(360deg)`,
          opacity: 0.85,
        },
      ],
      { ...opts, easing: 'cubic-bezier(0.5, 0, 0.75, 1)' },
    ).onfinish = () => {
      outer.remove();
      bump(target);
    };
  } catch {
    /* decorative only */
  }
}
