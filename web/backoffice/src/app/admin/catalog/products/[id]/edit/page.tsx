'use client';

import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Button, ErrorState, Field, Skeleton, TextInput, cx } from '@bizgo/ui-web';
import { AdminShell } from '@/components/AdminShell';
import { AuthGate, useBackoffice } from '@/components/AuthGate';
import {
  Card,
  IconImage,
  IconInfo,
  IconPencil,
  StatusPill,
  Thumb,
  canEditCatalog,
  referenceCode,
} from '@/components/ProductBits';
import { ProductMediaManager } from '@/components/ProductMediaManager';
import { VariantsPanel } from '@/components/VariantsPanel';
import { useNotify } from '@/lib/use-notify';
import { useProductDetail } from '@/lib/use-product-detail';

type Tab = 'info' | 'images' | 'variants';
const TABS: Tab[] = ['info', 'images', 'variants'];
const NAME_MAX = 200;
const NOTE_MAX = 1000;

function ReadOnlyRow({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="min-w-0">
      <p className="m-0 text-[13px] font-semibold">{label}</p>
      <p className="m-0 mt-1 break-words rounded-control border border-line bg-green-soft px-3 py-2.5 text-[14px]">
        {value}
      </p>
      {hint ? <p className="m-0 mt-1 text-[12px] text-muted">{hint}</p> : null}
    </div>
  );
}

