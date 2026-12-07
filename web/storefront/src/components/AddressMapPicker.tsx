'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@bizgo/ui-web';
import type { Map as MapLibreMap, Marker } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  mapStyle,
  placeAt,
  resolveSuggestion,
  suggest,
  VIETNAM_CENTER,
  type PlaceHit,
  type Suggestion,
} from '@/lib/maps';

export interface PickedPlace extends PlaceHit {
  /** Bumps on every "use this position" so the form re-applies even when the same place is chosen twice. */
  nonce: number;
}

const SUGGEST_DELAY_MS = 350;
const SUGGEST_MIN_CHARS = 3;
const SUBMIT_MIN_CHARS = 2;

/**
 * Map + search box. The customer clicks the map, drags the pin or picks a suggestion, then confirms with
 * "Dùng vị trí này"; only then is the form filled (province/district/ward are matched against our own lists).
 */
export function AddressMapPicker({
  pin,
  onUse,
}: {
  /** Pin already saved on the address being edited, if any. */
  pin: { lat: number; lng: number } | null;
  onUse: (place: PickedPlace) => void;
}) {
  const t = useTranslations('address.map');
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const lib = useRef<typeof import('maplibre-gl') | null>(null);
  const nonce = useRef(0);
  /** The query the current suggestion list belongs to. */
  const hitsFor = useRef('');
  /** Text written into the box by choosing a suggestion; typing it must not trigger a new search. */
  const picked = useRef('');
  /** Bumped on every pick so a search still pending for the old text is dropped. */
  const epoch = useRef(0);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<Suggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [chosen, setChosen] = useState<PlaceHit | null>(null);

  function put(lat: number, lng: number, zoom?: number) {
    const ml = lib.current;
    const m = map.current;
    if (!ml || !m) return;
    if (!marker.current) {
      marker.current = new ml.Marker({ draggable: true }).setLngLat([lng, lat]).addTo(m);
      marker.current.on('dragend', () => {
        const at = marker.current?.getLngLat();
        if (at) void choose(at.lat, at.lng);
      });
    } else {
      marker.current.setLngLat([lng, lat]);
    }
    m.easeTo({ center: [lng, lat], zoom: zoom ?? Math.max(m.getZoom(), 16) });
  }

  async function choose(lat: number, lng: number, known?: PlaceHit) {
    put(lat, lng, known?.zoom);
    setNotice(null);
    try {
      const hit = known ?? (await placeAt(lat, lng));
      setChosen(hit ?? { formatted: '', lat, lng, components: [] });
      if (!hit) setNotice(t('noAddressHere'));
    } catch {
      setChosen({ formatted: '', lat, lng, components: [] });
      setNotice(t('lookupFailed'));
    }
  }

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const mod = await import('maplibre-gl');
        // The package is UMD: depending on the bundler the API sits on the namespace or on `default`.
        const ml = ((mod as { default?: unknown }).default ?? mod) as typeof import('maplibre-gl');
        if (!alive || !box.current) return;
        lib.current = ml;
        const start = pin ?? VIETNAM_CENTER;
        const m = new ml.Map({
          container: box.current,
          style: mapStyle(),
          center: [start.lng, start.lat],
          zoom: pin ? 17 : 5,
          attributionControl: { compact: true },
        });
        map.current = m;
        m.addControl(new ml.NavigationControl({ showCompass: false }), 'top-right');
        // A bad key or blocked style fails before the first render; later tile errors are not fatal.
        m.once('error', () => {
          if (alive && !m.loaded()) setState('failed');
        });
        m.once('load', () => {
          if (!alive) return;
          setState('ready');
          if (pin) put(pin.lat, pin.lng);
        });
        m.on('click', (e) => void choose(e.lngLat.lat, e.lngLat.lng));
      } catch {
        if (alive) setState('failed');
      }
    })();
    return () => {
      alive = false;
      marker.current = null;
      map.current?.remove();
      map.current = null;
    };
    // The map is created once; `pin` only sets its initial view.
  }, []);

  // As-you-type suggestions, debounced, one request in flight.
  useEffect(() => {
    const q = query.trim();
    if (q === picked.current) return; // the text we just wrote after a pick: do not reopen the list
    if (q.length < SUGGEST_MIN_CHARS) {
      setHits([]);
      return;
    }
    const ctl = new AbortController();
    const mine = epoch.current;
    const timer = window.setTimeout(async () => {
      if (epoch.current !== mine) return;
      setSearching(true);
      try {
        const found = await suggest(q, ctl.signal);
        if (epoch.current !== mine) return;
        hitsFor.current = q;
        setHits(found);
        setNotice(found.length === 0 ? t('noResults') : null);
      } catch (e) {
        if ((e as { name?: string }).name !== 'AbortError') {
          setHits([]);
          setNotice(t('lookupFailed'));
        }
      } finally {
        if (!ctl.signal.aborted) setSearching(false);
      }
    }, SUGGEST_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      ctl.abort();
    };
  }, [query, t]);

  async function pick(s: Suggestion) {
    epoch.current++;
    picked.current = s.text.trim();
    setHits([]);
    setQuery(s.text);
    setSearching(true);
    try {
      const hit = await resolveSuggestion(s);
      if (!hit) {
        setNotice(t('noAddressHere'));
        return;
      }
      await choose(hit.lat, hit.lng, hit);
    } catch {
      setNotice(t('lookupFailed'));
    } finally {
      setSearching(false);
    }
  }

  /** Enter / "Tìm": go straight to the best match, no need to click a suggestion. */
  async function submit(e: FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (q.length < SUBMIT_MIN_CHARS) return;
    const first = hitsFor.current === q ? hits[0] : undefined;
    if (first) {
      void pick(first);
      return;
    }
    setSearching(true);
    setNotice(null);
    try {
      const found = await suggest(q);
      const best = found[0];
      if (best) void pick(best);
      else {
        setHits([]);
        setNotice(t('noResults'));
      }
    } catch {
      setHits([]);
      setNotice(t('lookupFailed'));
    } finally {
      setSearching(false);
    }
  }

  if (state === 'failed') {
    return (
      <p role="alert" className="m-0 rounded-card border border-line bg-white p-4 text-[13px]">
        {t('unavailable')}
      </p>
    );
  }

  return (
    <section aria-labelledby="map-h" className="rounded-card border border-line bg-white p-4">
      <h3 id="map-h" className="m-0 text-[15px] font-extrabold">
        {t('title')}
      </h3>
      <form onSubmit={submit} role="search" className="mt-3 flex gap-2">
        <label htmlFor="map-q" className="sr-only">
          {t('searchLabel')}
        </label>
        <input
          id="map-q"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('searchPh')}
          maxLength={200}
          autoComplete="off"
          className="min-h-tap min-w-0 flex-1 rounded-control border border-line px-3 text-[14px]"
        />
        <Button type="submit" loading={searching} aria-label={t('searchBtn')}>
          {t('searchBtn')}
        </Button>
      </form>
      {hits.length > 0 ? (
        <ul className="m-0 mt-2 list-none divide-y divide-line rounded-control border border-line p-0">
          {hits.map((h) => (
            <li key={h.placeId}>
              <button
                type="button"
                className="block w-full px-3 py-2 text-left text-[13px] hover:bg-green-mint"
                onClick={() => void pick(h)}
              >
                {h.text}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div
        ref={box}
        role="application"
        aria-label={t('mapLabel')}
        className="mt-3 h-[300px] w-full overflow-hidden rounded-control bg-green-soft sm:h-[340px]"
      >
        {state === 'loading' ? <p className="p-4 text-[13px] text-muted">{t('loading')}</p> : null}
      </div>
      <p className="mb-0 mt-2 text-xs text-muted">{t('hint')}</p>
      <div aria-live="polite" className="mt-2 min-h-[22px] text-[13px]">
        {notice ? <span className="text-orange-deep">{notice}</span> : null}
        {chosen?.formatted ? (
          <span>
            <b>{t('selected')}:</b> {chosen.formatted}
          </span>
        ) : null}
      </div>
      <Button
        className="mt-2 w-full sm:w-auto"
        disabled={!chosen}
        onClick={() => chosen && onUse({ ...chosen, nonce: ++nonce.current })}
      >
        {t('use')}
      </Button>
    </section>
  );
}
