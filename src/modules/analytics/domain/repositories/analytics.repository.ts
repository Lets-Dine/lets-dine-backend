import { PrismaTransaction } from "../../../../common/prisma";
import {
  ICategoryRevenue,
  IOrderTypeTotals,
  IDishSales,
  IOrderWindowTotals,
  IPrepTime,
  ITableTurnover,
  IWeekdayHourCell,
  IUpsellBreakdown,
  IWaiterPerformance,
} from "../interfaces/analytics-report.interface";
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
} from "../interfaces/analytics.interface";

import { ILapsedRegular, IOrderTypeAttachment, ISetupFacts, ITableQrUsage } from "../interfaces/insights.interface";

export interface AnalyticsFetchOptions {
  tx?: PrismaTransaction;
  /** How many dishes the performance table returns. */
  dishLimit?: number;
}

export abstract class AnalyticsRepository {
  abstract fetchOrderSummary(scope: IAnalyticsScope, range: IAnalyticsRange, options?: AnalyticsFetchOptions): Promise<IOrderSummary>;
  abstract fetchDishPerformance(
    scope: IAnalyticsScope,
    range: IAnalyticsRange,
    options?: AnalyticsFetchOptions
  ): Promise<IDishPerformance[]>;
  abstract fetchFeedbackSummary(scope: IAnalyticsScope, range: IAnalyticsRange, options?: AnalyticsFetchOptions): Promise<IFeedbackSummary>;
  abstract fetchBusiestHours(scope: IAnalyticsScope, range: IAnalyticsRange, options?: AnalyticsFetchOptions): Promise<IHourlyOrders[]>;
  abstract fetchRevenueComparison(
    scope: IAnalyticsScope,
    currentRange: IAnalyticsRange,
    previousRange: IAnalyticsRange,
    options?: AnalyticsFetchOptions
  ): Promise<IRevenueTotals>;
  abstract fetchOrderComparison(
    scope: IAnalyticsScope,
    currentRange: IAnalyticsRange,
    previousRange: IAnalyticsRange,
    options?: AnalyticsFetchOptions
  ): Promise<IOrderComparisonTotals>;
  /** §31 — units served in the range, ranked highest-first (counted when handed over, not when paid). */
  abstract fetchTopSellingDishes(
    scope: IAnalyticsScope,
    range: IAnalyticsRange,
    options?: AnalyticsFetchOptions
  ): Promise<ITopSellingDish[]>;
  /** One row per branch in scope, highest revenue first — branches with no orders in the range still appear. */
  abstract fetchBranchPerformance(
    scope: IAnalyticsScope,
    range: IAnalyticsRange,
    options?: AnalyticsFetchOptions
  ): Promise<IBranchPerformance[]>;
  /**
   * Settled revenue grouped into restaurant-local days or months, in one pass over `payments`.
   * Buckets with no payments are not returned — the caller owns the empty slots.
   */
  abstract fetchRevenueByBucket(
    scope: IAnalyticsScope,
    range: IAnalyticsRange,
    granularity: RevenueTrendGranularity,
    timeZone: string,
    options?: AnalyticsFetchOptions
  ): Promise<IRevenueBucket[]>;
  /** Revenue, cost and spend for one branch over `range` — the raw figures behind the profit and loss statement. */
  abstract fetchProfitLossFigures(
    scope: IAnalyticsScope,
    range: IAnalyticsRange,
    options?: AnalyticsFetchOptions
  ): Promise<IProfitLossFigures>;

