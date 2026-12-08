import { Injectable } from '@nestjs/common';
import { Prisma } from '@bizgo/db';
import { AppError, vndToJson } from '@bizgo/shared';
import { Clock } from '../common/clock';
import { PrismaService } from '../infra/prisma.service';
import { NON_SALES_STATUSES, vnDayStart } from './dashboard.service';

const VN_OFFSET_MS = 7 * 3_600_000;
const DAY_MS = 86_400_000;
const MAX_DAYS = 366;

export type RevenueChannel = 'RETAIL' | 'WHOLESALE';

export interface RevenueSummary {
  /** Net revenue: subtotal minus discount (shipping fee is pass-through, not revenue). */
  revenueVnd: number;
  orders: number;
  avgOrderVnd: number;
  /** Revenue of the orders that have a cost snapshot minus that cost. null = no cost known / not permitted. */
  grossProfitVnd: number | null;
  /** Profit / revenue over the costed orders only, one decimal. null = no cost known / not permitted. */
  marginPct: number | null;
  /** Orders in range that have a cost snapshot (every SKU had a supplier cost when ordered). */
  costedOrders: number;
}

export interface RevenueDay {
  /** Vietnamese calendar day, YYYY-MM-DD. */
  date: string;
  orders: number;
  revenueVnd: number;
  costVnd: number | null;
  profitVnd: number | null;
  marginPct: number | null;
}

export interface RevenueCategory {
  categoryId: string;
  name: string;
  revenueVnd: number;
}

export interface RevenueTopProduct {
  productId: string;
  name: string;
  revenueVnd: number;
  profitVnd: number | null;
  marginPct: number | null;
}

export interface RevenueReport {
  from: string;
  to: string;
  days: number;
  channel: RevenueChannel | null;
  /** false = the caller lacks margin:read: every cost / profit / margin field is null. */
  profitVisible: boolean;
  current: RevenueSummary;
  /** The window of the same length immediately before `from`. */
  previous: RevenueSummary;
  series: RevenueDay[];
  byCategory: RevenueCategory[];
  topProducts: RevenueTopProduct[];
  deductions: {
    /** Cost of goods of the costed orders. null = none known / not permitted. */
    costOfGoodsVnd: number | null;
    discountVnd: number;
    /** Goods value (subtotal - discount) of RETURNED orders placed in range; not part of revenue. */
    returnsVnd: number;
    returnedOrders: number;
  };
}

