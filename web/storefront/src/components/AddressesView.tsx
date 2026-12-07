'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button, EmptyState, Loader } from '@bizgo/ui-web';
import type { Address } from '@bizgo/contracts';
import { browserApi } from '@/lib/api';
import { mapsAvailable } from '@/lib/maps';
import { useLoad } from '@/lib/use-load';
import { useNotify } from '@/lib/use-notify';
import { AddressForm } from './AddressForm';
import type { PickedPlace } from './AddressMapPicker';
import { ApiErrorBox } from './ApiErrorBox';

// MapLibre is ~1 MB: only customers who reach this screen with a configured key download it.
const AddressMapPicker = dynamic(
  () => import('./AddressMapPicker').then((m) => m.AddressMapPicker),
  {
    ssr: false,
    loading: () => <Loader />,
  },
);

/** "128 Nguyễn Trãi, Royal City…, Phường X, Quận Y, Hà Nội" */
export function addressLine(a: Address): string {
  return [a.detail, a.building, a.ward, a.district, a.province].filter(Boolean).join(', ');
}

type IconName = 'pin' | 'phone' | 'home' | 'copy';
const ICON_PATH: Record<IconName, string> = {
  pin: 'M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21Zm0-8.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  phone:
    'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z',
  home: 'M4 11 12 4l8 7v9h-5v-6H9v6H4v-9Z',
  copy: 'M9 9h10v11H9V9Zm-4 6V4h10',
};

function Icon({ name, className = 'h-4 w-4' }: { name: IconName; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d={ICON_PATH[name]} />
    </svg>
  );
}

function AddressCard({
  a,
  busy,
  onDefault,
  onEdit,
  onRemove,
}: {
  a: Address;
  busy: boolean;
  onDefault: () => void;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const t = useTranslations('address');
  const [confirm, setConfirm] = useState(false);
  return (
    <li
      className={`rounded-card border bg-white p-3 text-[13px] ${a.isDefault ? 'border-[#9fceb0]' : 'border-line'}`}
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-green">
              <Icon name="pin" className="h-5 w-5" />
            </span>
            <strong className="text-[14px]">{a.label || a.receiverName}</strong>
            {a.isDefault ? (
              <span className="rounded-full bg-green-mint px-2.5 py-0.5 text-[11px] font-bold text-green">
                {t('isDefault')}
              </span>
            ) : null}
          </div>
          <p className="m-0 mt-2 flex items-center gap-2 text-muted">
            <Icon name="phone" />
            <span>
              {a.label ? `${a.receiverName} · ` : ''}
              {a.phone}
            </span>
          </p>
          <p className="m-0 mt-1.5 flex items-start gap-2">
            <span className="mt-0.5 text-muted">
              <Icon name="home" />
            </span>
            <span className="min-w-0 break-words">{addressLine(a)}</span>
          </p>
          {a.deliveryNote ? (
            <p className="m-0 mt-1 pl-6 text-[12px] text-muted">“{a.deliveryNote}”</p>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-col gap-1.5">
          {!a.isDefault ? (
            <Button variant="secondary" loading={busy} onClick={onDefault}>
              {t('choose')}
            </Button>
          ) : null}
          <Button variant="secondary" onClick={onEdit}>
            ✎ {t('edit')}
          </Button>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap justify-end gap-2">
        {confirm ? (
          <>
            <Button variant="orange" loading={busy} onClick={onRemove}>
              {t('confirmDelete')}
            </Button>
            <Button variant="ghost" onClick={() => setConfirm(false)}>
              {t('keep')}
            </Button>
          </>
        ) : (
          <Button variant="ghost" onClick={() => setConfirm(true)}>
            {t('delete')}
          </Button>
        )}
      </div>
    </li>
  );
}

export function AddressesView() {
  const t = useTranslations('address');
  const list = useLoad(() => browserApi().addresses.list());
  const notify = useNotify();
  const [error, setError] = useState<unknown>(null);
  const [editing, setEditing] = useState<Address | null>(null);
  const [prefill, setPrefill] = useState<PickedPlace | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function act(id: string, fn: () => Promise<unknown>, ok: string) {
    setError(null);
    setBusyId(id);
    try {
      await fn();
      if (editing?.id === id && ok === 'addressRemoved') setEditing(null);
      list.reload();
      notify.ok(ok);
    } catch (e) {
      setError(e);
      notify.fail(e);
    } finally {
      setBusyId(null);
    }
  }

  if (list.loading && !list.data) return <Loader />;
  if (list.error) return <ApiErrorBox error={list.error} next="/tai-khoan/dia-chi" />;
  const items = list.data ?? [];
  const current = items.find((a) => a.isDefault) ?? null;

  const saved = (
    <section aria-labelledby="saved-h" className="mt-5">
      <h3 id="saved-h" className="m-0 mb-3 text-[16px] font-extrabold">
        {t('savedTitle')}
      </h3>
      {error ? <ApiErrorBox error={error} /> : null}
      {items.length === 0 ? (
        <EmptyState title={t('empty')} />
      ) : (
        <ul className="m-0 grid list-none gap-3 p-0 xl:grid-cols-2">
          {items.map((a) => (
            <AddressCard
              key={a.id}
              a={a}
              busy={busyId === a.id}
              onDefault={() =>
                act(
                  a.id,
                  () => browserApi().addresses.update(a.id, { isDefault: true }),
                  'addressDefault',
                )
              }
              onEdit={() => {
                setEditing(a);
                document.getElementById('addr-receiverName')?.focus();
              }}
              onRemove={() =>
                act(a.id, () => browserApi().addresses.remove(a.id), 'addressRemoved')
              }
            />
          ))}
        </ul>
      )}
    </section>
  );

  const form = (
    <AddressForm
      address={editing}
      prefill={prefill}
      onSaved={() => {
        list.reload();
        notify.ok(editing ? 'addressUpdated' : 'addressAdded');
        setEditing(null);
        setPrefill(null);
      }}
      {...(editing ? { onCancel: () => setEditing(null) } : {})}
    />
  );

  return (
    <div className="mt-4">
      {current ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] bg-gradient-to-r from-[#e7f5e8] to-[#f6fbf3] px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="text-green">
              <Icon name="pin" className="h-8 w-8" />
            </span>
            <div className="min-w-0">
              <div className="text-[12px] font-bold text-ink">{t('currentTitle')}</div>
              <p className="m-0 mt-0.5 break-words text-[14px] font-bold">{addressLine(current)}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {mapsAvailable ? (
              <Button
                variant="secondary"
                onClick={() => {
                  const q = document.getElementById('map-q');
                  q?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  q?.focus();
                }}
              >
                <Icon name="pin" className="mr-1.5 inline h-4 w-4" />
                {t('changePosition')}
              </Button>
            ) : null}
            <Button
              variant="secondary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(addressLine(current));
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1500);
                } catch {
                  /* clipboard unavailable: ignore */
                }
              }}
            >
              <Icon name="copy" className="mr-1.5 inline h-4 w-4" />
              {copied ? t('copied') : t('copy')}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="mt-4 grid items-start gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          {mapsAvailable ? (
            <AddressMapPicker
              key={editing?.id ?? 'new'}
              pin={
                editing?.latitude != null && editing.longitude != null
                  ? { lat: editing.latitude, lng: editing.longitude }
                  : null
              }
              onUse={setPrefill}
            />
          ) : null}
          {saved}
        </div>
        {form}
      </div>
    </div>
  );
}
