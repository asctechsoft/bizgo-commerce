'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  type AdminProduct,
  type AdminVariant,
  type ProductHistoryEntry,
  type ProductSalesStats,
} from '@bizgo/contracts';
import { useBackoffice } from '@/components/AuthGate';

export interface ProductDetailData {
  product: AdminProduct | null;
  variants: AdminVariant[] | null;
  /** variantId -> current cost. null = this staff role may not see cost (hidden, not an error). */
  costs: Map<string, number> | null;
  /** null = role may not see sales figures. */
  stats: ProductSalesStats | null;
  history: ProductHistoryEntry[] | null;
  error: unknown;
  reload: () => void;
}

/**
 * Loads one product with everything the detail screens need. The product and its SKUs are required;
 * cost, sales and history are optional extras that simply stay empty when the role may not see them
 * or when they fail (the API is the real gate).
 */
export function useProductDetail(
  id: string,
  opts: { seed?: AdminProduct | undefined; historyLimit?: number; statsDays?: number } = {},
): ProductDetailData {
  const { api } = useBackoffice();
  const [product, setProduct] = useState<AdminProduct | null>(opts.seed ?? null);
  const [variants, setVariants] = useState<AdminVariant[] | null>(null);
  const [costs, setCosts] = useState<Map<string, number> | null>(null);
  const [stats, setStats] = useState<ProductSalesStats | null>(null);
  const [history, setHistory] = useState<ProductHistoryEntry[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [n, setN] = useState(0);
  const historyLimit = opts.historyLimit ?? 30;
  const statsDays = opts.statsDays ?? 7;

  useEffect(() => {
    let alive = true;
    setError(null);
    void (async () => {
      const [p, v, c, s, h] = await Promise.allSettled([
        api.admin.product(id),
        api.admin.variants.list(id),
        api.admin.productCosts(id),
        api.admin.productStats(id, statsDays),
        api.admin.productHistory(id, historyLimit),
      ]);
      if (!alive) return;
      if (p.status === 'rejected') return setError(p.reason);
      if (v.status === 'rejected') return setError(v.reason);
      setProduct(p.value);
      setVariants(v.value);
      setCosts(
        c.status === 'fulfilled' ? new Map(c.value.map((x) => [x.variantId, x.costVnd])) : null,
      );
      setStats(s.status === 'fulfilled' ? s.value : null);
      setHistory(h.status === 'fulfilled' ? h.value : []);
    })();
    return () => {
      alive = false;
    };
  }, [api, id, n, historyLimit, statsDays]);

  const reload = useCallback(() => setN((x) => x + 1), []);
  return { product, variants, costs, stats, history, error, reload };
}

/** Lowest–highest cost over SKUs that have one; null when cost is hidden or not set. */
export function costRange(
  costs: Map<string, number> | null,
  variants: AdminVariant[] | null,
): { from: number; to: number } | null {
  if (!costs || !variants) return null;
  const vals = variants.map((v) => costs.get(v.id)).filter((x): x is number => x !== undefined);
  if (vals.length === 0) return null;
  return { from: Math.min(...vals), to: Math.max(...vals) };
}
