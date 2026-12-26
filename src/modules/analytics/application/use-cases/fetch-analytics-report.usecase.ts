import { Injectable } from "@nestjs/common";
import { AuthEntity } from "../../../../common/interfaces";
import { EntitlementService } from "../../../billing/application/entitlement.service";
import { RestaurantRepository } from "../../../restaurants/domain/repositories/restaurant.repository";
import { IAnalyticsReport } from "../../domain/interfaces/analytics-report.interface";
import { AnalyticsRepository } from "../../domain/repositories/analytics.repository";
import {
  DAILY_REVENUE_DAYS,
  REPORT_TABLE_LIMIT,
  averageOrderValue,
  dailyRevenueStart,
  fillDailyRevenue,
  lastLocalDates,
  localDatesIn,
  rankDishes,
  toCategoryShares,
  toWeekdayGrid,
} from "../../domain/utils/build-analytics-report.util";
import { resolveAnalyticsScope } from "../../domain/utils/resolve-analytics-scope.util";
import { comparisonPercentageDiff, resolveComparisonRanges, resolveCustomRanges } from "../../domain/utils/resolve-comparison-range.util";
import { FetchAnalyticsReportQuery } from "../../interfaces/http/validations/fetch-analytics-report.validation";

/**
 * Everything the Analytics page shows, in one call. Each figure is its own grouped query run in parallel,
 * so the page never downloads orders to add them up — only finished rows come back. Boundaries are the
 * restaurant's own timezone, the same as the revenue and order comparison endpoints it sits beside.
 */
@Injectable()
export class FetchAnalyticsReportUsecase {
  constructor(
    private readonly analyticsRepository: AnalyticsRepository,
    private readonly restaurantRepository: RestaurantRepository,
    private readonly entitlementService: EntitlementService
  ) {}

  async execute(query: FetchAnalyticsReportQuery, authEntity: AuthEntity): Promise<IAnalyticsReport> {
    await this.entitlementService.assertFeature(authEntity.restaurantId, "analyticsFull");

    const timeZone = (await this.restaurantRepository.findById(authEntity.restaurantId))?.timezone ?? "UTC";
    const now = new Date();
    const { current, previous } =
      query.from && query.to ? resolveCustomRanges(query.from, query.to, timeZone) : resolveComparisonRanges(query.period, timeZone, now);
    const scope = resolveAnalyticsScope(authEntity, query.branchId);
    // Web keeps its fixed 30-day trend; `trend=range` (mobile) draws the selected window instead.
    const trend = query.trend === "range" ? current : { from: dailyRevenueStart(now, DAILY_REVENUE_DAYS), to: now };
    const dates = query.trend === "range" ? localDatesIn(current, timeZone) : lastLocalDates(now, timeZone, DAILY_REVENUE_DAYS);

    const [windows, revenue, dishesServed, dailyBuckets, cells, categories, orderTypes, tables, prep, dishSales, upsellNow, upsellBefore] =
      await Promise.all([
        this.analyticsRepository.fetchOrderWindowTotals(scope, current, previous),
        this.analyticsRepository.fetchRevenueComparison(scope, current, previous),
        this.analyticsRepository.fetchDishesServed(scope, current),
        this.analyticsRepository.fetchRevenueByBucket(scope, trend, "day", timeZone),
        this.analyticsRepository.fetchWeekdayHourOrders(scope, current, timeZone),
        this.analyticsRepository.fetchCategoryRevenue(scope, current),
        this.analyticsRepository.fetchOrderTypeTotals(scope, current),
        this.analyticsRepository.fetchTableTurnover(scope, current, REPORT_TABLE_LIMIT),
        this.analyticsRepository.fetchPrepTimes(scope, current),
        this.analyticsRepository.fetchDishSales(scope, current),
        this.analyticsRepository.fetchUpsellBreakdown(scope, current),
        this.analyticsRepository.fetchUpsellBreakdown(scope, previous),
      ]);

    const averageNow = averageOrderValue(windows.current);
    const averageBefore = averageOrderValue(windows.previous);

    return {
      period: query.period,
      range: current,
      summary: {
        revenue: { ...revenue, differencePercentage: comparisonPercentageDiff(revenue.current, revenue.previous) },
        orders: {
          current: windows.current.orders,
          previous: windows.previous.orders,
          differencePercentage: comparisonPercentageDiff(windows.current.orders, windows.previous.orders),
        },
        averageOrder: {
          current: averageNow,
          previous: averageBefore,
          differencePercentage: comparisonPercentageDiff(averageNow, averageBefore),
        },
        cancelled: {
          current: windows.current.cancelled,
          previous: windows.previous.cancelled,
          tickets: windows.current.orders + windows.current.cancelled,
        },
        dishesServed,
      },
      dailyRevenue: fillDailyRevenue(dates, dailyBuckets),
      weekdayHours: toWeekdayGrid(cells),
      categories: toCategoryShares(categories),
      orderTypes,
      tables,
      prep,
      dishes: rankDishes(dishSales),
      upsell: {
        orders: upsellNow.orders,
        items: upsellNow.items,
        revenue: upsellNow.revenue,
        bySource: upsellNow.bySource,
        attachRate: upsellNow.totalOrders > 0 ? upsellNow.orders / upsellNow.totalOrders : null,
        previousAttachRate: upsellBefore.totalOrders > 0 ? upsellBefore.orders / upsellBefore.totalOrders : null,
      },
    };
  }
}
