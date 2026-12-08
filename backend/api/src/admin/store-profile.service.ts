import { Injectable } from '@nestjs/common';
import type { AuthContext } from '../auth/auth.types';
import { AuditService } from '../infra/audit.service';
import { PrismaService } from '../infra/prisma.service';
import type { StoreProfileDto } from './store-profile.dto';

export interface StoreProfile {
  name: string;
  shortName: string;
  description: string;
  phone: string;
  email: string;
  address: string;
  website: string;
}

type Meta = { ip: string | null; ua: string | null; requestId: string };

/** Setting keys, one row each in `settings`. Nothing here is a default seller identity: only the brand name is preset. */
const KEYS: Record<keyof StoreProfile, string> = {
  name: 'store.name',
  shortName: 'store.short_name',
  description: 'store.description',
  phone: 'store.phone',
  email: 'store.email',
  address: 'store.address',
  website: 'store.website',
};
const FIELDS = Object.keys(KEYS) as Array<keyof StoreProfile>;

const EMPTY: StoreProfile = {
  name: 'BizGo',
  shortName: '',
  description: '',
  phone: '',
  email: '',
  address: '',
  website: '',
};

/**
 * Public details of the shop as the owner types them (ADR-0030). Contact data is never invented: until the owner
 * fills it in, every field except the brand name is empty. Writes are OWNER-only (`settings:write`) and audited.
 */
@Injectable()
export class StoreProfileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async get(): Promise<StoreProfile> {
    const rows = await this.prisma.setting.findMany({
      where: { key: { in: FIELDS.map((f) => KEYS[f]) } },
    });
    const byKey = new Map(rows.map((r) => [r.key, r.value]));
    const out = { ...EMPTY };
    for (const f of FIELDS) {
      const v = byKey.get(KEYS[f]);
      if (typeof v === 'string') out[f] = v;
    }
    return out;
  }

  async update(actor: AuthContext, dto: StoreProfileDto, meta: Meta): Promise<StoreProfile> {
    const next: StoreProfile = {
      name: dto.name.trim(),
      shortName: (dto.shortName ?? '').trim(),
      description: (dto.description ?? '').trim(),
      phone: (dto.phone ?? '').trim(),
      email: (dto.email ?? '').trim().toLowerCase(),
      address: (dto.address ?? '').trim(),
      website: (dto.website ?? '').trim(),
    };
    const before = await this.get();
    const changed = FIELDS.filter((f) => before[f] !== next[f]);
    if (changed.length === 0) return before;

    await this.prisma.$transaction(async (tx) => {
      for (const f of changed) {
        await tx.setting.upsert({
          where: { key: KEYS[f] },
          create: { key: KEYS[f], value: next[f], updatedBy: actor.userId },
          update: { value: next[f], updatedBy: actor.userId },
        });
      }
      // Field names only: phone, e-mail and address are personal data of the owner, not copied into the log.
      await this.audit.record(
        {
          actorId: actor.userId,
          actorRole: actor.roles.join(','),
          action: 'settings.store_updated',
          entityType: 'settings',
          entityId: 'store',
          after: { changed },
          requestId: meta.requestId,
        },
        tx,
      );
    });
    return next;
  }
}
