import { buildAuthEntity } from "../../../../../common/testing";
import { FetchWaiterLeaderboardUsecase } from "../fetch-waiter-leaderboard.usecase";

describe("FetchWaiterLeaderboardUsecase", () => {
  const authUser = buildAuthEntity();
  const row = { memberId: "m1", name: "Sita", orders: 4, items: 9, revenue: 90000, upsellOrders: 2, upsellItems: 3, upsellRevenue: 21000 };

  function build() {
    const analyticsRepository = { fetchWaiterPerformance: jest.fn().mockResolvedValue([row]) };
    const entitlementService = { assertFeature: jest.fn().mockResolvedValue(undefined) };
    const restaurantRepository = { findById: jest.fn().mockResolvedValue({ timezone: "UTC" }) };
    const usecase = new FetchWaiterLeaderboardUsecase(analyticsRepository as any, restaurantRepository as any, entitlementService as any);
    return { usecase, analyticsRepository, entitlementService };
  }

  it("needs the full-analytics plan and returns the rows for the selected window", async () => {
    const { usecase, analyticsRepository, entitlementService } = build();

    const rows = await usecase.execute({ period: "week", from: "2026-01-05", to: "2026-01-07" }, authUser);

    expect(entitlementService.assertFeature).toHaveBeenCalledWith(authUser.restaurantId, "analyticsFull");
    expect(analyticsRepository.fetchWaiterPerformance).toHaveBeenCalledWith(
      { restaurantId: authUser.restaurantId },
      { from: new Date("2026-01-05T00:00:00.000Z"), to: new Date("2026-01-08T00:00:00.000Z") }
    );
    expect(rows).toEqual([row]);
  });
});
