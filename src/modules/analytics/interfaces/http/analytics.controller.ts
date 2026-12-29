import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import { AbilityGuard, AuthGuard, AuthUser, CheckPolicies, checkPermissionRules } from "../../../../common/auth";
import { type AuthEntity, IHttpResponse } from "../../../../common/interfaces";
import { buildHttpResponse } from "../../../../common/utils";
import { FetchAnalyticsReportDto } from "../../application/dto/fetch-analytics-report.dto";
import { FetchAnalyticsDto } from "../../application/dto/fetch-analytics.dto";
import { FetchBranchPerformanceDto } from "../../application/dto/fetch-branch-performance.dto";
import { FetchInsightsDto } from "../../application/dto/fetch-insights.dto";
import { FetchOrderComparisonDto } from "../../application/dto/fetch-order-comparison.dto";
import { FetchProfitLossDto } from "../../application/dto/fetch-profit-loss.dto";
import { FetchRevenueComparisonDto } from "../../application/dto/fetch-revenue-comparison.dto";
import { FetchRevenueTrendDto } from "../../application/dto/fetch-revenue-trend.dto";
import { FetchStaffBoardDto } from "../../application/dto/fetch-staff-board.dto";
import { FetchTopSellingDishesDto } from "../../application/dto/fetch-top-selling-dishes.dto";
import { FetchAnalyticsReportUsecase } from "../../application/use-cases/fetch-analytics-report.usecase";
import { FetchAnalyticsOverviewUsecase } from "../../application/use-cases/fetch-analytics-overview.usecase";
import { FetchBranchPerformanceUsecase } from "../../application/use-cases/fetch-branch-performance.usecase";
import { FetchInsightsUsecase } from "../../application/use-cases/fetch-insights.usecase";
import { FetchOrderComparisonUsecase } from "../../application/use-cases/fetch-order-comparison.usecase";
import { FetchProfitLossUsecase } from "../../application/use-cases/fetch-profit-loss.usecase";
import { FetchRevenueComparisonUsecase } from "../../application/use-cases/fetch-revenue-comparison.usecase";
import { FetchRevenueTrendUsecase } from "../../application/use-cases/fetch-revenue-trend.usecase";
import { FetchStaffBoardUsecase } from "../../application/use-cases/fetch-staff-board.usecase";
import { FetchWaiterLeaderboardUsecase } from "../../application/use-cases/fetch-waiter-leaderboard.usecase";
import { FetchTopSellingDishesUsecase } from "../../application/use-cases/fetch-top-selling-dishes.usecase";
import { ANALYTICS_SUCCESS_MESSAGES } from "../../domain/constants";
import { IAnalyticsReport, IWaiterPerformance } from "../../domain/interfaces/analytics-report.interface";
import {
  IAnalyticsOverview,
  IBranchPerformance,
  IOrderComparison,
  IProfitLoss,
  IRevenueComparison,
  IRevenueTrend,
  ITopSellingDishTrend,
} from "../../domain/interfaces/analytics.interface";
import { IInsights } from "../../domain/interfaces/insights.interface";
import { IStaffBoards } from "../../domain/interfaces/staff-board.interface";

@Controller("restaurant/analytics")
export class AnalyticsController {
  constructor(
    private readonly fetchAnalyticsOverviewUsecase: FetchAnalyticsOverviewUsecase,
    private readonly fetchAnalyticsReportUsecase: FetchAnalyticsReportUsecase,
    private readonly fetchRevenueComparisonUsecase: FetchRevenueComparisonUsecase,
    private readonly fetchRevenueTrendUsecase: FetchRevenueTrendUsecase,
    private readonly fetchOrderComparisonUsecase: FetchOrderComparisonUsecase,
    private readonly fetchTopSellingDishesUsecase: FetchTopSellingDishesUsecase,
    private readonly fetchBranchPerformanceUsecase: FetchBranchPerformanceUsecase,
    private readonly fetchProfitLossUsecase: FetchProfitLossUsecase,
    private readonly fetchWaiterLeaderboardUsecase: FetchWaiterLeaderboardUsecase,
    private readonly fetchStaffBoardUsecase: FetchStaffBoardUsecase,
    private readonly fetchInsightsUsecase: FetchInsightsUsecase
  ) {}

