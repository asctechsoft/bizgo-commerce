import { Injectable } from '@nestjs/common';
import { vndToJson } from '@bizgo/shared';
import { Clock } from '../common/clock';
import { PrismaService } from '../infra/prisma.service';

/** Asia/Ho_Chi_Minh is UTC+7 all year (no DST), so day buckets are a fixed offset from UTC. */
const VN_OFFSET_MS = 7 * 3_600_000;
const DAY_MS = 86_400_000;

/**
 * Orders that never count as sales: test orders (is_test) plus these statuses. Everything else
 * (pending, confirmed, shipped, delivered, ...) is counted at its placed total (`total_vnd`).
 */
export const NON_SALES_STATUSES = ['DRAFT', 'CANCELLED', 'FAILED', 'RETURNED'] as const;

export interface DashboardSalesDay {
  /** Local (Vietnam) calendar day, YYYY-MM-DD. */
  date: string;
  orders: number;
  totalVnd: number;
}

export interface DashboardSales {
  days: DashboardSalesDay[];
  orderCount: number;
  totalVnd: number;
  /** Same-length window immediately before `days`, for the period-over-period change. */
  previousTotalVnd: number;
}

export interface DashboardTopProduct {
  productId: string;
  name: string;
  quantity: number;
  revenueVnd: number;
}

interface DayRow {
  day: string;
  orders: number;
  total: bigint;
}
interface SumRow {
  orders: number;
  total: bigint;
}
interface TopRow {
  product_id: string;
  name: string;
  qty: number;
  revenue: bigint;
}

/** Start (UTC instant) of the Vietnamese calendar day that contains `now`. */
export function vnDayStart(now: Date): Date {
  const local = now.getTime() + VN_OFFSET_MS;
  return new Date(Math.floor(local / DAY_MS) * DAY_MS - VN_OFFSET_MS);
}

function vnDateString(dayStart: Date): string {
  return new Date(dayStart.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);
}

/** Read-only aggregates for the back-office overview. No cost, margin or customer data. */
@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  /** Sales per Vietnamese day for the last `days` days (today included) plus the previous window. */
  async sales(days: number): Promise<DashboardSales> {
    const today = vnDayStart(this.clock.now());
    const from = new Date(today.getTime() - (days - 1) * DAY_MS);
    const to = new Date(today.getTime() + DAY_MS);
    const prevFrom = new Date(from.getTime() - days * DAY_MS);
    const excluded = [...NON_SALES_STATUSES];

    const [rows, prev] = await Promise.all([
      this.prisma.$queryRaw<DayRow[]>`
        SELECT to_char(created_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS day,
               COUNT(*)::int AS orders,
               COALESCE(SUM(total_vnd), 0)::bigint AS total
          FROM orders
         WHERE is_test = false
           AND status::text <> ALL(${excluded}::text[])
           AND created_at >= ${from} AND created_at < ${to}
         GROUP BY 1`,
      this.prisma.$queryRaw<SumRow[]>`
        SELECT COUNT(*)::int AS orders, COALESCE(SUM(total_vnd), 0)::bigint AS total
          FROM orders
         WHERE is_test = false
           AND status::text <> ALL(${excluded}::text[])
           AND created_at >= ${prevFrom} AND created_at < ${from}`,
    ]);

    const byDay = new Map(rows.map((r) => [r.day, r]));
    const series: DashboardSalesDay[] = [];
    let total = 0n;
    let orderCount = 0;
    for (let i = 0; i < days; i++) {
      const date = vnDateString(new Date(from.getTime() + i * DAY_MS));
      const r = byDay.get(date);
      const dayTotal = r?.total ?? 0n;
      total += dayTotal;
      orderCount += r?.orders ?? 0;
      series.push({ date, orders: r?.orders ?? 0, totalVnd: vndToJson(dayTotal) });
    }
    return {
      days: series,
      orderCount,
      totalVnd: vndToJson(total),
      previousTotalVnd: vndToJson(prev[0]?.total ?? 0n),
    };
  }

  /** Best-selling products over the last `days` days, by units sold. */
  async topProducts(days: number, limit: number): Promise<DashboardTopProduct[]> {
    const from = new Date(vnDayStart(this.clock.now()).getTime() - (days - 1) * DAY_MS);
    const excluded = [...NON_SALES_STATUSES];
    const rows = await this.prisma.$queryRaw<TopRow[]>`
      SELECT p.id AS product_id,
             p.display_name AS name,
             SUM(oi.qty)::int AS qty,
             COALESCE(SUM(oi.line_total_vnd), 0)::bigint AS revenue
        FROM order_items oi
        JOIN orders o ON o.id = oi.order_id
        JOIN product_variants v ON v.id = oi.variant_id
        JOIN products p ON p.id = v.product_id
       WHERE o.is_test = false
         AND o.status::text <> ALL(${excluded}::text[])
         AND o.created_at >= ${from}
       GROUP BY p.id, p.display_name
       ORDER BY qty DESC, revenue DESC, p.display_name ASC
       LIMIT ${limit}`;
    return rows.map((r) => ({
      productId: r.product_id,
      name: r.name,
      quantity: r.qty,
      revenueVnd: vndToJson(r.revenue),
    }));
  }
}
