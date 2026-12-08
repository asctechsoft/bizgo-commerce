'use client';

import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { useTranslations } from 'next-intl';
import type { AdminMedia, AdminProduct } from '@bizgo/contracts';
import { Button, cx } from '@bizgo/ui-web';
import { useBackoffice } from '@/components/AuthGate';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { IconPlus, IconStar, IconTrash } from '@/components/ProductBits';
import { mediaSrc } from '@/lib/media';
import { useNotify } from '@/lib/use-notify';

export const MAX_IMAGES = 8;
const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Image management for one product. Every action is saved immediately by the API (upload, order, flags,
 * delete) and audited; the parent reloads the product through `onChanged`. The server re-validates the real
 * file type and size, so the checks here only save a round trip.
 */
export function ProductMediaManager({
  product,
  onChanged,
}: {
  product: AdminProduct;
  onChanged: () => void;
}) {
  const t = useTranslations('products.media');
  const { api } = useBackoffice();
  const notify = useNotify();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [uploading, setUploading] = useState<{ name: string; state: 'sending' | 'failed' }[]>([]);
  const [drag, setDrag] = useState(false);
  const [removing, setRemoving] = useState<AdminMedia | null>(null);
  const media = product.media;
  const full = media.length >= MAX_IMAGES;

  async function run(key: string, fn: () => Promise<unknown>, done?: string) {
    setBusy(key);
    try {
      await fn();
      if (done) notify.ok(done);
      onChanged();
    } catch (e) {
      notify.fail(e);
    } finally {
      setBusy(null);
    }
  }

  async function upload(files: File[]) {
    const room = MAX_IMAGES - media.length;
    if (room <= 0) return notify.fail(new Error('full'));
    const batch = files.slice(0, room);
    let any = false;
    for (const f of batch) {
      if (!TYPES.includes(f.type)) {
        setUploading((u) => [...u, { name: f.name, state: 'failed' }]);
        continue;
      }
      if (f.size > MAX_BYTES) {
        setUploading((u) => [...u, { name: f.name, state: 'failed' }]);
        continue;
      }
      setUploading((u) => [...u, { name: f.name, state: 'sending' }]);
      try {
        await api.admin.media.add(product.id, f);
        any = true;
        setUploading((u) => u.filter((x) => x.name !== f.name));
      } catch (e) {
        setUploading((u) => u.map((x) => (x.name === f.name ? { ...x, state: 'failed' } : x)));
        notify.fail(e);
      }
    }
    if (any) {
      notify.ok('mediaAdded');
      onChanged();
    }
  }

  function onPick(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length) void upload(files);
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDrag(false);
    if (full) return;
    const files = Array.from(e.dataTransfer.files);
    if (files.length) void upload(files);
  }

  function move(i: number, to: number) {
    if (to < 0 || to >= media.length) return;
    const ids = media.map((m) => m.id);
    const [x] = ids.splice(i, 1);
    ids.splice(to, 0, x as string);
    void run(`order-${i}`, () => api.admin.media.reorder(product.id, ids), 'mediaOrdered');
  }

  const failed = uploading.filter((u) => u.state === 'failed');

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 text-[13px] text-muted">{t('hint', { max: MAX_IMAGES })}</p>
        <p className="m-0 text-[13px] font-bold" aria-live="polite">
          {t('count', { n: media.length, max: MAX_IMAGES })}
        </p>
      </div>

      <ul className="m-0 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2 min-[1200px]:grid-cols-3">
        {media.map((m, i) => (
          <li
            key={m.id}
            className={cx(
              'min-w-0 rounded-card border bg-surface p-3',
              i === 0 ? 'border-green shadow-card' : 'border-line',
            )}
          >
            <div className="relative aspect-[4/3] overflow-hidden rounded-control bg-green-soft">
              <img
                src={mediaSrc(m.url)}
                alt={t('imageAlt', { n: i + 1 })}
                className="h-full w-full object-cover"
              />
              {i === 0 ? (
                <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-green px-2.5 py-1 text-[11px] font-bold text-white">
                  <IconStar className="h-3.5 w-3.5" />
                  {t('primary')}
                </span>
              ) : null}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[12px] font-semibold">
              {m.verified ? (
                <span className="rounded-full bg-[#e3f5e8] px-2.5 py-1 text-green">
                  {t('verified')}
                </span>
              ) : m.isIllustrative ? (
                <span className="rounded-full bg-[#fff1e6] px-2.5 py-1 text-orange-deep">
                  {t('illustrative')}
                </span>
              ) : (
                <span className="rounded-full bg-[#eef1ef] px-2.5 py-1 text-muted">
                  {t('unverified')}
                </span>
              )}
            </div>

            <fieldset className="m-0 mt-2 min-w-0 border-0 p-0">
              <legend className="sr-only">{t('flags', { n: i + 1 })}</legend>
              <label className="flex min-h-tap cursor-pointer items-center gap-2 text-[13px]">
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-[#176a3a]"
                  checked={m.isIllustrative}
                  disabled={busy !== null}
                  onChange={(e) =>
                    void run(
                      `ill-${m.id}`,
                      () =>
                        api.admin.media.update(product.id, m.id, {
                          isIllustrative: e.target.checked,
                        }),
                      'mediaUpdated',
                    )
                  }
                />
                {t('flagIllustrative')}
              </label>
              <label className="flex min-h-tap cursor-pointer items-center gap-2 text-[13px]">
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-[#176a3a]"
                  checked={m.verified}
                  disabled={busy !== null || m.isIllustrative}
                  onChange={(e) =>
                    void run(
                      `ver-${m.id}`,
                      () =>
                        api.admin.media.update(product.id, m.id, {
                          verified: e.target.checked,
                          // verifying means "this is a real photo": clear the illustration label first
                          ...(e.target.checked ? { isIllustrative: false } : {}),
                        }),
                      'mediaUpdated',
                    )
                  }
                />
                {t('flagVerified')}
              </label>
            </fieldset>

            <div className="mt-2 flex flex-wrap gap-1.5">
              {i > 0 ? (
                <Button
                  variant="ghost"
                  className="!min-h-tap !px-3"
                  disabled={busy !== null}
                  onClick={() => move(i, 0)}
                >
                  {t('makePrimary')}
                </Button>
              ) : null}
              <Button
                variant="ghost"
                className="!min-h-tap !px-3"
                disabled={busy !== null || i === 0}
                aria-label={t('moveEarlier', { n: i + 1 })}
                onClick={() => move(i, i - 1)}
              >
                ←
              </Button>
              <Button
                variant="ghost"
                className="!min-h-tap !px-3"
                disabled={busy !== null || i === media.length - 1}
                aria-label={t('moveLater', { n: i + 1 })}
                onClick={() => move(i, i + 1)}
              >
                →
              </Button>
              <Button
                variant="secondary"
                className="ml-auto !min-h-tap !border-danger !px-3 !text-danger hover:!bg-[#fdecea]"
                disabled={busy !== null}
                aria-label={t('remove', { n: i + 1 })}
                onClick={() => setRemoving(m)}
              >
                <IconTrash className="h-4 w-4" />
              </Button>
            </div>
          </li>
        ))}

        <li className="min-w-0">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!full) setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={onDrop}
            className={cx(
              'flex aspect-[4/3] min-h-[160px] flex-col items-center justify-center rounded-card border-2 border-dashed p-4 text-center',
              drag ? 'border-green bg-green-mint' : 'border-[#c9d9cd] bg-green-soft',
              full && 'opacity-60',
            )}
          >
            <IconPlus className="h-8 w-8 text-green" />
            <input
              ref={input}
              type="file"
              accept={TYPES.join(',')}
              multiple
              hidden
              onChange={onPick}
              aria-label={t('add')}
            />
            <Button
              variant="secondary"
              className="mt-2"
              disabled={full || uploading.some((u) => u.state === 'sending')}
              onClick={() => input.current?.click()}
            >
              {t('add')}
            </Button>
            <p className="m-0 mt-2 text-[12px] text-muted">
              {full ? t('full', { max: MAX_IMAGES }) : t('dropHint')}
            </p>
          </div>
        </li>
      </ul>

      {uploading.length > 0 ? (
        <ul className="m-0 mt-3 list-none space-y-1 p-0 text-[13px]" aria-live="polite">
          {uploading.map((u) => (
            <li key={u.name} className={u.state === 'failed' ? 'text-danger' : 'text-muted'}>
              {u.state === 'sending'
                ? t('uploading', { name: u.name })
                : t('uploadFailed', { name: u.name })}
            </li>
          ))}
          {failed.length > 0 ? (
            <li>
              <button
                type="button"
                onClick={() => setUploading([])}
                className="min-h-tap text-[13px] font-bold text-green underline"
              >
                {t('dismiss')}
              </button>
            </li>
          ) : null}
        </ul>
      ) : null}

      <p className="m-0 mt-4 rounded-control border border-line bg-green-soft p-3 text-[12px] text-muted">
        {t('truthNote')}
      </p>

      {removing ? (
        <ConfirmDialog
          title={t('removeTitle')}
          confirmLabel={t('removeConfirm')}
          cancelLabel={t('cancel')}
          tone="orange"
          busy={busy !== null}
          onCancel={() => setRemoving(null)}
          onConfirm={() =>
            void run(
              `rm-${removing.id}`,
              async () => {
                await api.admin.media.remove(product.id, removing.id);
                setRemoving(null);
              },
              'mediaRemoved',
            )
          }
        >
          <p className="m-0">{t('removeText')}</p>
        </ConfirmDialog>
      ) : null}
    </div>
  );
}
