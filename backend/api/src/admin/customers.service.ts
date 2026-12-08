import { Injectable } from '@nestjs/common';
import { Prisma } from '@bizgo/db';
import { AppError, vndToJson } from '@bizgo/shared';
import { Clock } from '../common/clock';
import { Paginated } from '../common/http';
import { AuditService } from '../infra/audit.service';
import { PrismaService } from '../infra/prisma.service';
import { SessionService } from '../auth/session.service';
import { NON_SALES_STATUSES } from '../commerce/dashboard.service';

const DAY_MS = 86_400_000;

/** An account younger than this many days is a "new" customer; older ones are "established". */
export const NEW_CUSTOMER_DAYS = 30;

export const CUSTOMER_TABS = ['all', 'purchased', 'not_purchased', 'new', 'established'] as const;
export type CustomerTab = (typeof CUSTOMER_TABS)[number];

export const CUSTOMER_TYPES = ['RETAIL', 'WHOLESALE'] as const;
export type CustomerType = (typeof CUSTOMER_TYPES)[number];

export interface CustomerListItemDto {
  id: string;
  displayName: string;
  /** Masked unless the caller holds pii:read. */
  email: string | null;
  phone: string | null;
  customerType: CustomerType;
  status: 'ACTIVE' | 'SUSPENDED';
  registeredAt: string;
  lastLoginAt: string | null;
  /** Orders that count as sales (not draft/cancelled/failed/returned, not test). */
  orderCount: number;
  totalSpentVnd: number;
  lastOrderAt: string | null;
  purchased: boolean;
  /** Registered within the last NEW_CUSTOMER_DAYS days. */
  isNew: boolean;
}

export interface CustomerOrderDto {
  id: string;
  orderNumber: string;
  status: string;
  totalVnd: number;
  createdAt: string;
  isTest: boolean;
}

export interface CustomerDetailDto extends CustomerListItemDto {
  /** Latest orders of any status (test and cancelled included, flagged) so staff see the full history. */
  recentOrders: CustomerOrderDto[];
}

export interface CustomerSummaryDto {
  total: number;
  purchased: number;
  notPurchased: number;
  /** Registered in the last NEW_CUSTOMER_DAYS days. */
  newCustomers: number;
  /** Registered in the NEW_CUSTOMER_DAYS days before that, for the period-over-period change. */
  newCustomersPrevious: number;
  established: number;
  wholesale: number;
  newDays: number;
}

export interface CustomerQuery {
  tab?: string | undefined;
  type?: string | undefined;
  search?: string | undefined;
  sort?: string | undefined;
  page: number;
  limit: number;
}

/** Orders that count as a purchase: the same rule the dashboard uses for sales. */
const SALE: Prisma.OrderWhereInput = { isTest: false, status: { notIn: [...NON_SALES_STATUSES] } };

const CUSTOMER_ROLES = ['CUSTOMER', 'WHOLESALE_CUSTOMER'];

const INCLUDE = {
  identities: { select: { type: true, valueNorm: true } },
  roles: { select: { role: { select: { code: true } } } },
} satisfies Prisma.UserInclude;

type UserRow = Prisma.UserGetPayload<{ include: typeof INCLUDE }>;

interface Stats {
  count: number;
  spent: bigint;
  last: Date | null;
}

export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 1) return '***';
  return `${email.slice(0, Math.min(2, at))}***${email.slice(at)}`;
}

export function maskPhone(phone: string): string {
  return phone.length <= 6 ? '****' : `${phone.slice(0, 3)}****${phone.slice(-3)}`;
}

/**
 * Registered customers for the back-office "Khách hàng" screen. A customer is an account that holds only
 * customer roles and has signed in at least once (verified, not pending). Purchase status is derived from
 * real orders; nothing here is stored or invented. Contact details are masked without pii:read.
 */
