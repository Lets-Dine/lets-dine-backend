import { Injectable } from "@nestjs/common";
import { OrderItemStatus, OrderStatus, Prisma } from "@prisma/client";
import { PrismaService } from "../../../../common/prisma";
import {
  IAnalyticsRange,
  IAnalyticsScope,
  IBranchPerformance,
  IDishPerformance,
  IFeedbackSummary,
  IHourlyOrders,
  IOrderComparisonTotals,
  IOrderSummary,
  IProfitLossFigures,
  IRevenueBucket,
  IRevenueTotals,
  RevenueTrendGranularity,
  ITopSellingDish,
} from "../../domain/interfaces/analytics.interface";
import {
  ICategoryRevenue,
  IDishSales,
  IOrderTypeTotals,
  IUpsellBreakdown,
  IWaiterPerformance,
  IOrderWindowTotals,
  IPrepTime,
  ITableTurnover,
  IWeekdayHourCell,
} from "../../domain/interfaces/analytics-report.interface";
import { ILapsedRegular, IOrderTypeAttachment, ISetupFacts, ITableQrUsage } from "../../domain/interfaces/insights.interface";
import { AnalyticsFetchOptions, AnalyticsRepository } from "../../domain/repositories/analytics.repository";

const DEFAULT_DISH_LIMIT = 20;
const TOP_TAGS_LIMIT = 6;

/**
 * §31. Line-level revenue is summed in memory because the sum of
 * `unit_price * quantity` is not something Prisma's aggregate API can express;
 * swap these two reads for a SQL rollup (or a nightly materialised table) once a
 * restaurant's month no longer fits comfortably in one query.
 */
@Injectable()
class AnalyticsRepositoryImpl implements AnalyticsRepository {
  constructor(private prisma: PrismaService) {}

  async fetchOrderSummary(scope: IAnalyticsScope, range: IAnalyticsRange, options?: AnalyticsFetchOptions): Promise<IOrderSummary> {
    const prisma = options?.tx ?? this.prisma;
    const where = this.ordersWhere(scope, range);

    const [counts, revenue] = await Promise.all([
      prisma.order.groupBy({ by: ["status"], where, _count: { _all: true } }),
      prisma.order.aggregate({
        where: { ...where, status: OrderStatus.COMPLETED },
        _sum: { total: true, subtotal: true, serviceCharge: true, tax: true, discount: true },
        _count: { _all: true },
      }),
    ]);

    const total = counts.reduce((sum, row) => sum + row._count._all, 0);
    const completed = revenue._count._all;
    const cancelled = counts.find(row => row.status === OrderStatus.CANCELLED)?._count._all ?? 0;
    const grossRevenue = revenue._sum.total ?? 0;

    return {
      total,
      completed,
      cancelled,
      grossRevenue,
      netRevenue: revenue._sum.subtotal ?? 0,
      serviceCharge: revenue._sum.serviceCharge ?? 0,
      tax: revenue._sum.tax ?? 0,
      discount: revenue._sum.discount ?? 0,
      averageOrderValue: completed > 0 ? Math.round(grossRevenue / completed) : 0,
    };
  }

  async fetchDishPerformance(scope: IAnalyticsScope, range: IAnalyticsRange, options?: AnalyticsFetchOptions): Promise<IDishPerformance[]> {
    const prisma = options?.tx ?? this.prisma;

    const items = await prisma.orderItem.findMany({
      where: { order: { ...this.ordersWhere(scope, range), status: OrderStatus.COMPLETED } },
      select: { dishId: true, dishNameSnapshot: true, unitPrice: true, quantity: true },
    });

    const performance = new Map<string, IDishPerformance>();
    for (const item of items) {
      const row = performance.get(item.dishId) ?? {
        dishId: item.dishId,
        name: item.dishNameSnapshot,
        quantity: 0,
        revenue: 0,
        avgRating: null,
        ratingCount: 0,
      };
      row.quantity += item.quantity;
      row.revenue += item.unitPrice * item.quantity;
      performance.set(item.dishId, row);
    }

    const ranked = [...performance.values()].sort((a, b) => b.revenue - a.revenue).slice(0, options?.dishLimit ?? DEFAULT_DISH_LIMIT);

    const names = await prisma.dish.findMany({ where: { id: { in: ranked.map(row => row.dishId) } }, select: { id: true, name: true } });
    for (const { id, name } of names) ranked.find(row => row.dishId === id)!.name = name;

    const ratings = await prisma.dishReview.groupBy({
      by: ["dishId"],
      where: { ...this.reviewsWhere(scope), dishId: { in: ranked.map(row => row.dishId) }, isHidden: false },
      _avg: { overall: true },
      _count: { _all: true },
    });

    return ranked.map(row => {
      const rating = ratings.find(candidate => candidate.dishId === row.dishId);
      return {
        ...row,
        avgRating: rating?._avg.overall === null || rating === undefined ? null : Number(rating._avg.overall.toFixed(2)),
        ratingCount: rating?._count._all ?? 0,
      };
    });
  }

  async fetchFeedbackSummary(scope: IAnalyticsScope, range: IAnalyticsRange, options?: AnalyticsFetchOptions): Promise<IFeedbackSummary> {
    const prisma = options?.tx ?? this.prisma;
    const where: Prisma.DishReviewWhereInput = {
      ...this.reviewsWhere(scope),
      isHidden: false,
      createdAt: { gte: range.from, lte: range.to },
    };

    const [aggregate, distribution, recommends, tagRows] = await Promise.all([
      prisma.dishReview.aggregate({ where, _avg: { overall: true }, _count: { _all: true } }),
      prisma.dishReview.groupBy({ by: ["overall"], where, _count: { _all: true } }),
      prisma.dishReview.count({ where: { ...where, wouldOrderAgain: true } }),
      prisma.dishReviewTag.findMany({ where: { review: where }, select: { tag: { select: { label: true } } } }),
    ]);

    const ratingCount = aggregate._count._all;
    const buckets: [number, number, number, number, number] = [0, 0, 0, 0, 0];
    for (const row of distribution) {
      buckets[Math.min(4, Math.max(0, Math.round(row.overall) - 1))] += row._count._all;
    }

    const tagCounts = new Map<string, number>();
    for (const row of tagRows) {
      tagCounts.set(row.tag.label, (tagCounts.get(row.tag.label) ?? 0) + 1);
    }

    return {
      ratingCount,
      avgRating: aggregate._avg.overall === null ? null : Number(aggregate._avg.overall.toFixed(2)),
      recommendRate: ratingCount > 0 ? recommends / ratingCount : null,
      distribution: buckets,
      topTags: [...tagCounts.entries()]
        .map(([tag, count]) => ({ tag, count }))
        .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
        .slice(0, TOP_TAGS_LIMIT),
    };
  }

