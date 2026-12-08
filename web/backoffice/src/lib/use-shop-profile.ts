'use client';

import { useEffect, useState } from 'react';
import type { StoreProfile } from '@bizgo/contracts';
import { useBackoffice } from '@/components/AuthGate';

/**
 * Shop profile for document headers. The endpoint is OWNER-only (settings:write); for other staff the
 * request is refused and this stays null, so callers fall back to the plain brand name.
 */
export function useShopProfile(): StoreProfile | null {
  const { api } = useBackoffice();
  const [shop, setShop] = useState<StoreProfile | null>(null);
  useEffect(() => {
    let live = true;
    api.admin.settings.store.get().then(
      (s) => live && setShop(s),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [api]);
  return shop;
}