@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly sessions: SessionService,
  ) {}

  /**
   * Marks a customer as a wholesale customer (or back to retail). It only adds/removes the WHOLESALE_CUSTOMER
   * role: prices are not affected until checkout applies wholesale tiers (D08). Audited with a reason; the
   * customer's sessions are revoked so the new role is read on the next sign-in.
   */
  async setWholesale(
    actorId: string,
    id: string,
    enabled: boolean,
    reason: string | undefined,
    requestId: string,
  ) {
    const user = await this.prisma.user.findFirst({
      where: { id, ...this.base() },
      include: INCLUDE,
    });
    if (!user) throw new AppError('NOT_FOUND', 'Không tìm thấy khách hàng.');
    const isWholesale = user.roles.some((r) => r.role.code === 'WHOLESALE_CUSTOMER');
    if (isWholesale === enabled) {
      throw new AppError(
        'INVALID_STATE_TRANSITION',
        enabled ? 'Khách này đã là khách sỉ.' : 'Khách này chưa phải khách sỉ.',
      );
    }
    const role = await this.prisma.role.findUnique({ where: { code: 'WHOLESALE_CUSTOMER' } });
    if (!role) throw new AppError('NOT_FOUND', 'Vai trò khách sỉ chưa được cài đặt.');
    await this.prisma.$transaction(async (tx) => {
      if (enabled) await tx.userRole.create({ data: { userId: id, roleId: role.id } });
      else await tx.userRole.deleteMany({ where: { userId: id, roleId: role.id } });
      await this.audit.record(
        {
          actorId,
          action: enabled ? 'customer.wholesale_granted' : 'customer.wholesale_revoked',
          entityType: 'user',
          entityId: id,
          reason: reason ?? null,
          requestId,
        },
        tx,
      );
    });
    await this.sessions.revokeAllForUser(id, 'ROLE_CHANGED');
    return { id, customerType: enabled ? 'WHOLESALE' : 'RETAIL' } as const;
  }

  private base(): Prisma.UserWhereInput {
    return {
      deletedAt: null,
      status: { in: ['ACTIVE', 'SUSPENDED'] },
      roles: {
        some: { role: { code: { in: CUSTOMER_ROLES } } },
        none: { role: { code: { notIn: CUSTOMER_ROLES } } },
      },
    };
  }

  private newCutoff(): Date {
    return new Date(this.clock.now().getTime() - NEW_CUSTOMER_DAYS * DAY_MS);
  }

  private where(q: CustomerQuery, pii: boolean): Prisma.UserWhereInput {
    const and: Prisma.UserWhereInput[] = [this.base()];
    switch (q.tab) {
      case 'purchased':
        and.push({ orders: { some: SALE } });
        break;
      case 'not_purchased':
        and.push({ orders: { none: SALE } });
        break;
      case 'new':
        and.push({ createdAt: { gte: this.newCutoff() } });
        break;
      case 'established':
        and.push({ createdAt: { lt: this.newCutoff() } });
        break;
      default:
    }
    if (q.type === 'WHOLESALE') {
      and.push({ roles: { some: { role: { code: 'WHOLESALE_CUSTOMER' } } } });
    } else if (q.type === 'RETAIL') {
      and.push({ roles: { none: { role: { code: 'WHOLESALE_CUSTOMER' } } } });
    }
    const term = q.search?.trim();
    if (term) {
      // Postgres only folds case for ASCII here, so try the usual Vietnamese spellings as well.
      const title = term
        .toLocaleLowerCase('vi')
        .split(/\s+/)
        .map((w) => (w ? w.charAt(0).toLocaleUpperCase('vi') + w.slice(1) : w))
        .join(' ');
      const variants = [
        ...new Set([term, term.toLocaleLowerCase('vi'), term.toLocaleUpperCase('vi'), title]),
      ];
      const or: Prisma.UserWhereInput[] = variants.map((v) => ({
        displayName: { contains: v, mode: 'insensitive' as const },
      }));
      // Searching by email/phone would let staff without pii:read probe contacts one character at a time.
      if (pii) {
        or.push({
          identities: {
            some: { valueNorm: { contains: term.toLowerCase(), mode: 'insensitive' } },
          },
        });
      }
      and.push({ OR: or });
    }
    return { AND: and };
  }

  private async statsFor(ids: string[]): Promise<Map<string, Stats>> {
    const out = new Map<string, Stats>();
    if (ids.length === 0) return out;
    const rows = await this.prisma.order.groupBy({
      by: ['userId'],
      where: { userId: { in: ids }, ...SALE },
      _count: { _all: true },
      _sum: { totalVnd: true },
      _max: { createdAt: true },
    });
    for (const r of rows) {
      out.set(r.userId, {
        count: r._count._all,
        spent: r._sum.totalVnd ?? 0n,
        last: r._max.createdAt,
      });
    }
    return out;
  }

  private item(u: UserRow, s: Stats | undefined, pii: boolean): CustomerListItemDto {
    const email = u.identities.find((i) => i.type === 'EMAIL')?.valueNorm ?? null;
    const phone = u.identities.find((i) => i.type === 'PHONE')?.valueNorm ?? null;
    const count = s?.count ?? 0;
    return {
      id: u.id,
      displayName: u.displayName,
      email: email === null ? null : pii ? email : maskEmail(email),
      phone: phone === null ? null : pii ? phone : maskPhone(phone),
      customerType: u.roles.some((r) => r.role.code === 'WHOLESALE_CUSTOMER')
        ? 'WHOLESALE'
        : 'RETAIL',
      status: u.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE',
      registeredAt: u.createdAt.toISOString(),
      lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
      orderCount: count,
      totalSpentVnd: vndToJson(s?.spent ?? 0n),
      lastOrderAt: s?.last?.toISOString() ?? null,
      purchased: count > 0,
      isNew: u.createdAt >= this.newCutoff(),
    };
  }

  async list(q: CustomerQuery, opts: { pii: boolean }): Promise<Paginated<CustomerListItemDto>> {
    const where = this.where(q, opts.pii);
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        orderBy: [{ createdAt: q.sort === 'oldest' ? 'asc' : 'desc' }, { id: 'asc' }],
        skip: (q.page - 1) * q.limit,
        take: q.limit,
        include: INCLUDE,
      }),
      this.prisma.user.count({ where }),
    ]);
    const stats = await this.statsFor(rows.map((r) => r.id));
    return new Paginated(
      rows.map((u) => this.item(u, stats.get(u.id), opts.pii)),
      q.page,
      q.limit,
      total,
    );
  }

  async summary(): Promise<CustomerSummaryDto> {
    const base = this.base();
    const now = this.clock.now();
    const cutoff = this.newCutoff();
    const prevCutoff = new Date(now.getTime() - 2 * NEW_CUSTOMER_DAYS * DAY_MS);
    const [total, purchased, newCustomers, newCustomersPrevious, wholesale] = await Promise.all([
      this.prisma.user.count({ where: base }),
      this.prisma.user.count({ where: { AND: [base, { orders: { some: SALE } }] } }),
      this.prisma.user.count({ where: { AND: [base, { createdAt: { gte: cutoff } }] } }),
      this.prisma.user.count({
        where: { AND: [base, { createdAt: { gte: prevCutoff, lt: cutoff } }] },
      }),
      this.prisma.user.count({
        where: { AND: [base, { roles: { some: { role: { code: 'WHOLESALE_CUSTOMER' } } } }] },
      }),
    ]);
    return {
      total,
      purchased,
      notPurchased: total - purchased,
      newCustomers,
      newCustomersPrevious,
      established: total - newCustomers,
      wholesale,
      newDays: NEW_CUSTOMER_DAYS,
    };
  }

  async get(id: string, opts: { pii: boolean }): Promise<CustomerDetailDto> {
    const u = await this.prisma.user.findFirst({
      where: { AND: [this.base(), { id }] },
      include: INCLUDE,
    });
    if (!u) throw new AppError('NOT_FOUND', 'Không tìm thấy khách hàng.');
    const [stats, orders] = await Promise.all([
      this.statsFor([id]),
      this.prisma.order.findMany({
        where: { userId: id, status: { not: 'DRAFT' } },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: {
          id: true,
          orderNumber: true,
          status: true,
          totalVnd: true,
          createdAt: true,
          isTest: true,
        },
      }),
    ]);
    return {
      ...this.item(u, stats.get(id), opts.pii),
      recentOrders: orders.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        status: o.status,
        totalVnd: vndToJson(o.totalVnd),
        createdAt: o.createdAt.toISOString(),
        isTest: o.isTest,
      })),
    };
  }
}