  async fetchBusiestHours(scope: IAnalyticsScope, range: IAnalyticsRange, options?: AnalyticsFetchOptions): Promise<IHourlyOrders[]> {
    const prisma = options?.tx ?? this.prisma;

    const orders = await prisma.order.findMany({
      where: { ...this.ordersWhere(scope, range), status: { not: OrderStatus.CANCELLED } },
      select: { createdAt: true },
    });

    const hours = new Array<number>(24).fill(0);
    for (const order of orders) {
      hours[order.createdAt.getUTCHours()] += 1;
    }

    return hours.map((count, hour) => ({ hour, orders: count }));
  }

  /** Revenue is cash actually collected (`paid_amount`) net of refunds — not the billed `total`, which counts unpaid credit sales. */
  async fetchRevenueComparison(
    scope: IAnalyticsScope,
    currentRange: IAnalyticsRange,
    previousRange: IAnalyticsRange,
    options?: AnalyticsFetchOptions
  ): Promise<IRevenueTotals> {
    const prisma = options?.tx ?? this.prisma;

    const [row] = await prisma.$queryRaw<{ current: bigint; previous: bigint }[]>`
      SELECT
        COALESCE(SUM(paid_amount - refunded_amount) FILTER (WHERE created_at >= ${currentRange.from} AND created_at < ${currentRange.to}), 0)::bigint AS current,
        COALESCE(SUM(paid_amount - refunded_amount) FILTER (WHERE created_at >= ${previousRange.from} AND created_at < ${previousRange.to}), 0)::bigint AS previous
      FROM payments
      WHERE restaurant_id = ${scope.restaurantId}::uuid
        AND (${scope.branchIds ?? null}::uuid[] IS NULL OR branch_id = ANY(${scope.branchIds ?? null}::uuid[]))
        AND created_at >= ${previousRange.from}
        AND created_at < ${currentRange.to}
    `;

    return { current: Number(row?.current ?? 0n), previous: Number(row?.previous ?? 0n) };
  }

  /**
   * One index range scan over `payments(restaurant_id, created_at)`, grouped in the database so only
   * the non-empty buckets come back. `created_at` is a UTC `timestamp`, so it is read as UTC and then
   * moved to the restaurant's wall clock before truncating — the range filter itself stays on the raw
   * column so the index is still used. `unit` and `format` are picked from fixed literals, never from input.
   */
  async fetchRevenueByBucket(
    scope: IAnalyticsScope,
    range: IAnalyticsRange,
    granularity: RevenueTrendGranularity,
    timeZone: string,
    options?: AnalyticsFetchOptions
  ): Promise<IRevenueBucket[]> {
    const prisma = options?.tx ?? this.prisma;
    const unit = Prisma.raw(granularity === "day" ? "'day'" : "'month'");
    const format = Prisma.raw(granularity === "day" ? "'YYYY-MM-DD'" : "'YYYY-MM'");

    const rows = await prisma.$queryRaw<{ key: string; revenue: bigint }[]>`
      SELECT
        to_char(date_trunc(${unit}, created_at AT TIME ZONE 'UTC' AT TIME ZONE ${timeZone}::text), ${format}) AS key,
        SUM(paid_amount - refunded_amount)::bigint AS revenue
      FROM payments
      WHERE restaurant_id = ${scope.restaurantId}::uuid
        AND (${scope.branchIds ?? null}::uuid[] IS NULL OR branch_id = ANY(${scope.branchIds ?? null}::uuid[]))
        AND created_at >= ${range.from}
        AND created_at < ${range.to}
      GROUP BY 1
    `;

    return rows.map(row => ({ key: row.key, revenue: Number(row.revenue) }));
  }

  /**
   * §31 — same single-scan shape as `fetchRevenueComparison`. Unlike
   * `payments`, `orders` has no `(restaurant_id, created_at)` index yet
   * (only `(restaurant_id, status)`), so this still walks every one of the
   * restaurant's orders in the combined window rather than a tight range
   * scan; add that index if this ever shows up as slow.
   */
  async fetchOrderComparison(
    scope: IAnalyticsScope,
    currentRange: IAnalyticsRange,
    previousRange: IAnalyticsRange,
    options?: AnalyticsFetchOptions
  ): Promise<IOrderComparisonTotals> {
    const prisma = options?.tx ?? this.prisma;

    const [row] = await prisma.$queryRaw<{ current: bigint; previous: bigint }[]>`
      SELECT
        COUNT(*) FILTER (WHERE created_at >= ${currentRange.from} AND created_at < ${currentRange.to})::bigint AS current,
        COUNT(*) FILTER (WHERE created_at >= ${previousRange.from} AND created_at < ${previousRange.to})::bigint AS previous
      FROM orders
      WHERE restaurant_id = ${scope.restaurantId}::uuid
        AND (${scope.branchIds ?? null}::uuid[] IS NULL OR branch_id = ANY(${scope.branchIds ?? null}::uuid[]))
        AND status <> ${OrderStatus.CANCELLED}::"OrderStatus"
        AND created_at >= ${previousRange.from}
        AND created_at < ${currentRange.to}
    `;

    return { current: Number(row?.current ?? 0n), previous: Number(row?.previous ?? 0n) };
  }

  /**
   * Units served in the range, ranked highest-first: a dish counts the moment it is handed over (its line goes
   * SERVED), not when the bill is paid — a table's tab can stay open for an hour after the food has gone out.
   * A line that was cancelled before it was served never counts.
   */
  async fetchTopSellingDishes(scope: IAnalyticsScope, range: IAnalyticsRange, options?: AnalyticsFetchOptions): Promise<ITopSellingDish[]> {
    const prisma = options?.tx ?? this.prisma;

    const items = await prisma.orderItem.findMany({
      where: { status: OrderItemStatus.SERVED, statusUpdatedAt: { gte: range.from, lt: range.to }, order: this.scopeWhere(scope) },
      select: { dishId: true, dishNameSnapshot: true, unitPrice: true, quantity: true },
    });

    const dishes = new Map<string, ITopSellingDish>();
    for (const item of items) {
      const row = dishes.get(item.dishId) ?? { dishId: item.dishId, dishName: item.dishNameSnapshot, orderCount: 0, totalAmount: 0 };
      row.orderCount += item.quantity;
      row.totalAmount += item.unitPrice * item.quantity;
      dishes.set(item.dishId, row);
    }

    // The snapshot is the name at order time; the board should show what the dish is called now.
    const current = await prisma.dish.findMany({ where: { id: { in: [...dishes.keys()] } }, select: { id: true, name: true } });
    for (const { id, name } of current) dishes.get(id)!.dishName = name;

    return [...dishes.values()].sort((a, b) => b.orderCount - a.orderCount);
  }

