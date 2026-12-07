/**
 * Map + address lookup used only to let the customer drop a pin and to turn a pin or a typed address into address
 * text. The pin and the address are saved by BizGo's API; nothing from a map provider is trusted beyond filling the
 * form. Providers (ADR-0023):
 *  - Goong (Vietnamese, paid beyond a free tier) when both keys are set:
 *      NEXT_PUBLIC_GOONG_MAPTILES_KEY (tiles) and NEXT_PUBLIC_GOONG_API_KEY (search/geocoding), domain-restricted.
 *  - OpenStreetMap (no key) only when NEXT_PUBLIC_MAP_PROVIDER=osm: OSM tiles, Photon (komoot) for as-you-type search,
 *    Nominatim for reverse geocoding of a clicked point. Free public servers, fair-use only: development/demo and very
 *    low volume, not a launch plan.
 *  - Otherwise the map is simply not shown and the address form still works.
 */
import type { StyleSpecification } from 'maplibre-gl';

const MAP_KEY = process.env.NEXT_PUBLIC_GOONG_MAPTILES_KEY;
const API_KEY = process.env.NEXT_PUBLIC_GOONG_API_KEY;
const GOONG_REST = 'https://rsapi.goong.io';
const NOMINATIM = 'https://nominatim.openstreetmap.org';
const PHOTON = 'https://photon.komoot.io/api/';

type Provider = 'goong' | 'osm' | null;
const PROVIDER: Provider =
  MAP_KEY && API_KEY ? 'goong' : process.env.NEXT_PUBLIC_MAP_PROVIDER === 'osm' ? 'osm' : null;

export const mapsAvailable = PROVIDER !== null;

/** Centre of Vietnam, shown until the customer picks something. */
export const VIETNAM_CENTER = { lat: 16.0544, lng: 108.2022 } as const;

export function mapStyle(): string | StyleSpecification {
  if (PROVIDER === 'goong' && MAP_KEY) {
    return `https://tiles.goong.io/assets/goong_map_web.json?api_key=${encodeURIComponent(MAP_KEY)}`;
  }
  if (PROVIDER === 'osm') {
    return {
      version: 8,
      sources: {
        osm: {
          type: 'raster',
          tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
          tileSize: 256,
          maxzoom: 19,
          attribution: '© OpenStreetMap contributors',
        },
      },
      layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
    };
  }
  throw new Error('maps-not-configured');
}

/** Address parts as plain names ordered from street up to province; typed fields are not relied on. */
export interface GoongComponent {
  long_name: string;
}

export interface PlaceHit {
  formatted: string;
  lat: number;
  lng: number;
  components: GoongComponent[];
  /** Suggested map zoom: a city is shown wide, a street number close. */
  zoom?: number;
}

export interface Suggestion {
  placeId: string;
  text: string;
  /** Already resolved (OpenStreetMap search returns position and parts in one call). */
  hit?: PlaceHit;
}

// ───────────────────────────── Goong ─────────────────────────────

interface Envelope {
  status?: string;
}

async function goong<T extends Envelope>(
  path: string,
  params: Record<string, string>,
  signal?: AbortSignal,
): Promise<T | null> {
  if (!API_KEY) throw new Error('maps-not-configured');
  const qs = new URLSearchParams({ ...params, api_key: API_KEY });
  const res = await fetch(`${GOONG_REST}${path}?${qs}`, signal ? { signal } : {});
  if (!res.ok) throw new Error(`goong-${res.status}`);
  const body = (await res.json()) as T;
  if (body.status === 'ZERO_RESULTS') return null;
  if (body.status && body.status.toUpperCase() !== 'OK') throw new Error(`goong-${body.status}`);
  return body;
}

async function goongSuggest(input: string, signal?: AbortSignal): Promise<Suggestion[]> {
  const body = await goong<
    Envelope & { predictions?: { place_id: string; description: string }[] }
  >('/place/autocomplete', { input, limit: '5' }, signal);
  return (body?.predictions ?? []).map((p) => ({ placeId: p.place_id, text: p.description }));
}

async function goongPlaceAt(lat: number, lng: number): Promise<PlaceHit | null> {
  const body = await goong<
    Envelope & {
      results?: { formatted_address: string; address_components?: GoongComponent[] }[];
    }
  >('/geocode', { latlng: `${lat},${lng}` });
  const first = body?.results?.[0];
  if (!first) return null;
  return {
    formatted: first.formatted_address,
    lat,
    lng,
    components: first.address_components ?? [],
  };
}

async function goongResolve(s: Suggestion): Promise<PlaceHit | null> {
  const detail = await goong<
    Envelope & {
      result?: {
        formatted_address?: string;
        geometry?: { location?: { lat: number; lng: number } };
      };
    }
  >('/place/detail', { place_id: s.placeId });
  const at = detail?.result?.geometry?.location;
  if (!at) return null;
  const parts = await goongPlaceAt(at.lat, at.lng);
  return {
    formatted: detail?.result?.formatted_address ?? s.text,
    lat: at.lat,
    lng: at.lng,
    components: parts?.components ?? [],
  };
}

// ───────────────────────────── OpenStreetMap (Nominatim) ─────────────────────────────

