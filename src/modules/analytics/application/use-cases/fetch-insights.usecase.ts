import { Injectable } from "@nestjs/common";
import { AuthEntity } from "../../../../common/interfaces";
import { RestaurantRepository } from "../../../restaurants/domain/repositories/restaurant.repository";
import { IInsights } from "../../domain/interfaces/insights.interface";
import { resolveAnalyticsScope } from "../../domain/utils/resolve-analytics-scope.util";
import { FetchInsightsQuery } from "../../interfaces/http/validations/fetch-insights.validation";
import { InsightsService } from "../insights.service";

/** Setup gaps and demand signals for the month so far, for the caller's own branches. */
@Injectable()
export class FetchInsightsUsecase {
  constructor(
    private readonly insightsService: InsightsService,
    private readonly restaurantRepository: RestaurantRepository
  ) {}

  async execute(query: FetchInsightsQuery, authEntity: AuthEntity): Promise<IInsights> {
    const restaurant = await this.restaurantRepository.findById(authEntity.restaurantId);
    return this.insightsService.build(resolveAnalyticsScope(authEntity, query.branchId), restaurant?.timezone ?? "UTC");
  }
}