  async fetchBranchPerformance(
    scope: IAnalyticsScope,
    range: IAnalyticsRange,
    options?: AnalyticsFetchOptions
  ): Promise<IBranchPerformance[]> {
    const prisma = options?.tx ?? this.prisma;
    const where = this.ordersWhere(scope, range);

    const [branches, counts, revenue] = await Promise.all([
      prisma.branch.findMany({
        where: { restaurantId: scope.restaurantId, ...(scope.branchIds && { id: { in: scope.branchIds } }) },
        select: { id: true, name: true },
      }),
      prisma.order.groupBy({ by: ["branchId", "status"], where, _count: { _all: true } }),
      prisma.order.groupBy({ by: ["branchId"], where: { ...where, status: OrderStatus.COMPLETED }, _sum: { total: true } }),
    ]);

    return branches
      .map(branch => {
        const own = counts.filter(row => row.branchId === branch.id);
        const completed = own.find(row => row.status === OrderStatus.COMPLETED)?._count._all ?? 0;
        const cancelled = own.find(row => row.status === OrderStatus.CANCELLED)?._count._all ?? 0;
        const grossRevenue = revenue.find(row => row.branchId === branch.id)?._sum.total ?? 0;
        return {
          branchId: branch.id,
          branchName: branch.name,
          orders: own.reduce((sum, row) => sum + row._count._all, 0),
          completed,
          cancelled,
          grossRevenue,
          averageOrderValue: completed > 0 ? Math.round(grossRevenue / completed) : 0,
        };
      })
      .sort((a, b) => b.grossRevenue - a.grossRevenue || a.branchName.localeCompare(b.branchName));
  }

  /*
   * ── Report aggregates ──────────────────────────────────────────────────────────────────────────
   * Each of these is one grouped query: the database does the counting, only the finished rows travel.
   * They lean on `orders(restaurant_id, created_at DESC)` and `order_items(order_id)`. `created_at` is a UTC
   * `timestamp`, so the range filters stay on the raw column (index-friendly) and only the grouping key is
   * moved to the restaurant's wall clock. Aliases passed to `scopeSql` are fixed literals, never input.
   */

  async fetchOrderWindowTotals(
    scope: IAnalyticsScope,
    current: IAnalyticsRange,
    previous: IAnalyticsRange,
    options?: AnalyticsFetchOptions
  ): Promise<{ current: IOrderWindowTotals; previous: IOrderWindowTotals }> {
    const prisma = options?.tx ?? this.prisma;
    const cancelled = Prisma.sql`${OrderStatus.CANCELLED}::"OrderStatus"`;
    const completed = Prisma.sql`${OrderStatus.COMPLETED}::"OrderStatus"`;

    // The two windows are adjacent, so one scan over both is split by which side of `current.from` a row falls on.
    const rows = await prisma.$queryRaw<
      { is_current: boolean; orders: number; cancelled: number; completed: number; completed_total: bigint }[]
    >`
      SELECT
        (created_at >= ${current.from}) AS is_current,
        (COUNT(*) FILTER (WHERE status <> ${cancelled}))::int AS orders,
        (COUNT(*) FILTER (WHERE status = ${cancelled}))::int AS cancelled,
        (COUNT(*) FILTER (WHERE status = ${completed}))::int AS completed,
        COALESCE(SUM(total) FILTER (WHERE status = ${completed}), 0)::bigint AS completed_total
      FROM orders
      WHERE ${this.scopeSql("orders", scope)}
        AND created_at >= ${previous.from}
        AND created_at < ${current.to}
      GROUP BY 1
    `;

    const empty: IOrderWindowTotals = { orders: 0, cancelled: 0, completed: 0, completedTotal: 0 };
    const read = (isCurrent: boolean): IOrderWindowTotals => {
      const row = rows.find(candidate => candidate.is_current === isCurrent);
      return row
        ? { orders: row.orders, cancelled: row.cancelled, completed: row.completed, completedTotal: Number(row.completed_total) }
        : empty;
    };
    return { current: read(true), previous: read(false) };
  }

  async fetchDishesServed(scope: IAnalyticsScope, range: IAnalyticsRange, options?: AnalyticsFetchOptions): Promise<number> {
    const prisma = options?.tx ?? this.prisma;

    const [row] = await prisma.$queryRaw<{ units: bigint }[]>`
      SELECT COALESCE(SUM(oi.quantity), 0)::bigint AS units
      FROM orders o
      JOIN order_items oi ON oi.order_id = o.id
      WHERE ${this.scopeSql("o", scope)}
        AND o.status <> ${OrderStatus.CANCELLED}::"OrderStatus"
        AND o.created_at >= ${range.from} AND o.created_at < ${range.to}
        AND oi.status = ${OrderItemStatus.SERVED}::"OrderItemStatus"
    `;

    return Number(row?.units ?? 0n);
  }

  async fetchWeekdayHourOrders(
    scope: IAnalyticsScope,
    range: IAnalyticsRange,
    timeZone: string,
    options?: AnalyticsFetchOptions
  ): Promise<IWeekdayHourCell[]> {
    const prisma = options?.tx ?? this.prisma;

    return prisma.$queryRaw<IWeekdayHourCell[]>`
      SELECT
        EXTRACT(ISODOW FROM local_at)::int AS weekday,
        EXTRACT(HOUR FROM local_at)::int AS hour,
        COUNT(*)::int AS orders
      FROM (
        SELECT created_at AT TIME ZONE 'UTC' AT TIME ZONE ${timeZone}::text AS local_at
        FROM orders
        WHERE ${this.scopeSql("orders", scope)}
          AND status <> ${OrderStatus.CANCELLED}::"OrderStatus"
          AND created_at >= ${range.from} AND created_at < ${range.to}
      ) placed
      GROUP BY 1, 2
    `;
  }

  async fetchOrderTypeTotals(scope: IAnalyticsScope, range: IAnalyticsRange, options?: AnalyticsFetchOptions): Promise<IOrderTypeTotals[]> {
    const prisma = options?.tx ?? this.prisma;

    const rows = await prisma.$queryRaw<{ order_type: string; orders: number; total: bigint }[]>`
      SELECT order_type::text AS order_type, COUNT(*)::int AS orders, COALESCE(SUM(total), 0)::bigint AS total
      FROM orders
      WHERE ${this.scopeSql("orders", scope)}
        AND status <> ${OrderStatus.CANCELLED}::"OrderStatus"
        AND created_at >= ${range.from} AND created_at < ${range.to}
      GROUP BY 1
      ORDER BY orders DESC
    `;

    return rows.map(row => ({ orderType: row.order_type, orders: row.orders, total: Number(row.total) }));
  }

