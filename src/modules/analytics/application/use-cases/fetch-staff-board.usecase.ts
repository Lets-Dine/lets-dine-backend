import { Injectable } from "@nestjs/common";
import { AuthEntity } from "../../../../common/interfaces";
import { RestaurantRepository } from "../../../restaurants/domain/repositories/restaurant.repository";
import { IStaffBoards } from "../../domain/interfaces/staff-board.interface";
import { AnalyticsRepository } from "../../domain/repositories/analytics.repository";
import { resolveComparisonRanges } from "../../domain/utils/resolve-comparison-range.util";
import { rankStaffBoard } from "../../domain/utils/rank-staff-board.util";
import { FetchStaffBoardQuery } from "../../interfaces/http/validations/fetch-staff-board.validation";

/**
 * The team's own leaderboard, open to every staff member in the branch they are working in. Built on the
 * manager's waiter numbers, minus revenue, and not behind the analytics plan: it is a motivator, not a report.
 */
@Injectable()
export class FetchStaffBoardUsecase {
  constructor(
    private readonly analyticsRepository: AnalyticsRepository,
    private readonly restaurantRepository: RestaurantRepository
  ) {}

  async execute(query: FetchStaffBoardQuery, authEntity: AuthEntity): Promise<IStaffBoards> {
    const timeZone = (await this.restaurantRepository.findById(authEntity.restaurantId))?.timezone ?? "UTC";
    const { current } = resolveComparisonRanges(query.period, timeZone, new Date());
    const rows = await this.analyticsRepository.fetchWaiterPerformance(
      { restaurantId: authEntity.restaurantId, branchIds: [authEntity.branchId] },
      current
    );

    return {
      period: query.period,
      orders: rankStaffBoard(
        rows.map(row => ({ memberId: row.memberId, name: row.name, value: row.orders })),
        authEntity.memberId
      ),
      suggestions: rankStaffBoard(
        rows.map(row => ({ memberId: row.memberId, name: row.name, value: row.upsellItems })),
        authEntity.memberId
      ),
    };
  }
}
