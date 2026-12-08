'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { AdminOrderDetail } from '@bizgo/contracts';
import { Button, Skeleton } from '@bizgo/ui-web';
import { ActionError } from '@/components/ActionError';
import { AdminShell } from '@/components/AdminShell';
import { AuthGate, useBackoffice } from '@/components/AuthGate';
import { InvoicePrint, useInvoice } from '@/components/InvoicePrint';
import { InvoiceSheet } from '@/components/InvoiceSheet';
import { IconPrinter } from '@/components/OrderBits';

function Sheet({ order }: { order: AdminOrderDetail }) {
  const { inv, payLabel, payStatusLabel } = useInvoice(order);
  return <InvoiceSheet inv={inv} payLabel={payLabel} payStatusLabel={payStatusLabel} />;
}

function InvoiceView() {
  const t = useTranslations('orders');
  const { id } = useParams<{ id: string }>();
  const { api } = useBackoffice();
  const [o, setO] = useState<AdminOrderDetail | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let live = true;
    api.admin.orders.get(id).then(
      (d) => live && setO(d),
      (e) => live && setError(e),
    );
    return () => {
      live = false;
    };
  }, [api, id]);

  return (
    <AdminShell>
      <div className="mx-auto max-w-[900px]">
        <div className="mb-4 flex flex-wrap items-center gap-3" data-no-print>
          <Link
            href={`/admin/orders/${id}`}
            aria-label={t('invoice.back')}
            className="flex h-11 w-11 items-center justify-center rounded-control border border-line bg-surface text-ink hover:bg-green-mint"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M19 12H5M11 6l-6 6 6 6" />
            </svg>
          </Link>
          <h1 className="m-0 text-[24px] font-extrabold max-sm:text-[20px]">
            {t('invoice.viewTitle')}
          </h1>
          <span className="ml-auto">
            <Button onClick={() => window.print()} disabled={!o}>
              <IconPrinter className="h-4 w-4" />
              {t('invoice.printBtn')}
            </Button>
          </span>
        </div>
        {error ? (
          <ActionError error={error} onRetry={() => window.location.reload()} />
        ) : !o ? (
          <Skeleton className="h-[640px]" />
        ) : (
          <>
            <div className="overflow-x-auto rounded-card shadow-card" data-no-print>
              <div className="min-w-[720px]">
                <Sheet order={o} />
              </div>
            </div>
            <InvoicePrint order={o} />
          </>
        )}
      </div>
    </AdminShell>
  );
}

export default function OrderInvoicePage() {
  return (
    <AuthGate realm="ADMIN">
      <InvoiceView />
    </AuthGate>
  );
}