  async fetchUpsellTotals(
    scope: IAnalyticsScope,
    range: IAnalyticsRange,
    options?: AnalyticsFetchOptions
  ): Promise<{ items: number; revenue: number }> {
    const prisma = options?.tx ?? this.prisma;

    const [row] = await prisma.$queryRaw<{ items: bigint; revenue: bigint }[]>`
      SELECT COALESCE(SUM(oi.quantity), 0)::bigint AS items, COALESCE(SUM(oi.unit_price * oi.quantity), 0)::bigint AS revenue
      FROM orders o
      JOIN order_items oi ON oi.order_id = o.id
      WHERE ${this.scopeSql("o", scope)}
        AND o.status <> ${OrderStatus.CANCELLED}::"OrderStatus"
        AND oi.status <> 'CANCELLED'
        AND oi.upsell_source IS NOT NULL
        AND o.created_at >= ${range.from} AND o.created_at < ${range.to}
    `;

    return { items: Number(row.items), revenue: Number(row.revenue) };
  }

  async fetchUpsellBreakdown(scope: IAnalyticsScope, range: IAnalyticsRange, options?: AnalyticsFetchOptions): Promise<IUpsellBreakdown> {
    const prisma = options?.tx ?? this.prisma;
    const live = Prisma.sql`${this.scopeSql("o", scope)}
      AND o.status <> ${OrderStatus.CANCELLED}::"OrderStatus"
      AND o.created_at >= ${range.from} AND o.created_at < ${range.to}`;

    const [[total], [all], rows] = await Promise.all([
      prisma.$queryRaw<{ orders: number }[]>`SELECT COUNT(*)::int AS orders FROM orders o WHERE ${live}`,
      prisma.$queryRaw<{ orders: number; items: bigint; revenue: bigint }[]>`
        SELECT COUNT(DISTINCT o.id)::int AS orders, COALESCE(SUM(oi.quantity), 0)::bigint AS items, COALESCE(SUM(oi.unit_price * oi.quantity), 0)::bigint AS revenue
        FROM orders o JOIN order_items oi ON oi.order_id = o.id
        WHERE ${live} AND oi.status <> 'CANCELLED' AND oi.upsell_source IS NOT NULL`,
      prisma.$queryRaw<{ source: string; orders: number; items: bigint; revenue: bigint }[]>`
        SELECT oi.upsell_source AS source, COUNT(DISTINCT o.id)::int AS orders, SUM(oi.quantity)::bigint AS items, SUM(oi.unit_price * oi.quantity)::bigint AS revenue
        FROM orders o JOIN order_items oi ON oi.order_id = o.id
        WHERE ${live} AND oi.status <> 'CANCELLED' AND oi.upsell_source IS NOT NULL
        GROUP BY 1 ORDER BY revenue DESC`,
    ]);

    return {
      totalOrders: total.orders,
      orders: all.orders,
      items: Number(all.items),
      revenue: Number(all.revenue),
      bySource: rows.map(r => ({ source: r.source, orders: r.orders, items: Number(r.items), revenue: Number(r.revenue) })),
    };
  }

  async fetchWaiterPerformance(
    scope: IAnalyticsScope,
    range: IAnalyticsRange,
    options?: AnalyticsFetchOptions
  ): Promise<IWaiterPerformance[]> {
    const prisma = options?.tx ?? this.prisma;

    const rows = await prisma.$queryRaw<
      {
        member_id: string;
        name: string;
        orders: number;
        items: bigint;
        revenue: bigint;
        upsell_orders: number;
        upsell_items: bigint;
        upsell_revenue: bigint;
      }[]
    >`
      SELECT m.id::text AS member_id, u.name,
        COUNT(DISTINCT o.id)::int AS orders,
        SUM(oi.quantity)::bigint AS items,
        SUM(oi.unit_price * oi.quantity)::bigint AS revenue,
        (COUNT(DISTINCT o.id) FILTER (WHERE oi.upsell_source IS NOT NULL))::int AS upsell_orders,
        COALESCE(SUM(oi.quantity) FILTER (WHERE oi.upsell_source IS NOT NULL), 0)::bigint AS upsell_items,
        COALESCE(SUM(oi.unit_price * oi.quantity) FILTER (WHERE oi.upsell_source IS NOT NULL), 0)::bigint AS upsell_revenue
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      JOIN restaurant_members m ON m.id = oi.added_by_member_id
      JOIN users u ON u.id = m.user_id
      WHERE ${this.scopeSql("o", scope)}
        AND o.status <> ${OrderStatus.CANCELLED}::"OrderStatus"
        AND oi.status <> 'CANCELLED'
        AND oi.created_at >= ${range.from} AND oi.created_at < ${range.to}
      GROUP BY m.id, u.name
      ORDER BY revenue DESC
    `;

    return rows.map(r => ({
      memberId: r.member_id,
      name: r.name,
      orders: r.orders,
      items: Number(r.items),
      revenue: Number(r.revenue),
      upsellOrders: r.upsell_orders,
      upsellItems: Number(r.upsell_items),
      upsellRevenue: Number(r.upsell_revenue),
    }));
  }

  async fetchCategoryRevenue(scope: IAnalyticsScope, range: IAnalyticsRange, options?: AnalyticsFetchOptions): Promise<ICategoryRevenue[]> {
    const prisma = options?.tx ?? this.prisma;

    const rows = await prisma.$queryRaw<{ category_id: string; name: string; emoji: string; revenue: bigint; units: bigint }[]>`
      SELECT
        c.id::text AS category_id,
        c.name,
        c.emoji,
        SUM(oi.unit_price * oi.quantity)::bigint AS revenue,
        SUM(oi.quantity)::bigint AS units
      FROM orders o
      JOIN order_items oi ON oi.order_id = o.id
      JOIN dishes d ON d.id = oi.dish_id
      JOIN menu_categories c ON c.id = d.category_id
      WHERE ${this.scopeSql("o", scope)}
        AND o.status <> ${OrderStatus.CANCELLED}::"OrderStatus"
        AND oi.status <> ${OrderItemStatus.CANCELLED}::"OrderItemStatus"
        AND o.created_at >= ${range.from} AND o.created_at < ${range.to}
      GROUP BY c.id, c.name, c.emoji
      ORDER BY revenue DESC
    `;

    return rows.map(row => ({
      categoryId: row.category_id,
      name: row.name,
      emoji: row.emoji,
      revenue: Number(row.revenue),
      units: Number(row.units),
    }));
  }