function EditScreen() {
  const t = useTranslations('products');
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const sp = useSearchParams();
  const { api, session } = useBackoffice();
  const notify = useNotify();
  const { product: p, error, reload } = useProductDetail(id, { historyLimit: 1, statsDays: 1 });

  const tabRaw = sp.get('tab');
  const tab: Tab = (TABS as string[]).includes(tabRaw ?? '') ? (tabRaw as Tab) : 'info';

  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<{ name?: string; note?: string }>({});
  const [saving, setSaving] = useState(false);

  // (re)seed the form whenever the server copy changes (first load, after save)
  useEffect(() => {
    if (!p) return;
    setName(p.displayName);
    setNote(p.displayNote);
  }, [p]);

  const dirty = !!p && (name.trim() !== p.displayName || note.trim() !== p.displayNote);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function setTab(next: Tab) {
    const q = new URLSearchParams(sp.toString());
    if (next === 'info') q.delete('tab');
    else q.set('tab', next);
    const qs = q.toString();
    router.replace(qs ? `?${qs}` : '?', { scroll: false });
  }

  async function save(e?: FormEvent) {
    e?.preventDefault();
    if (!p) return;
    const next: typeof errors = {};
    const n = name.trim();
    if (n.length < 2) next.name = t('errNameShort');
    else if (n.length > NAME_MAX) next.name = t('errNameLong', { max: NAME_MAX });
    if (note.trim().length > NOTE_MAX) next.note = t('errNoteLong', { max: NOTE_MAX });
    setErrors(next);
    if (next.name || next.note) return notify.invalid();
    setSaving(true);
    try {
      await api.admin.updateProduct(p.id, {
        ...(n !== p.displayName ? { displayName: n } : {}),
        ...(note.trim() !== p.displayNote ? { displayNote: note.trim() } : {}),
      });
      notify.ok('productSaved');
      reload();
    } catch (err) {
      notify.fail(err);
    } finally {
      setSaving(false);
    }
  }

  const tabLabel: Record<Tab, string> = {
    info: t('editTabInfo'),
    images: t('editTabImages'),
    variants: t('editTabVariants'),
  };

  if (!canEditCatalog(session)) {
    return (
      <AdminShell>
        <ErrorState
          title={t('noEditTitle')}
          description={t('noEditText')}
          action={
            <Link
              href={`/admin/catalog/products/${id}`}
              className="inline-flex min-h-tap items-center rounded-control border border-green px-4 text-[13px] font-bold text-green"
            >
              {t('backToDetail')}
            </Link>
          }
        />
      </AdminShell>
    );
  }

  return (
    <AdminShell>
      <nav aria-label={t('breadcrumb')} className="text-[13px] text-muted">
        <ol className="m-0 flex flex-wrap items-center gap-2 p-0">
          <li className="list-none">
            <Link href="/admin/catalog/products" className="hover:text-green">
              {t('title')}
            </Link>
          </li>
          <li aria-hidden="true" className="list-none">
            ›
          </li>
          <li className="list-none">
            <Link href={`/admin/catalog/products/${id}`} className="hover:text-green">
              {t('detailTitle')}
            </Link>
          </li>
          <li aria-hidden="true" className="list-none">
            ›
          </li>
          <li aria-current="page" className="list-none font-semibold text-ink">
            {t('editCrumb')}
          </li>
        </ol>
      </nav>

      <div className="admin-head mt-2 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="m-0 flex items-center gap-3 text-[30px] font-extrabold leading-tight max-sm:text-[24px]">
            <IconPencil className="h-7 w-7 shrink-0 text-green" />
            {t('editTitle')}
          </h1>
          <p className="m-0 mt-1 text-[14px] text-muted">{t('editSubtitle')}</p>
        </div>
        <div className="flex gap-2">
          <Link
            href={`/admin/catalog/products/${id}`}
            className="inline-flex min-h-tap items-center justify-center rounded-control border border-green bg-surface px-5 py-2 text-[13px] font-bold text-green hover:bg-green-mint"
          >
            {dirty ? t('cancel') : t('backToDetail')}
          </Link>
          {tab === 'info' ? (
            <Button loading={saving} disabled={!dirty} onClick={() => void save()}>
              {t('save')}
            </Button>
          ) : null}
        </div>
      </div>

      <div
        role="tablist"
        aria-label={t('editTitle')}
        className="mt-4 flex gap-1 overflow-x-auto rounded-card border border-line bg-surface p-1.5 shadow-card"
      >
        {TABS.map((x) => (
          <button
            key={x}
            id={`et-${x}`}
            role="tab"
            type="button"
            aria-selected={tab === x}
            aria-controls={`ep-${x}`}
            onClick={() => setTab(x)}
            className={cx(
              'min-h-tap whitespace-nowrap rounded-control px-4 text-[14px] font-bold',
              tab === x ? 'bg-green text-white' : 'text-ink hover:bg-green-soft',
            )}
          >
            {tabLabel[x]}
          </button>
        ))}
      </div>

      {error && !p ? (
        <div className="mt-4">
          <ErrorState
            title={t('loadFailed')}
            description=""
            action={<Button onClick={reload}>{t('retry')}</Button>}
          />
        </div>
      ) : !p ? (
        <Skeleton className="mt-4 h-96" />
      ) : (
        <div id={`ep-${tab}`} role="tabpanel" aria-labelledby={`et-${tab}`} className="mt-4">
          {tab === 'info' ? (
            <form
              onSubmit={save}
              noValidate
              className="grid grid-cols-1 items-start gap-4 min-[1200px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]"
            >
              <Card id="e-basic" title={t('editBasic')} icon={<IconInfo className="h-5 w-5" />}>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,160px)]">
                  <Field
                    id="e-name"
                    label={t('editName')}
                    error={errors.name}
                    hint={t('editNameHint')}
                  >
                    {(a) => (
                      <TextInput
                        {...a}
                        value={name}
                        maxLength={NAME_MAX + 20}
                        onChange={(e) => setName(e.target.value)}
                      />
                    )}
                  </Field>
                  <ReadOnlyRow label={t('editSourceIndex')} value={String(p.sourceIndex)} />
                </div>
                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <ReadOnlyRow
                    label={t('sourceName')}
                    value={p.sourceName}
                    hint={t('lockedHint')}
                  />
                  <ReadOnlyRow
                    label={t('category')}
                    value={p.category.displayName}
                    hint={t('lockedHint')}
                  />
                  <ReadOnlyRow
                    label={t('sourceUnit')}
                    value={p.sourceUnitText}
                    hint={t('lockedHint')}
                  />
                </div>
                <div className="mt-4">
                  <label htmlFor="e-note" className="mb-1 block text-[13px] font-semibold">
                    {t('displayNote')}
                  </label>
                  <textarea
                    id="e-note"
                    value={note}
                    rows={6}
                    onChange={(e) => setNote(e.target.value)}
                    aria-invalid={errors.note ? true : undefined}
                    aria-describedby="e-note-count"
                    className="w-full resize-y rounded-control border border-line bg-surface px-3 py-2.5 text-[14px] focus:border-green"
                  />
                  <div className="mt-1 flex items-start justify-between gap-3 text-[12px]">
                    <p className="m-0 text-muted">{t('editNoteHint')}</p>
                    <p
                      id="e-note-count"
                      className={cx(
                        'm-0 shrink-0',
                        note.length > NOTE_MAX ? 'font-bold text-danger' : 'text-muted',
                      )}
                    >
                      {note.length} / {NOTE_MAX}
                    </p>
                  </div>
                  {errors.note ? (
                    <p role="alert" className="m-0 mt-1 text-[12px] font-semibold text-danger">
                      {errors.note}
                    </p>
                  ) : null}
                </div>
              </Card>

              <div className="grid min-w-0 grid-cols-1 gap-4">
                <Card id="e-img" title={t('editImages')} icon={<IconImage className="h-5 w-5" />}>
                  <div className="flex items-center gap-3">
                    <Thumb media={p.media[0]} alt="" className="h-24 w-24" />
                    <div className="min-w-0">
                      <p className="m-0 text-[13px]">
                        {t('editImageCount', { n: p.media.length })}
                      </p>
                      <button
                        type="button"
                        onClick={() => setTab('images')}
                        className="mt-1 min-h-tap text-[13px] font-bold text-green underline"
                      >
                        {t('editManageImages')}
                      </button>
                    </div>
                  </div>
                </Card>
                <Card id="e-status" title={t('editStatus')} icon={<IconInfo className="h-5 w-5" />}>
                  <dl className="m-0 space-y-3 text-[13px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <dt className="text-muted">{t('status')}</dt>
                      <dd className="m-0">
                        <StatusPill status={p.status} />
                      </dd>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <dt className="text-muted">{t('code')}</dt>
                      <dd className="m-0 font-semibold">{referenceCode(p.sourceIndex)}</dd>
                    </div>
                  </dl>
                  <p className="m-0 mt-3 text-[12px] text-muted">{t('editStatusHint')}</p>
                  <Link
                    href={`/admin/catalog/products/${p.id}`}
                    className="mt-2 inline-flex min-h-tap items-center text-[13px] font-bold text-green underline"
                  >
                    {t('editStatusLink')}
                  </Link>
                </Card>
              </div>
            </form>
          ) : tab === 'images' ? (
            <Card id="e-media" title={t('editImages')} icon={<IconImage className="h-5 w-5" />}>
              <ProductMediaManager product={p} onChanged={reload} />
            </Card>
          ) : (
            <div>
              <p className="m-0 rounded-control border border-line bg-green-soft p-3 text-[13px] text-muted">
                {t('editVariantsHint')}{' '}
                <Link href="/admin/inventory" className="font-bold text-green underline">
                  {t('editInventoryLink')}
                </Link>
              </p>
              <VariantsPanel productId={p.id} productName={p.displayName} />
            </div>
          )}

          {tab === 'info' ? (
            <div className="mt-4 flex justify-end gap-2">
              <Link
                href={`/admin/catalog/products/${id}`}
                className="inline-flex min-h-tap items-center justify-center rounded-control border border-green bg-surface px-5 py-2 text-[13px] font-bold text-green hover:bg-green-mint"
              >
                {dirty ? t('cancel') : t('backToDetail')}
              </Link>
              <Button loading={saving} disabled={!dirty} onClick={() => void save()}>
                {t('save')}
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </AdminShell>
  );
}

export default function ProductEditPage() {
  return (
    <AuthGate realm="ADMIN">
      <Suspense>
        <EditScreen />
      </Suspense>
    </AuthGate>
  );
}
