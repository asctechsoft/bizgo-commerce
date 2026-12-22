import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/env';
import { Clock } from '../common/clock';
import {
  gridCoord,
  inVietnam,
  straightLineMeters,
  type DistanceSource,
  type GeoPoint,
} from './shipping-fee';

export interface Distance {
  meters: number;
  source: DistanceSource;
}

const TIMEOUT_MS = 4000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX = 500;
const OSRM_URL = 'https://router.project-osrm.org';
const NOMINATIM_URL = 'https://nominatim.openstreetmap.org';
const GOONG_URL = 'https://rsapi.goong.io';

interface Cached<T> {
  value: T;
  expiresAt: number;
}

/**
 * Distances and typed-address positions for the shipping fee (ADR-0033). Called by QuoteService OUTSIDE any database
 * transaction; the result is stored in the quote so placing an order never waits on a map service. Every external
 * call has a short timeout and a day-long cache, and sends coordinates (or the address text) only, never customer
 * identity. A failure degrades to a straight-line distance, which is labelled as such all the way to the order.
 */
@Injectable()
export class DistanceService {
  private readonly logger = new Logger('Distance');
  private readonly routes = new Map<string, Cached<Distance>>();
  private readonly places = new Map<string, Cached<GeoPoint | null>>();

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly clock: Clock,
  ) {}

  /** The map service actually in use (`none` when unset or Goong lacks its server key). */
  provider(): 'none' | 'osm' | 'goong' {
    // Goong without its server key is unusable: behave as if nothing were configured.
    if (this.config.GEO_PROVIDER === 'goong' && !this.config.GOONG_API_KEY) return 'none';
    return this.config.GEO_PROVIDER;
  }

  private remember<T>(map: Map<string, Cached<T>>, key: string, value: T) {
    if (map.size >= CACHE_MAX) map.delete(map.keys().next().value as string);
    map.set(key, { value, expiresAt: this.clock.now().getTime() + CACHE_TTL_MS });
  }

  private recall<T>(map: Map<string, Cached<T>>, key: string): Cached<T> | undefined {
    const hit = map.get(key);
    if (hit && hit.expiresAt > this.clock.now().getTime()) return hit;
    map.delete(key);
    return undefined;
  }

  private async getJson(url: string, headers: Record<string, string> = {}): Promise<unknown> {
    const res = await fetch(url, {
      headers: { accept: 'application/json', 'user-agent': 'BizGo-API', ...headers },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  /** Road distance when a routing service answers, otherwise the straight line. Never throws. */
  async between(from: GeoPoint, to: GeoPoint): Promise<Distance> {
    const key = [from.lat, from.lng, to.lat, to.lng].map(gridCoord).join(',');
    const cached = this.recall(this.routes, key);
    if (cached) return cached.value;
    const provider = this.provider();
    if (provider !== 'none') {
      try {
        const meters =
          provider === 'goong' ? await this.goongRoute(from, to) : await this.osrmRoute(from, to);
        const out: Distance = { meters, source: 'ROAD' };
        this.remember(this.routes, key, out);
        return out;
      } catch (e) {
        this.logger.warn(`routing failed, using straight line: ${(e as Error).message}`);
        // not cached: the service may be back a moment later
      }
    }
    return { meters: straightLineMeters(from, to), source: 'STRAIGHT_LINE' };
  }

  private async osrmRoute(from: GeoPoint, to: GeoPoint): Promise<number> {
    // OSRM takes longitude,latitude
    const url = `${OSRM_URL}/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=false`;
    const j = (await this.getJson(url)) as { code?: string; routes?: { distance?: number }[] };
    const d = j.routes?.[0]?.distance;
    if (j.code !== 'Ok' || typeof d !== 'number' || !Number.isFinite(d) || d < 0) {
      throw new Error('no route');
    }
    return Math.round(d);
  }

  private async goongRoute(from: GeoPoint, to: GeoPoint): Promise<number> {
    // Goong takes latitude,longitude
    const q = new URLSearchParams({
      origins: `${from.lat},${from.lng}`,
      destinations: `${to.lat},${to.lng}`,
      vehicle: 'car',
      api_key: this.config.GOONG_API_KEY as string,
    });
    const j = (await this.getJson(`${GOONG_URL}/DistanceMatrix?${q}`)) as {
      rows?: { elements?: { status?: string; distance?: { value?: number } }[] }[];
    };
    const el = j.rows?.[0]?.elements?.[0];
    const d = el?.distance?.value;
    if (el?.status !== 'OK' || typeof d !== 'number' || !Number.isFinite(d) || d < 0) {
      throw new Error('no route');
    }
    return Math.round(d);
  }

  /**
   * Position of a typed address (used only when the customer did not drop a pin). Tries the full address, then
   * progressively coarser ones (ward, district) so a street number the map does not know still gives an area.
   * null = unknown or no provider. Never throws.
   */
  async geocode(parts: string[]): Promise<GeoPoint | null> {
    const provider = this.provider();
    if (provider === 'none') return null;
    const clean = parts.map((p) => p.trim()).filter(Boolean);
    for (let drop = 0; drop < Math.min(3, clean.length); drop++) {
      const text = clean.slice(drop).join(', ');
      const key = `${provider}|${text.toLowerCase()}`;
      const cached = this.recall(this.places, key);
      let point: GeoPoint | null;
      if (cached) {
        point = cached.value;
      } else {
        try {
          point =
            provider === 'goong' ? await this.goongSearch(text) : await this.nominatimSearch(text);
          this.remember(this.places, key, point);
        } catch (e) {
          this.logger.warn(`geocoding failed: ${(e as Error).message}`);
          return null;
        }
      }
      if (point && inVietnam(point)) return point;
    }
    return null;
  }

  private async nominatimSearch(text: string): Promise<GeoPoint | null> {
    const q = new URLSearchParams({
      q: `${text}, Việt Nam`,
      format: 'jsonv2',
      limit: '1',
      countrycodes: 'vn',
    });
    const j = (await this.getJson(`${NOMINATIM_URL}/search?${q}`)) as {
      lat?: string;
      lon?: string;
    }[];
    const first = Array.isArray(j) ? j[0] : undefined;
    const lat = Number(first?.lat);
    const lng = Number(first?.lon);
    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  }

  private async goongSearch(text: string): Promise<GeoPoint | null> {
    const q = new URLSearchParams({ address: text, api_key: this.config.GOONG_API_KEY as string });
    const j = (await this.getJson(`${GOONG_URL}/geocode?${q}`)) as {
      results?: { geometry?: { location?: { lat?: number; lng?: number } } }[];
    };
    const loc = j.results?.[0]?.geometry?.location;
    return typeof loc?.lat === 'number' && typeof loc?.lng === 'number'
      ? { lat: loc.lat, lng: loc.lng }
      : null;
  }
}