  async fetchTableTurnover(
    scope: IAnalyticsScope,
    range: IAnalyticsRange,
    limit: number,
    options?: AnalyticsFetchOptions
  ): Promise<ITableTurnover[]> {
    const prisma = options?.tx ?? this.prisma;
    const completed = Prisma.sql`${OrderStatus.COMPLETED}::"OrderStatus"`;

    const rows = await prisma.$queryRaw<
      { table_id: string; name: string; orders: number; revenue: bigint; average_minutes: number | null }[]
    >`
      SELECT
        t.id::text AS table_id,
        t.name,
        COUNT(*)::int AS orders,
        COALESCE(SUM(o.total) FILTER (WHERE o.status = ${completed}), 0)::bigint AS revenue,
        (AVG(EXTRACT(EPOCH FROM (o.completed_at - o.created_at)) / 60.0)
          FILTER (WHERE o.status = ${completed} AND o.completed_at IS NOT NULL))::float8 AS average_minutes
      FROM orders o
      JOIN dining_tables t ON t.id = o.table_id
      WHERE ${this.scopeSql("o", scope)}
        AND o.status <> ${OrderStatus.CANCELLED}::"OrderStatus"
        AND o.created_at >= ${range.from} AND o.created_at < ${range.to}
      GROUP BY t.id, t.name
      ORDER BY revenue DESC, orders DESC
      LIMIT ${limit}
    `;

    return rows.map(row => ({
      tableId: row.table_id,
      name: row.name,
      orders: row.orders,
      revenue: Number(row.revenue),
      averageMinutes: row.average_minutes,
    }));
  }

  async fetchPrepTimes(scope: IAnalyticsScope, range: IAnalyticsRange, options?: AnalyticsFetchOptions): Promise<IPrepTime> {
    const prisma = options?.tx ?? this.prisma;

    // Measured from per-dish stage timestamps (preparing_at, ready_at, served_at), falling back to
    // status_updated_at on still-READY legacy lines that predate those columns.
    const lines = Prisma.sql`
      SELECT oi.dish_id, oi.dish_name_snapshot AS name,
             CASE
               WHEN COALESCE(oi.ready_at, CASE WHEN oi.status = ${OrderItemStatus.READY}::"OrderItemStatus" THEN oi.status_updated_at END) IS NOT NULL
                AND COALESCE(oi.preparing_at, o.accepted_at) IS NOT NULL
                AND COALESCE(oi.ready_at, CASE WHEN oi.status = ${OrderItemStatus.READY}::"OrderItemStatus" THEN oi.status_updated_at END) >= COALESCE(oi.preparing_at, o.accepted_at)
               THEN EXTRACT(EPOCH FROM (COALESCE(oi.ready_at, CASE WHEN oi.status = ${OrderItemStatus.READY}::"OrderItemStatus" THEN oi.status_updated_at END) - COALESCE(oi.preparing_at, o.accepted_at))) / 60.0
             END AS prep_min,
             CASE
               WHEN oi.preparing_at IS NOT NULL AND oi.preparing_at >= oi.created_at
               THEN EXTRACT(EPOCH FROM (oi.preparing_at - oi.created_at)) / 60.0
             END AS placed_to_prep,
             CASE
               WHEN oi.preparing_at IS NOT NULL AND oi.ready_at IS NOT NULL AND oi.ready_at >= oi.preparing_at
               THEN EXTRACT(EPOCH FROM (oi.ready_at - oi.preparing_at)) / 60.0
             END AS prep_to_ready,
             CASE
               WHEN oi.ready_at IS NOT NULL AND oi.served_at IS NOT NULL AND oi.served_at >= oi.ready_at
               THEN EXTRACT(EPOCH FROM (oi.served_at - oi.ready_at)) / 60.0
             END AS ready_to_served,
             CASE
               WHEN oi.served_at IS NOT NULL AND oi.served_at >= oi.created_at
               THEN EXTRACT(EPOCH FROM (oi.served_at - oi.created_at)) / 60.0
             END AS placed_to_served
      FROM orders o
      JOIN order_items oi ON oi.order_id = o.id
      WHERE ${this.scopeSql("o", scope)}
        AND o.status <> ${OrderStatus.CANCELLED}::"OrderStatus"
        AND oi.status <> ${OrderItemStatus.CANCELLED}::"OrderItemStatus"
        AND o.created_at >= ${range.from} AND o.created_at < ${range.to}`;

    const [overall, orderTotals, slowest] = await Promise.all([
      prisma.$queryRaw<
        {
          average: number | null;
          p90: number | null;
          samples: number;
          placed_to_prep_avg: number | null;
          placed_to_prep_n: number;
          prep_to_ready_avg: number | null;
          prep_to_ready_n: number;
          ready_to_served_avg: number | null;
          ready_to_served_n: number;
          placed_to_served_avg: number | null;
          placed_to_served_n: number;
        }[]
      >`
        WITH lines AS (${lines})
        SELECT AVG(prep_min)::float8 AS average,
               (percentile_disc(0.9) WITHIN GROUP (ORDER BY prep_min) FILTER (WHERE prep_min IS NOT NULL))::float8 AS p90,
               COUNT(prep_min)::int AS samples,
               AVG(placed_to_prep)::float8 AS placed_to_prep_avg,
               COUNT(placed_to_prep)::int AS placed_to_prep_n,
               AVG(prep_to_ready)::float8 AS prep_to_ready_avg,
               COUNT(prep_to_ready)::int AS prep_to_ready_n,
               AVG(ready_to_served)::float8 AS ready_to_served_avg,
               COUNT(ready_to_served)::int AS ready_to_served_n,
               AVG(placed_to_served)::float8 AS placed_to_served_avg,
               COUNT(placed_to_served)::int AS placed_to_served_n
        FROM lines`,
      prisma.$queryRaw<{ avg: number | null; n: number }[]>`
        SELECT AVG(EXTRACT(EPOCH FROM (o.completed_at - o.created_at)) / 60.0)::float8 AS avg,
               COUNT(*)::int AS n
        FROM orders o
        WHERE ${this.scopeSql("o", scope)}
          AND o.status = ${OrderStatus.COMPLETED}::"OrderStatus"
          AND o.completed_at IS NOT NULL
          AND o.completed_at >= o.created_at
          AND o.created_at >= ${range.from} AND o.created_at < ${range.to}`,
      prisma.$queryRaw<
        {
          dish_id: string;
          name: string;
          average: number;
          samples: number;
          placed_to_prep: number | null;
          prep_to_ready: number | null;
          ready_to_served: number | null;
        }[]
      >`
        WITH lines AS (${lines})
        SELECT dish_id::text AS dish_id,
               MIN(name) AS name,
               AVG(prep_min)::float8 AS average,
               COUNT(prep_min)::int AS samples,
               AVG(placed_to_prep)::float8 AS placed_to_prep,
               AVG(prep_to_ready)::float8 AS prep_to_ready,
               AVG(ready_to_served)::float8 AS ready_to_served
        FROM lines
        WHERE prep_min IS NOT NULL
        GROUP BY dish_id
        HAVING COUNT(prep_min) >= 1
        ORDER BY average DESC
        LIMIT 5`,
    ]);

    const row = overall[0];
    return {
      averageMinutes: row?.average ?? null,
      p90Minutes: row?.p90 ?? null,
      samples: row?.samples ?? 0,
      stages: {
        placedToPreparing: { averageMinutes: row?.placed_to_prep_avg ?? null, samples: row?.placed_to_prep_n ?? 0 },
        preparingToReady: { averageMinutes: row?.prep_to_ready_avg ?? null, samples: row?.prep_to_ready_n ?? 0 },
        readyToServed: { averageMinutes: row?.ready_to_served_avg ?? null, samples: row?.ready_to_served_n ?? 0 },
        placedToServed: { averageMinutes: row?.placed_to_served_avg ?? null, samples: row?.placed_to_served_n ?? 0 },
        placedToCompleted: { averageMinutes: orderTotals[0]?.avg ?? null, samples: orderTotals[0]?.n ?? 0 },
      },
      slowest: slowest.map(d => ({
        dishId: d.dish_id,
        name: d.name,
        averageMinutes: d.average,
        samples: d.samples,
        placedToPreparingMinutes: d.placed_to_prep,
        preparingToReadyMinutes: d.prep_to_ready,
        readyToServedMinutes: d.ready_to_served,
      })),
    };
  }

