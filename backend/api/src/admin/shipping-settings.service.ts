import { Injectable } from '@nestjs/common';
import { AppError } from '@bizgo/shared';
import type { AuthContext } from '../auth/auth.types';
import { AuditService } from '../infra/audit.service';
import { PrismaService } from '../infra/prisma.service';
import { DistanceService } from '../commerce/distance.service';
import { SHIPPING_KEYS, tariffFromSettings, type GeoPoint } from '../commerce/shipping-fee';
import type { ShippingSettingsDto } from './shipping-settings.dto';

export interface ShippingSettings {
  enabled: boolean;
  originAddress: string;
  originLat: number | null;
  originLng: number | null;
  baseFeeVnd: number | null;
  perKmVnd: number | null;
  maxKm: number | null;
  freeOverVnd: number | null;
  freeKmOverVnd: number | null;
  freeKm: number | null;
  /** true when switched on AND every required figure is present: only then are fees computed. */
  active: boolean;
  /** Which map service answers distance lookups; `none` = straight line from pinned addresses only. */
  geoProvider: 'none' | 'osm' | 'goong';
}

type Meta = { ip: string | null; ua: string | null; requestId: string };

const FIELDS = Object.keys(SHIPPING_KEYS) as Array<keyof typeof SHIPPING_KEYS>;

/**
 * The owner's shipping tariff, stored as `settings` rows (ADR-0033). Reads and writes need `settings:write`
 * (OWNER). Nothing is seeded, so automatic fees stay off until the owner types and saves every figure.
 */
@Injectable()
export class ShippingSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly distance: DistanceService,
  ) {}

  async get(): Promise<ShippingSettings> {
    const rows = await this.prisma.setting.findMany({
      where: { key: { in: FIELDS.map((f) => SHIPPING_KEYS[f]) } },
    });
    const m = new Map(rows.map((r) => [r.key, r.value]));
    const num = (k: string) => (typeof m.get(k) === 'number' ? (m.get(k) as number) : null);
    const addr = m.get(SHIPPING_KEYS.originAddress);
    return {
      enabled: m.get(SHIPPING_KEYS.enabled) === true,
      originAddress: typeof addr === 'string' ? addr : '',
      originLat: num(SHIPPING_KEYS.originLat),
      originLng: num(SHIPPING_KEYS.originLng),
      baseFeeVnd: num(SHIPPING_KEYS.baseFeeVnd),
      perKmVnd: num(SHIPPING_KEYS.perKmVnd),
      maxKm: num(SHIPPING_KEYS.maxKm),
      freeOverVnd: num(SHIPPING_KEYS.freeOverVnd),
      freeKmOverVnd: num(SHIPPING_KEYS.freeKmOverVnd),
      freeKm: num(SHIPPING_KEYS.freeKm),
      active: tariffFromSettings((k) => m.get(k)) !== null,
      geoProvider: this.distance.provider(),
    };
  }

  async update(
    actor: AuthContext,
    dto: ShippingSettingsDto,
    meta: Meta,
  ): Promise<ShippingSettings> {
    const next = {
      enabled: dto.enabled,
      originAddress: (dto.originAddress ?? '').trim(),
      originLat: dto.originLat ?? null,
      originLng: dto.originLng ?? null,
      baseFeeVnd: dto.baseFeeVnd ?? null,
      perKmVnd: dto.perKmVnd ?? null,
      maxKm: dto.maxKm ?? null,
      freeOverVnd: dto.freeOverVnd ?? null,
      freeKmOverVnd: dto.freeKmOverVnd ?? null,
      freeKm: dto.freeKm ?? null,
    };
    // Switching on with a hole in the tariff would silently price nothing: say so instead.
    if (
      next.enabled &&
      (next.originLat === null ||
        next.originLng === null ||
        next.baseFeeVnd === null ||
        next.perKmVnd === null ||
        next.maxKm === null)
    ) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Bật phí tự động cần đủ: vị trí kho, phí cơ bản, phí mỗi km và số km tối đa.',
      );
    }
    if ((next.freeKmOverVnd === null) !== (next.freeKm === null)) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Miễn phí theo km cần nhập cả mức giá trị đơn và số km miễn phí.',
      );
    }
    const before = await this.get();
    const changed = (Object.keys(next) as Array<keyof typeof next>).filter(
      (f) => before[f] !== next[f],
    );
    if (changed.length === 0) return before;

    await this.prisma.$transaction(async (tx) => {
      for (const f of changed) {
        const key = SHIPPING_KEYS[f];
        const value = next[f];
        if (value === null) {
          // an emptied field removes the row so "not set" is never confused with 0
          await tx.setting.deleteMany({ where: { key } });
        } else {
          await tx.setting.upsert({
            where: { key },
            create: { key, value, updatedBy: actor.userId },
            update: { value, updatedBy: actor.userId },
          });
        }
      }
      await this.audit.record(
        {
          actorId: actor.userId,
          actorRole: actor.roles.join(','),
          action: 'settings.shipping_updated',
          entityType: 'settings',
          entityId: 'shipping',
          before: Object.fromEntries(changed.map((f) => [f, before[f]])),
          after: Object.fromEntries(changed.map((f) => [f, next[f]])),
          requestId: meta.requestId,
        },
        tx,
      );
    });
    return this.get();
  }

  /** Looks a typed address up on the map so the owner can confirm the dispatch point instead of typing coordinates. */
  async locate(address: string): Promise<{ point: GeoPoint | null; geoProvider: string }> {
    const point = await this.distance.geocode([address]);
    return { point, geoProvider: this.distance.provider() };
  }
}