interface AggRow {
  orders: number;
  revenue: bigint;
  discount: bigint;
  cost: bigint | null;
  profit: bigint | null;
  costed_orders: number;
  costed_revenue: bigint | null;
}
interface DayRow extends AggRow {
  day: string;
}
interface CatRow {
  category_id: string;
  name: string;
  revenue: bigint;
}
interface ProdRow {
  product_id: string;
  name: string;
  revenue: bigint;
  profit: bigint | null;
  costed_revenue: bigint | null;
}
interface ReturnRow {
  orders: number;
  total: bigint;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** YYYY-MM-DD (Vietnam) -> UTC instant of that day's start. */
function parseDay(s: string): Date | null {
  if (!DATE_RE.test(s)) return null;
  const t = Date.parse(`${s}T00:00:00+07:00`);
  return Number.isNaN(t) ? null : new Date(t);
}
function fmtDay(dayStart: Date): string {
  return new Date(dayStart.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);
}

function pct(profit: bigint | null, revenue: bigint | null): number | null {
  if (profit === null || revenue === null || revenue <= 0n) return null;
  return Math.round(Number((profit * 1000n) / revenue)) / 10;
}

/** Revenue / profit aggregates for the back-office report. Read-only. */
@Injectable()
export class RevenueService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  async report(input: {
    from?: string;
    to?: string;
    channel?: RevenueChannel;
    withMargin: boolean;
  }): Promise<RevenueReport> {
    const today = vnDayStart(this.clock.now());
    const toDay = input.to ? parseDay(input.to) : today;
    const fromDay = input.from
      ? parseDay(input.from)
      : toDay
        ? new Date(toDay.getTime() - 29 * DAY_MS)
        : null;
    if (!toDay || !fromDay) {
      throw new AppError('VALIDATION_ERROR', 'Ngày không hợp lệ (định dạng YYYY-MM-DD).');
    }
    const days = Math.round((toDay.getTime() - fromDay.getTime()) / DAY_MS) + 1;
    if (days < 1)
      throw new AppError('VALIDATION_ERROR', 'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.');
    if (days > MAX_DAYS) {
      throw new AppError('VALIDATION_ERROR', `Khoảng thời gian tối đa ${MAX_DAYS} ngày.`);
    }

    const from = fromDay;
    const to = new Date(toDay.getTime() + DAY_MS);
    const prevFrom = new Date(from.getTime() - days * DAY_MS);
    const channel = input.channel ?? null;
    const excluded = [...NON_SALES_STATUSES];

    const [dayRows, prevRows, curRows, cats, prods, returns] = await Promise.all([
      this.prisma.$queryRaw<DayRow[]>`
        SELECT to_char(o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS day,
               COUNT(*)::int AS orders,
               COALESCE(SUM(o.subtotal_vnd - o.discount_vnd), 0)::bigint AS revenue,
               COALESCE(SUM(o.discount_vnd), 0)::bigint AS discount,
               SUM(f.cost_snapshot_vnd)::bigint AS cost,
               SUM(CASE WHEN f.cost_snapshot_vnd IS NOT NULL
                        THEN o.subtotal_vnd - o.discount_vnd - f.cost_snapshot_vnd END)::bigint AS profit,
               COUNT(f.cost_snapshot_vnd)::int AS costed_orders,
               SUM(CASE WHEN f.cost_snapshot_vnd IS NOT NULL
                        THEN o.subtotal_vnd - o.discount_vnd END)::bigint AS costed_revenue
          FROM orders o LEFT JOIN order_financials f ON f.order_id = o.id
         WHERE o.is_test = false
           AND o.status::text <> ALL(${excluded}::text[])
           AND (${channel}::text IS NULL OR o.channel::text = ${channel}::text)
           AND o.created_at >= ${from} AND o.created_at < ${to}
         GROUP BY 1`,
      this.aggregate(prevFrom, from, channel, excluded),
      this.aggregate(from, to, channel, excluded),
      this.prisma.$queryRaw<CatRow[]>`
        SELECT c.id AS category_id, c.display_name AS name,
               COALESCE(SUM(oi.line_total_vnd), 0)::bigint AS revenue
          FROM order_items oi
          JOIN orders o ON o.id = oi.order_id
          JOIN product_variants v ON v.id = oi.variant_id
          JOIN products p ON p.id = v.product_id
          JOIN categories c ON c.id = p.category_id
         WHERE o.is_test = false
           AND o.status::text <> ALL(${excluded}::text[])
           AND (${channel}::text IS NULL OR o.channel::text = ${channel}::text)
           AND o.created_at >= ${from} AND o.created_at < ${to}
         GROUP BY c.id, c.display_name
         ORDER BY revenue DESC, c.display_name ASC`,
      this.prisma.$queryRaw<ProdRow[]>`
        SELECT p.id AS product_id, p.display_name AS name,
               COALESCE(SUM(oi.line_total_vnd), 0)::bigint AS revenue,
               SUM(CASE WHEN oi.supplier_cost_vnd IS NOT NULL
                        THEN oi.line_total_vnd - oi.supplier_cost_vnd * oi.qty END)::bigint AS profit,
               SUM(CASE WHEN oi.supplier_cost_vnd IS NOT NULL THEN oi.line_total_vnd END)::bigint AS costed_revenue
          FROM order_items oi
          JOIN orders o ON o.id = oi.order_id
          JOIN product_variants v ON v.id = oi.variant_id
          JOIN products p ON p.id = v.product_id
         WHERE o.is_test = false
           AND o.status::text <> ALL(${excluded}::text[])
           AND (${channel}::text IS NULL OR o.channel::text = ${channel}::text)
           AND o.created_at >= ${from} AND o.created_at < ${to}
         GROUP BY p.id, p.display_name
         ORDER BY ${Prisma.raw(input.withMargin ? 'profit' : 'revenue')} DESC NULLS LAST, revenue DESC, p.display_name ASC
         LIMIT 5`,
      this.prisma.$queryRaw<ReturnRow[]>`
        SELECT COUNT(*)::int AS orders, COALESCE(SUM(o.subtotal_vnd - o.discount_vnd), 0)::bigint AS total
          FROM orders o
         WHERE o.is_test = false AND o.status::text = 'RETURNED'
           AND (${channel}::text IS NULL OR o.channel::text = ${channel}::text)
           AND o.created_at >= ${from} AND o.created_at < ${to}`,
    ]);

    const m = input.withMargin;
    const byDay = new Map(dayRows.map((r) => [r.day, r]));
    const series: RevenueDay[] = [];
    for (let i = 0; i < days; i++) {
      const date = fmtDay(new Date(from.getTime() + i * DAY_MS));
      const r = byDay.get(date);
      series.push({
        date,
        orders: r?.orders ?? 0,
        revenueVnd: vndToJson(r?.revenue ?? 0n),
        costVnd: m && r?.cost != null ? vndToJson(r.cost) : null,
        profitVnd: m && r?.profit != null ? vndToJson(r.profit) : null,
        marginPct: m && r ? pct(r.profit, r.costed_revenue) : null,
      });
    }

    const cur = curRows;
    return {
      from: fmtDay(from),
      to: fmtDay(toDay),
      days,
      channel,
      profitVisible: m,
      current: this.summary(cur, m),
      previous: this.summary(prevRows, m),
      series,
      byCategory: cats.map((c) => ({
        categoryId: c.category_id,
        name: c.name,
        revenueVnd: vndToJson(c.revenue),
      })),
      topProducts: prods.map((p) => ({
        productId: p.product_id,
        name: p.name,
        revenueVnd: vndToJson(p.revenue),
        profitVnd: m && p.profit !== null ? vndToJson(p.profit) : null,
        marginPct: m ? pct(p.profit, p.costed_revenue) : null,
      })),
      deductions: {
        costOfGoodsVnd: m && cur.cost !== null ? vndToJson(cur.cost) : null,
        discountVnd: vndToJson(cur.discount),
        returnsVnd: vndToJson(returns[0]?.total ?? 0n),
        returnedOrders: returns[0]?.orders ?? 0,
      },
    };
  }