  async fetchDishSales(scope: IAnalyticsScope, range: IAnalyticsRange, options?: AnalyticsFetchOptions): Promise<IDishSales[]> {
    const prisma = options?.tx ?? this.prisma;
    const branchIds = scope.branchIds ?? null;

    // Ratings are all-time and visible-only, like the menu's own dish stats; sales are the window's.
    const rows = await prisma.$queryRaw<
      {
        dish_id: string;
        name: string;
        is_available: boolean;
        is_archived: boolean;
        units: number;
        revenue: bigint;
        avg_rating: number | null;
        rating_count: number;
        recommend_rate: number | null;
      }[]
    >`
      WITH sold AS (
        SELECT oi.dish_id, SUM(oi.quantity)::int AS units, SUM(oi.unit_price * oi.quantity)::bigint AS revenue
        FROM orders o
        JOIN order_items oi ON oi.order_id = o.id
        WHERE ${this.scopeSql("o", scope)}
          AND o.status <> ${OrderStatus.CANCELLED}::"OrderStatus"
          AND oi.status <> ${OrderItemStatus.CANCELLED}::"OrderItemStatus"
          AND o.created_at >= ${range.from} AND o.created_at < ${range.to}
        GROUP BY oi.dish_id
      ),
      rated AS (
        SELECT dish_id,
               AVG(overall)::float8 AS avg_rating,
               COUNT(*)::int AS rating_count,
               AVG(CASE WHEN would_order_again THEN 1.0 ELSE 0.0 END)::float8 AS recommend_rate
        FROM dish_reviews
        WHERE restaurant_id = ${scope.restaurantId}::uuid AND NOT is_hidden
        GROUP BY dish_id
      )
      SELECT d.id::text AS dish_id, d.name, d.is_available, d.is_archived,
             COALESCE(s.units, 0) AS units, COALESCE(s.revenue, 0)::bigint AS revenue,
             r.avg_rating, COALESCE(r.rating_count, 0) AS rating_count, r.recommend_rate
      FROM dishes d
      LEFT JOIN sold s ON s.dish_id = d.id
      LEFT JOIN rated r ON r.dish_id = d.id
      WHERE d.restaurant_id = ${scope.restaurantId}::uuid
        AND (${branchIds}::uuid[] IS NULL OR d.branch_id = ANY(${branchIds}::uuid[]))
        AND (NOT d.is_archived OR COALESCE(s.units, 0) > 0)
    `;

    return rows.map(row => ({
      dishId: row.dish_id,
      name: row.name,
      isAvailable: row.is_available,
      isArchived: row.is_archived,
      units: row.units,
      revenue: Number(row.revenue),
      avgRating: row.avg_rating === null ? null : Number(row.avg_rating.toFixed(2)),
      ratingCount: row.rating_count,
      recommendRate: row.recommend_rate,
    }));
  }

  async fetchSetupFacts(scope: IAnalyticsScope, options?: AnalyticsFetchOptions): Promise<ISetupFacts> {
    const prisma = options?.tx ?? this.prisma;
    const branchIds = scope.branchIds ?? null;

    const [dishes, ingredients, loyalty, paymentMethodCount, restaurant] = await Promise.all([
      prisma.$queryRaw<{ id: string; name: string; price: number; has_image: boolean; has_description: boolean; has_recipe: boolean }[]>`
        SELECT d.id::text AS id, d.name, d.price,
               COALESCE(btrim(d.image_url), '') <> '' AS has_image,
               btrim(d.description) <> '' AS has_description,
               (d.kind::text = 'COMBO' OR EXISTS (SELECT 1 FROM recipe_lines r WHERE r.dish_id = d.id)) AS has_recipe
        FROM dishes d
        WHERE d.restaurant_id = ${scope.restaurantId}::uuid
          AND (${branchIds}::uuid[] IS NULL OR d.branch_id = ANY(${branchIds}::uuid[]))
          AND NOT d.is_archived AND d.is_available
      `,
      prisma.$queryRaw<{ id: string; name: string }[]>`
        SELECT i.id::text AS id, i.name
        FROM ingredients i
        WHERE i.restaurant_id = ${scope.restaurantId}::uuid
          AND (${branchIds}::uuid[] IS NULL OR i.branch_id = ANY(${branchIds}::uuid[]))
          AND NOT i.is_archived
          AND EXISTS (SELECT 1 FROM recipe_lines r WHERE r.ingredient_id = i.id)
          AND NOT EXISTS (SELECT 1 FROM stock_lots l WHERE l.ingredient_id = i.id AND l.cost > 0)
      `,
      prisma.loyaltyProgram.findUnique({ where: { restaurantId: scope.restaurantId }, select: { enabled: true } }),
      prisma.paymentMethodConfig.count({ where: { restaurantId: scope.restaurantId, enabled: true, archivedAt: null } }),
      prisma.restaurant.findUnique({ where: { id: scope.restaurantId }, select: { openingHours: true } }),
    ]);

    return {
      dishes: dishes.map(row => ({
        id: row.id,
        name: row.name,
        price: row.price,
        hasImage: row.has_image,
        hasDescription: row.has_description,
        hasRecipe: row.has_recipe,
      })),
      ingredientsWithoutCost: ingredients.sort((a, b) => a.name.localeCompare(b.name)),
      loyaltyEnabled: loyalty?.enabled ?? false,
      paymentMethodCount,
      // `{}` or all-empty days is the same as never having set it.
      openingHours: (restaurant?.openingHours as Record<string, { open: string; close: string }[]> | null) ?? null,
      openingHoursSet: Object.values((restaurant?.openingHours as Record<string, unknown> | null) ?? {}).some(
        day => Array.isArray(day) && day.length > 0
      ),
    };
  }