  @Get()
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["analytics:view"]]))
  async fetchOverview(@Query() query: FetchAnalyticsDto, @AuthUser() authEntity: AuthEntity): Promise<IHttpResponse<IAnalyticsOverview>> {
    const overview = await this.fetchAnalyticsOverviewUsecase.execute(query, authEntity);
    return buildHttpResponse(overview, ANALYTICS_SUCCESS_MESSAGES.ANALYTICS_FETCHED);
  }

  @Get("insights")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["analytics:view"]]))
  async fetchInsights(@Query() query: FetchInsightsDto, @AuthUser() authEntity: AuthEntity): Promise<IHttpResponse<IInsights>> {
    const insights = await this.fetchInsightsUsecase.execute(query, authEntity);
    return buildHttpResponse(insights, ANALYTICS_SUCCESS_MESSAGES.INSIGHTS_FETCHED);
  }

  @Get("report")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["analytics:view"]]))
  async fetchReport(@Query() query: FetchAnalyticsReportDto, @AuthUser() authEntity: AuthEntity): Promise<IHttpResponse<IAnalyticsReport>> {
    const report = await this.fetchAnalyticsReportUsecase.execute(query, authEntity);
    return buildHttpResponse(report, ANALYTICS_SUCCESS_MESSAGES.ANALYTICS_REPORT_FETCHED);
  }

  @Get("waiters")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["analytics:view"]]))
  async fetchWaiters(
    @Query() query: FetchAnalyticsReportDto,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<IWaiterPerformance[]>> {
    const rows = await this.fetchWaiterLeaderboardUsecase.execute(query, authEntity);
    return buildHttpResponse(rows, ANALYTICS_SUCCESS_MESSAGES.WAITER_LEADERBOARD_FETCHED);
  }

  /** Every signed-in staff member may see their team's board, so no analytics permission. */
  @Get("staff-board")
  @UseGuards(AuthGuard)
  async fetchStaffBoard(@Query() query: FetchStaffBoardDto, @AuthUser() authEntity: AuthEntity): Promise<IHttpResponse<IStaffBoards>> {
    const boards = await this.fetchStaffBoardUsecase.execute(query, authEntity);
    return buildHttpResponse(boards, ANALYTICS_SUCCESS_MESSAGES.STAFF_BOARD_FETCHED);
  }

  @Get("revenue")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["analytics:view"]]))
  async fetchRevenueComparison(
    @Query() query: FetchRevenueComparisonDto,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<IRevenueComparison>> {
    const comparison = await this.fetchRevenueComparisonUsecase.execute(query.period, authEntity, query.branchId);
    return buildHttpResponse(comparison, ANALYTICS_SUCCESS_MESSAGES.REVENUE_COMPARISON_FETCHED);
  }

  @Get("revenue/trend")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["analytics:view"]]))
  async fetchRevenueTrend(@Query() query: FetchRevenueTrendDto, @AuthUser() authEntity: AuthEntity): Promise<IHttpResponse<IRevenueTrend>> {
    const trend = await this.fetchRevenueTrendUsecase.execute(query.period, authEntity, query.branchId);
    return buildHttpResponse(trend, ANALYTICS_SUCCESS_MESSAGES.REVENUE_TREND_FETCHED);
  }

  @Get("orders")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["analytics:view"]]))
  async fetchOrderComparison(
    @Query() query: FetchOrderComparisonDto,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<IOrderComparison>> {
    const comparison = await this.fetchOrderComparisonUsecase.execute(query.period, authEntity, query.branchId);
    return buildHttpResponse(comparison, ANALYTICS_SUCCESS_MESSAGES.ORDER_COMPARISON_FETCHED);
  }

  @Get("branches")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["analytics:view"]]))
  async fetchBranchPerformance(
    @Query() query: FetchBranchPerformanceDto,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<IBranchPerformance[]>> {
    const branches = await this.fetchBranchPerformanceUsecase.execute(query, authEntity);
    return buildHttpResponse(branches, ANALYTICS_SUCCESS_MESSAGES.BRANCH_PERFORMANCE_FETCHED);
  }

  @Get("top-dishes")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["analytics:view"]]))
  async fetchTopSellingDishes(
    @Query() query: FetchTopSellingDishesDto,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<ITopSellingDishTrend[]>> {
    const dishes = await this.fetchTopSellingDishesUsecase.execute(query, authEntity);
    return buildHttpResponse(dishes, ANALYTICS_SUCCESS_MESSAGES.TOP_SELLING_DISHES_FETCHED);
  }

  @Get("profit-loss")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["analytics:view"]]))
  async fetchProfitLoss(@Query() query: FetchProfitLossDto, @AuthUser() authEntity: AuthEntity): Promise<IHttpResponse<IProfitLoss>> {
    const statement = await this.fetchProfitLossUsecase.execute(query, authEntity);
    return buildHttpResponse(statement, ANALYTICS_SUCCESS_MESSAGES.PROFIT_LOSS_FETCHED);
  }
}