  private async aggregate(
    from: Date,
    to: Date,
    channel: RevenueChannel | null,
    excluded: string[],
  ): Promise<AggRow> {
    const rows = await this.prisma.$queryRaw<AggRow[]>`
      SELECT COUNT(*)::int AS orders,
             COALESCE(SUM(o.subtotal_vnd - o.discount_vnd), 0)::bigint AS revenue,
             COALESCE(SUM(o.discount_vnd), 0)::bigint AS discount,
             SUM(f.cost_snapshot_vnd)::bigint AS cost,
             SUM(CASE WHEN f.cost_snapshot_vnd IS NOT NULL
                      THEN o.subtotal_vnd - o.discount_vnd - f.cost_snapshot_vnd END)::bigint AS profit,
             COUNT(f.cost_snapshot_vnd)::int AS costed_orders,
             SUM(CASE WHEN f.cost_snapshot_vnd IS NOT NULL
                      THEN o.subtotal_vnd - o.discount_vnd END)::bigint AS costed_revenue
        FROM orders o LEFT JOIN order_financials f ON f.order_id = o.id
       WHERE o.is_test = false
         AND o.status::text <> ALL(${excluded}::text[])
         AND (${channel}::text IS NULL OR o.channel::text = ${channel}::text)
         AND o.created_at >= ${from} AND o.created_at < ${to}`;
    return (
      rows[0] ?? {
        orders: 0,
        revenue: 0n,
        discount: 0n,
        cost: null,
        profit: null,
        costed_orders: 0,
        costed_revenue: null,
      }
    );
  }

  private summary(r: AggRow, withMargin: boolean): RevenueSummary {
    return {
      revenueVnd: vndToJson(r.revenue),
      orders: r.orders,
      avgOrderVnd: r.orders > 0 ? Math.round(Number(r.revenue) / r.orders) : 0,
      grossProfitVnd: withMargin && r.profit !== null ? vndToJson(r.profit) : null,
      marginPct: withMargin ? pct(r.profit, r.costed_revenue) : null,
      costedOrders: r.costed_orders,
    };
  }
}