  async fetchLapsedRegulars(
    scope: IAnalyticsScope,
    window: { since: Date; before: Date; minOrders: number },
    options?: AnalyticsFetchOptions
  ): Promise<ILapsedRegular[]> {
    const prisma = options?.tx ?? this.prisma;

    const rows = await prisma.$queryRaw<
      { customer_id: string; name: string; orders: number; spent: bigint; last_at: Date; total_matching: number }[]
    >`
      SELECT c.id::text AS customer_id, c.name, COUNT(*)::int AS orders,
             COALESCE(SUM(o.total), 0)::bigint AS spent, MAX(o.created_at) AS last_at,
             COUNT(*) OVER ()::int AS total_matching
      FROM orders o
      JOIN customers c ON c.id = o.customer_id
      WHERE ${this.scopeSql("o", scope)}
        AND o.status <> ${OrderStatus.CANCELLED}::"OrderStatus"
      GROUP BY c.id, c.name
      HAVING COUNT(*) >= ${window.minOrders}
         AND MAX(o.created_at) < ${window.before} AND MAX(o.created_at) >= ${window.since}
      ORDER BY spent DESC
      LIMIT 100
    `;

    return rows.map(row => ({
      customerId: row.customer_id,
      name: row.name,
      orders: row.orders,
      spent: Number(row.spent),
      lastOrderAt: row.last_at,
      totalMatching: row.total_matching,
    }));
  }

  async fetchOrderAttachment(
    scope: IAnalyticsScope,
    range: IAnalyticsRange,
    options?: AnalyticsFetchOptions
  ): Promise<IOrderTypeAttachment[]> {
    const prisma = options?.tx ?? this.prisma;

    const rows = await prisma.$queryRaw<{ order_type: string; orders: number; with_customer: number }[]>`
      SELECT order_type::text AS order_type, COUNT(*)::int AS orders, COUNT(customer_id)::int AS with_customer
      FROM orders
      WHERE ${this.scopeSql("orders", scope)}
        AND status <> ${OrderStatus.CANCELLED}::"OrderStatus"
        AND created_at >= ${range.from} AND created_at < ${range.to}
      GROUP BY order_type
    `;

    return rows.map(row => ({ orderType: row.order_type, orders: row.orders, withCustomer: row.with_customer }));
  }

  async fetchTableQrUsage(scope: IAnalyticsScope, range: IAnalyticsRange, options?: AnalyticsFetchOptions): Promise<ITableQrUsage[]> {
    const prisma = options?.tx ?? this.prisma;
    const branchIds = scope.branchIds ?? null;

    // A diner's own order has no line a staff member added; the till and a waiter's table add always leave one.
    const rows = await prisma.$queryRaw<{ table_id: string; name: string; orders: number; qr_orders: number }[]>`
      SELECT t.id::text AS table_id, t.name, COUNT(o.id)::int AS orders,
             COUNT(o.id) FILTER (
               WHERE NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = o.id AND oi.added_by_member_id IS NOT NULL)
             )::int AS qr_orders
      FROM dining_tables t
      LEFT JOIN orders o ON o.table_id = t.id
        AND o.order_type = 'DINE_IN'::"OrderType"
        AND o.status <> ${OrderStatus.CANCELLED}::"OrderStatus"
        AND o.created_at >= ${range.from} AND o.created_at < ${range.to}
      WHERE t.restaurant_id = ${scope.restaurantId}::uuid
        AND (${branchIds}::uuid[] IS NULL OR t.branch_id = ANY(${branchIds}::uuid[]))
        AND t.is_active
      GROUP BY t.id, t.name
    `;

    return rows.map(row => ({ tableId: row.table_id, name: row.name, orders: row.orders, qrOrders: row.qr_orders }));
  }

  /** `restaurant_id = … AND branch in scope` for a table aliased `alias` (a fixed literal, never input). */
  private scopeSql(alias: "orders" | "o", scope: IAnalyticsScope): Prisma.Sql {
    const table = Prisma.raw(alias);
    const branchIds = scope.branchIds ?? null;
    return Prisma.sql`${table}.restaurant_id = ${scope.restaurantId}::uuid AND (${branchIds}::uuid[] IS NULL OR ${table}.branch_id = ANY(${branchIds}::uuid[]))`;
  }

  /** `orders`/`payments` both carry `restaurantId` and `branchId` directly. */
  private scopeWhere(scope: IAnalyticsScope): { restaurantId: string; branchId?: { in: string[] } } {
    return { restaurantId: scope.restaurantId, ...(scope.branchIds && { branchId: { in: scope.branchIds } }) };
  }

  private ordersWhere(scope: IAnalyticsScope, range: IAnalyticsRange): Prisma.OrderWhereInput {
    return { ...this.scopeWhere(scope), createdAt: { gte: range.from, lte: range.to } };
  }

  /** A review has no branch of its own — it belongs to the branch of the order it rates. */
  private reviewsWhere(scope: IAnalyticsScope): Prisma.DishReviewWhereInput {
    return {
      restaurantId: scope.restaurantId,
      ...(scope.branchIds && { order: { branchId: { in: scope.branchIds } } }),
    };
  }