interface NominatimPlace {
  place_id: number;
  lat: string;
  lon: string;
  display_name: string;
  address?: Record<string, string>;
}

/** Lowest administrative level first, so `parsePlace` can read them like Goong's list. */
const OSM_ORDER = [
  'house_number',
  'road',
  'neighbourhood',
  'quarter',
  'suburb',
  'village',
  'hamlet',
  'city_district',
  'district',
  'town',
  'municipality',
  'county',
  'city',
  'state',
];

function osmComponents(address: Record<string, string> | undefined): GoongComponent[] {
  if (!address) return [];
  return OSM_ORDER.flatMap((k) => (address[k] ? [{ long_name: address[k] }] : []));
}

function osmHit(p: NominatimPlace): PlaceHit {
  return {
    formatted: p.display_name,
    lat: Number(p.lat),
    lng: Number(p.lon),
    components: osmComponents(p.address),
  };
}

async function nominatim<T>(
  path: string,
  params: Record<string, string>,
  signal?: AbortSignal,
): Promise<T> {
  const qs = new URLSearchParams({
    format: 'jsonv2',
    addressdetails: '1',
    'accept-language': 'vi',
    ...params,
  });
  const res = await fetch(`${NOMINATIM}${path}?${qs}`, signal ? { signal } : {});
  if (!res.ok) throw new Error(`osm-${res.status}`);
  return (await res.json()) as T;
}

export interface PhotonFeature {
  geometry: { coordinates: [number, number] };
  properties: {
    osm_id?: number;
    osm_type?: string;
    type?: string;
    countrycode?: string;
    name?: string;
    housenumber?: string;
    street?: string;
    locality?: string;
    district?: string;
    county?: string;
    city?: string;
    state?: string;
  };
}

/** Map zoom per Photon result type: wide for areas, close for buildings. */
const PHOTON_ZOOM: Record<string, number> = {
  house: 18,
  street: 16,
  locality: 15,
  district: 13,
  city: 11,
  county: 10,
  state: 8,
  country: 5,
};

export function photonHit(f: PhotonFeature): PlaceHit {
  const p = f.properties;
  const streetLine = [p.housenumber, p.street].filter(Boolean).join(' ');
  // A place with no street info keeps its own name (e.g. a landmark) as the lowest component.
  const raw = [
    p.housenumber,
    p.street,
    !p.street && !p.housenumber ? p.name : undefined,
    p.locality,
    p.district,
    p.county,
    p.city,
    p.state,
  ];
  const seen = new Set<string>();
  const parts = raw.filter((v): v is string => {
    if (!v || seen.has(v)) return false;
    seen.add(v);
    return true;
  });
  const shown = [p.name && p.name !== p.street ? p.name : undefined, streetLine || undefined]
    .concat([p.locality, p.district, p.city, p.state])
    .filter((v): v is string => Boolean(v));
  return {
    formatted: [...new Set(shown)].join(', '),
    lat: f.geometry.coordinates[1],
    lng: f.geometry.coordinates[0],
    components: parts.map((long_name) => ({ long_name })),
    zoom: PHOTON_ZOOM[p.type ?? ''] ?? 16,
  };
}

async function osmSuggest(input: string, signal?: AbortSignal): Promise<Suggestion[]> {
  const qs = new URLSearchParams({
    q: input,
    // `default` = names as mapped locally (Vietnamese); without it Photon follows the browser language.
    lang: 'default',
    limit: '8',
    bbox: '102.1,8.4,109.5,23.4',
  });
  const res = await fetch(`${PHOTON}?${qs}`, signal ? { signal } : {});
  if (!res.ok) throw new Error(`photon-${res.status}`);
  const body = (await res.json()) as { features?: PhotonFeature[] };
  return (body.features ?? [])
    .filter((f) => f.properties.countrycode === 'VN')
    .slice(0, 5)
    .map((f, i) => {
      const hit = photonHit(f);
      return {
        placeId: `${f.properties.osm_type ?? 'x'}${f.properties.osm_id ?? i}`,
        text: hit.formatted,
        hit,
      };
    });
}

async function osmPlaceAt(lat: number, lng: number): Promise<PlaceHit | null> {
  const p = await nominatim<NominatimPlace & { error?: string }>('/reverse', {
    lat: String(lat),
    lon: String(lng),
    zoom: '18',
  });
  if (p.error || !p.display_name) return null;
  return { ...osmHit(p), lat, lng };
}

// ───────────────────────────── public API ─────────────────────────────

/** Address suggestions in Vietnam for what the customer typed. */
export function suggest(input: string, signal?: AbortSignal): Promise<Suggestion[]> {
  return PROVIDER === 'osm' ? osmSuggest(input, signal) : goongSuggest(input, signal);
}

/** Pin → the most specific address known there, or null. */
export function placeAt(lat: number, lng: number): Promise<PlaceHit | null> {
  return PROVIDER === 'osm' ? osmPlaceAt(lat, lng) : goongPlaceAt(lat, lng);
}

/** A suggestion → its position and address parts. */
export async function resolveSuggestion(s: Suggestion): Promise<PlaceHit | null> {
  if (s.hit) return s.hit;
  return goongResolve(s);
}
