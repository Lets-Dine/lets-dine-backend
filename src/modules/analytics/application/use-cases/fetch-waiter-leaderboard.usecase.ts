import { Injectable } from "@nestjs/common";
import { AuthEntity } from "../../../../common/interfaces";
import { EntitlementService } from "../../../billing/application/entitlement.service";
import { RestaurantRepository } from "../../../restaurants/domain/repositories/restaurant.repository";
import { IWaiterPerformance } from "../../domain/interfaces/analytics-report.interface";
import { AnalyticsRepository } from "../../domain/repositories/analytics.repository";
import { resolveAnalyticsScope } from "../../domain/utils/resolve-analytics-scope.util";
import { resolveComparisonRanges, resolveCustomRanges } from "../../domain/utils/resolve-comparison-range.util";
import { FetchAnalyticsReportQuery } from "../../interfaces/http/validations/fetch-analytics-report.validation";

/** Who put what on orders over the same window the Analytics page is showing. */
@Injectable()
export class FetchWaiterLeaderboardUsecase {
  constructor(
    private readonly analyticsRepository: AnalyticsRepository,
    private readonly restaurantRepository: RestaurantRepository,
    private readonly entitlementService: EntitlementService
  ) {}

  async execute(query: FetchAnalyticsReportQuery, authEntity: AuthEntity): Promise<IWaiterPerformance[]> {
    await this.entitlementService.assertFeature(authEntity.restaurantId, "analyticsFull");
    const timeZone = (await this.restaurantRepository.findById(authEntity.restaurantId))?.timezone ?? "UTC";
    const { current } =
      query.from && query.to
        ? resolveCustomRanges(query.from, query.to, timeZone)
        : resolveComparisonRanges(query.period, timeZone, new Date());
    return this.analyticsRepository.fetchWaiterPerformance(resolveAnalyticsScope(authEntity, query.branchId), current);
  }
}