  /**
   * Expense rows named "stock" are purchases (cost reaches the statement through consumption instead) and
   * "refund" is already taken off revenue, so neither is spend. Matching is on the literal category the
   * postings write, case-insensitive; a hand-typed variant like "stocks" would count as spend.
   * ponytail: a marker column on Expense would replace the string match.
   */
  async fetchProfitLossFigures(
    scope: IAnalyticsScope,
    range: IAnalyticsRange,
    options?: AnalyticsFetchOptions
  ): Promise<IProfitLossFigures> {
    const prisma = options?.tx ?? this.prisma;
    const branchIds = scope.branchIds ?? null;

    const [sales, refunds, stock, waste, expenses] = await Promise.all([
      prisma.$queryRaw<{ sales: bigint; tax: bigint }[]>`
        SELECT COALESCE(SUM(total - tax), 0)::bigint AS sales, COALESCE(SUM(tax), 0)::bigint AS tax
        FROM payments
        WHERE restaurant_id = ${scope.restaurantId}::uuid
          AND (${branchIds}::uuid[] IS NULL OR branch_id = ANY(${branchIds}::uuid[]))
          AND created_at >= ${range.from} AND created_at < ${range.to}`,
      // A refund's amount includes the bill's tax, so scale it to the same net-of-tax basis as `sales`.
      prisma.$queryRaw<{ refunds: bigint }[]>`
        SELECT COALESCE(ROUND(SUM(r.amount::float8 * (p.total - p.tax) / NULLIF(p.total, 0))), 0)::bigint AS refunds
        FROM payment_refunds r
        JOIN payments p ON p.id = r.payment_id
        WHERE r.restaurant_id = ${scope.restaurantId}::uuid
          AND (${branchIds}::uuid[] IS NULL OR r.branch_id = ANY(${branchIds}::uuid[]))
          AND r.created_at >= ${range.from} AND r.created_at < ${range.to}`,
      // Stock at a past moment = quantity now − every movement since, valued at the average price paid for the
      // lots received by then. ponytail: average-cost, so price swings between the two ends show up as cost.
      prisma.$queryRaw<{ opening: number; closing: number; purchases: number; stock_out: number; unpriced: bigint }[]>`
        WITH ing AS (
          SELECT id, quantity FROM ingredients
          WHERE restaurant_id = ${scope.restaurantId}::uuid
            AND (${branchIds}::uuid[] IS NULL OR branch_id = ANY(${branchIds}::uuid[]))
        ),
        held AS (
          SELECT ing.id,
                 GREATEST(ing.quantity - COALESCE(SUM(m.delta), 0), 0) AS open_qty,
                 GREATEST(ing.quantity - COALESCE(SUM(m.delta) FILTER (WHERE m.created_at >= ${range.to}), 0), 0) AS close_qty
          FROM ing
          LEFT JOIN stock_movements m ON m.ingredient_id = ing.id AND m.created_at >= ${range.from}
          GROUP BY ing.id, ing.quantity
        ),
        price AS (
          SELECT ing.id,
                 (SUM(l.cost) FILTER (WHERE l.received_at < ${range.from} AND l.cost IS NOT NULL AND l.quantity > 0))::float8
                   / NULLIF(SUM(l.quantity) FILTER (WHERE l.received_at < ${range.from} AND l.cost IS NOT NULL AND l.quantity > 0), 0) AS open_unit,
                 (SUM(l.cost) FILTER (WHERE l.received_at < ${range.to} AND l.cost IS NOT NULL AND l.quantity > 0))::float8
                   / NULLIF(SUM(l.quantity) FILTER (WHERE l.received_at < ${range.to} AND l.cost IS NOT NULL AND l.quantity > 0), 0) AS close_unit,
                 COALESCE(SUM(l.cost) FILTER (WHERE NOT l.from_transfer AND l.received_at >= ${range.from} AND l.received_at < ${range.to}), 0) AS bought,
                 BOOL_OR(l.cost IS NULL AND NOT l.from_transfer AND l.received_at >= ${range.from} AND l.received_at < ${range.to}) AS bought_unpriced
          FROM ing LEFT JOIN stock_lots l ON l.ingredient_id = ing.id
          GROUP BY ing.id
        ),
        moved AS (
          SELECT m.ingredient_id AS id,
                 COALESCE(SUM(m.delta) FILTER (WHERE m.reason = 'TRANSFER_IN'), 0) AS qty_in,
                 COALESCE(SUM(-m.delta) FILTER (WHERE m.reason = 'TRANSFER_OUT'), 0) AS qty_out,
                 -- A supplier return takes the stock off at once and credits only what the supplier gave back.
                 COALESCE(SUM(m.cost) FILTER (WHERE m.reason = 'RETURN'), 0) AS refunded
          FROM stock_movements m JOIN ing ON ing.id = m.ingredient_id
          WHERE m.reason IN ('TRANSFER_IN', 'TRANSFER_OUT', 'RETURN') AND m.created_at >= ${range.from} AND m.created_at < ${range.to}
          GROUP BY m.ingredient_id
        )
        SELECT COALESCE(SUM(h.open_qty * COALESCE(p.open_unit, 0)), 0)::float8 AS opening,
               COALESCE(SUM(h.close_qty * COALESCE(p.close_unit, 0)), 0)::float8 AS closing,
               COALESCE(SUM(p.bought + COALESCE(g.qty_in, 0) * COALESCE(p.close_unit, 0)), 0)::float8 AS purchases,
               COALESCE(SUM(COALESCE(g.qty_out, 0) * COALESCE(p.close_unit, 0) + COALESCE(g.refunded, 0)), 0)::float8 AS stock_out,
               (COUNT(*) FILTER (WHERE (h.open_qty > 0 AND p.open_unit IS NULL) OR (h.close_qty > 0 AND p.close_unit IS NULL) OR p.bought_unpriced))::bigint AS unpriced
        FROM held h
        JOIN price p ON p.id = h.id
        LEFT JOIN moved g ON g.id = h.id`,
      prisma.$queryRaw<{ cost: bigint; unpriced: bigint }[]>`
        SELECT COALESCE(SUM(sm.waste_cost), 0)::bigint AS cost, (COUNT(*) FILTER (WHERE sm.waste_cost IS NULL))::bigint AS unpriced
        FROM stock_movements sm
        JOIN ingredients i ON i.id = sm.ingredient_id
        WHERE sm.reason = 'WASTE'
          AND i.restaurant_id = ${scope.restaurantId}::uuid
          AND (${branchIds}::uuid[] IS NULL OR i.branch_id = ANY(${branchIds}::uuid[]))
          AND sm.created_at >= ${range.from} AND sm.created_at < ${range.to}`,
      prisma.$queryRaw<{ category: string; amount: bigint }[]>`
        SELECT MIN(category) AS category, SUM(amount)::bigint AS amount
        FROM expenses
        WHERE restaurant_id = ${scope.restaurantId}::uuid
          AND (${branchIds}::uuid[] IS NULL OR branch_id = ANY(${branchIds}::uuid[]))
          AND kind = 'EXPENSE'
          AND lower(trim(category)) NOT IN ('stock', 'refund')
          AND transaction_date >= ${range.from} AND transaction_date < ${range.to}
        GROUP BY lower(trim(category))
        ORDER BY SUM(amount) DESC`,
    ]);

    return {
      sales: Number(sales[0].sales),
      tax: Number(sales[0].tax),
      refunds: Number(refunds[0].refunds),
      stockOpening: Math.round(stock[0].opening),
      stockClosing: Math.round(stock[0].closing),
      stockPurchases: Math.round(stock[0].purchases),
      stockOut: Math.round(stock[0].stock_out),
      unpricedItems: Number(stock[0].unpriced),
      waste: Number(waste[0].cost),
      wasteUnpricedCount: Number(waste[0].unpriced),
      expenses: expenses.map(e => ({ category: e.category, amount: Number(e.amount) })),
    };
  }
}

export default AnalyticsRepositoryImpl;
