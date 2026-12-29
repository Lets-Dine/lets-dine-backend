import { Module } from "@nestjs/common";
import { RestaurantsModule } from "../restaurants/restaurants.module";
import { FetchAnalyticsReportUsecase } from "./application/use-cases/fetch-analytics-report.usecase";
import { FetchAnalyticsOverviewUsecase } from "./application/use-cases/fetch-analytics-overview.usecase";
import { FetchBranchPerformanceUsecase } from "./application/use-cases/fetch-branch-performance.usecase";
import { InsightsService } from "./application/insights.service";
import { FetchInsightsUsecase } from "./application/use-cases/fetch-insights.usecase";
import { FetchOrderComparisonUsecase } from "./application/use-cases/fetch-order-comparison.usecase";
import { FetchProfitLossUsecase } from "./application/use-cases/fetch-profit-loss.usecase";
import { FetchRevenueComparisonUsecase } from "./application/use-cases/fetch-revenue-comparison.usecase";
import { FetchRevenueTrendUsecase } from "./application/use-cases/fetch-revenue-trend.usecase";
import { FetchStaffBoardUsecase } from "./application/use-cases/fetch-staff-board.usecase";
import { FetchWaiterLeaderboardUsecase } from "./application/use-cases/fetch-waiter-leaderboard.usecase";
import { FetchTopSellingDishesUsecase } from "./application/use-cases/fetch-top-selling-dishes.usecase";
import { AnalyticsRepository } from "./domain/repositories/analytics.repository";
import AnalyticsRepositoryImpl from "./infrastructure/repositories/analytics.repository.impl";
import { AnalyticsController } from "./interfaces/http/analytics.controller";
import { BillingModule } from "../billing/billing.module";

@Module({
  imports: [RestaurantsModule, BillingModule],
  controllers: [AnalyticsController],
  providers: [
    FetchAnalyticsOverviewUsecase,
    FetchAnalyticsReportUsecase,
    FetchProfitLossUsecase,
    FetchRevenueComparisonUsecase,
    FetchRevenueTrendUsecase,
    FetchOrderComparisonUsecase,
    FetchTopSellingDishesUsecase,
    FetchWaiterLeaderboardUsecase,
    FetchStaffBoardUsecase,
    FetchBranchPerformanceUsecase,
    FetchInsightsUsecase,
    InsightsService,
    AnalyticsRepositoryImpl,
    { provide: AnalyticsRepository, useExisting: AnalyticsRepositoryImpl },
  ],
  exports: [InsightsService, { provide: AnalyticsRepository, useExisting: AnalyticsRepositoryImpl }],
})
export class AnalyticsModule {}