  /** Both windows' order counts in one scan. `previous.to` must equal `current.from`. */
  abstract fetchOrderWindowTotals(
    scope: IAnalyticsScope,
    current: IAnalyticsRange,
    previous: IAnalyticsRange,
    options?: AnalyticsFetchOptions
  ): Promise<{ current: IOrderWindowTotals; previous: IOrderWindowTotals }>;
  /** Units on SERVED lines of orders placed in the range. */
  abstract fetchDishesServed(scope: IAnalyticsScope, range: IAnalyticsRange, options?: AnalyticsFetchOptions): Promise<number>;
  /** Non-cancelled orders per ISO weekday and restaurant-local hour; empty cells are not returned. */
  abstract fetchWeekdayHourOrders(
    scope: IAnalyticsScope,
    range: IAnalyticsRange,
    timeZone: string,
    options?: AnalyticsFetchOptions
  ): Promise<IWeekdayHourCell[]>;
  /** Non-cancelled orders and their totals per order type; a type with no orders is not returned. */
  abstract fetchOrderTypeTotals(
    scope: IAnalyticsScope,
    range: IAnalyticsRange,
    options?: AnalyticsFetchOptions
  ): Promise<IOrderTypeTotals[]>;
  /** Items (and their value) diners added from a suggestion on non-cancelled orders; zero when none. */
  abstract fetchUpsellTotals(
    scope: IAnalyticsScope,
    range: IAnalyticsRange,
    options?: AnalyticsFetchOptions
  ): Promise<{ items: number; revenue: number }>;
  /** Orders, and what suggestions added to them, split by where the suggestion was made. */
  abstract fetchUpsellBreakdown(scope: IAnalyticsScope, range: IAnalyticsRange, options?: AnalyticsFetchOptions): Promise<IUpsellBreakdown>;
  /** Staff who added lines to non-cancelled orders in the window, highest revenue first. Diner-placed lines have no staff member and are not counted. */
  abstract fetchWaiterPerformance(
    scope: IAnalyticsScope,
    range: IAnalyticsRange,
    options?: AnalyticsFetchOptions
  ): Promise<IWaiterPerformance[]>;
  /** Item revenue by menu category, largest first. */
  abstract fetchCategoryRevenue(
    scope: IAnalyticsScope,
    range: IAnalyticsRange,
    options?: AnalyticsFetchOptions
  ): Promise<ICategoryRevenue[]>;
  /** Dine-in tables, highest completed revenue first. */
  abstract fetchTableTurnover(
    scope: IAnalyticsScope,
    range: IAnalyticsRange,
    limit: number,
    options?: AnalyticsFetchOptions
  ): Promise<ITableTurnover[]>;
  /** Accepted → ready, over dish lines currently sitting at READY (an item keeps only its latest status time). */
  abstract fetchPrepTimes(scope: IAnalyticsScope, range: IAnalyticsRange, options?: AnalyticsFetchOptions): Promise<IPrepTime>;
  /** Every non-archived dish (plus archived ones that sold in the range) with its units, revenue and all-time rating. */
  abstract fetchDishSales(scope: IAnalyticsScope, range: IAnalyticsRange, options?: AnalyticsFetchOptions): Promise<IDishSales[]>;
  /** What the restaurant has and hasn't set up — config facts only, no sales. */
  abstract fetchSetupFacts(scope: IAnalyticsScope, options?: AnalyticsFetchOptions): Promise<ISetupFacts>;
  /** Customers with at least `minOrders` orders whose latest one fell in [since, before), biggest spenders first. */
  abstract fetchLapsedRegulars(
    scope: IAnalyticsScope,
    window: { since: Date; before: Date; minOrders: number },
    options?: AnalyticsFetchOptions
  ): Promise<ILapsedRegular[]>;
  /** Non-cancelled orders per order type, and how many have a customer attached. */
  abstract fetchOrderAttachment(
    scope: IAnalyticsScope,
    range: IAnalyticsRange,
    options?: AnalyticsFetchOptions
  ): Promise<IOrderTypeAttachment[]>;
  /** Every active table with its dine-in orders in the range and how many came from the diner's own QR order. */
  abstract fetchTableQrUsage(scope: IAnalyticsScope, range: IAnalyticsRange, options?: AnalyticsFetchOptions): Promise<ITableQrUsage[]>;
}
