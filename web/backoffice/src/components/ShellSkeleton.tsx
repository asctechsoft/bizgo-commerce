'use client';

import Image from 'next/image';
import { useEffect, useState } from 'react';
import { Loader } from '@bizgo/ui-web';

export const COLLAPSE_KEY = 'bizgo-admin-nav-collapsed';

/**
 * What the admin screens show while the session loads: the same sidebar and top-bar frame as the real shell, with
 * the loader centred in the content area. No menu, search or account yet: those need the session.
 */
export function ShellSkeleton({ label, brandSub }: { label: string; brandSub: string }) {
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(COLLAPSE_KEY) === '1');
    } catch {
      /* stay expanded */
    }
  }, []);

  return (
    <div
      className={`min-h-screen md:grid ${collapsed ? 'md:grid-cols-[76px_1fr]' : 'md:grid-cols-[256px_1fr]'}`}
    >
      <aside className="hidden bg-green-deep text-white md:block md:h-screen md:border-r md:border-line">
        <div className="flex flex-col items-center justify-center mb-3 gap-1.5 border-b border-[#ffffff26] px-4 pb-2.5 pt-4 text-center">
          <Image
            src={collapsed ? '/brand/icon-light.png' : '/brand/logo-light.png'}
            alt=""
            aria-hidden="true"
            width={collapsed ? 192 : 800}
            height={collapsed ? 192 : 276}
            priority
            className={collapsed ? 'h-11 w-11' : 'h-11 w-auto'}
          />
          {collapsed ? null : (
            <p className="m-0 text-[11px] font-bold uppercase tracking-[0.8px] text-[#bfe3c9]">
              {brandSub}
            </p>
          )}
        </div>
      </aside>
      <div className="min-w-0">
        <div
          className="min-h-[72px] border-b border-line bg-surface shadow-card"
          aria-hidden="true"
        />
        <div className="flex min-h-[calc(100vh-72px)] items-center justify-center p-4 sm:p-6">
          <Loader variant="inline" size="lg" label={label} />
        </div>
      </div>
    </div>
  );
}
