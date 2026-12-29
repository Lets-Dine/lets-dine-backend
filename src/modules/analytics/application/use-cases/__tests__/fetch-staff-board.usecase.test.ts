import { buildAuthEntity } from "../../../../../common/testing";
import { FetchStaffBoardUsecase } from "../fetch-staff-board.usecase";

describe("FetchStaffBoardUsecase", () => {
  describe("execute", () => {
    it("should rank the working branch by orders and by suggestions, without revenue", async () => {
      // Arrange
      const authUser = buildAuthEntity();
      const performance = [
        { memberId: authUser.memberId, name: "Me", orders: 3, items: 9, revenue: 90000, upsellOrders: 2, upsellItems: 5, upsellRevenue: 1 },
        { memberId: "other", name: "Sita", orders: 6, items: 12, revenue: 99000, upsellOrders: 1, upsellItems: 1, upsellRevenue: 1 },
      ];
      const analyticsRepository = { fetchWaiterPerformance: jest.fn().mockResolvedValue(performance) };
      const restaurantRepository = { findById: jest.fn().mockResolvedValue({ timezone: "Asia/Kathmandu" }) };
      const usecase = new FetchStaffBoardUsecase(analyticsRepository as any, restaurantRepository as any);

      // Act
      const boards = await usecase.execute({ period: "today" }, authUser);

      // Assert
      expect(analyticsRepository.fetchWaiterPerformance).toHaveBeenCalledWith(
        { restaurantId: authUser.restaurantId, branchIds: [authUser.branchId] },
        { from: expect.any(Date), to: expect.any(Date) }
      );
      expect(boards.period).toBe("today");
      expect(boards.orders.me).toEqual({ rank: 2, value: 3, behindBy: 3 });
      expect(boards.suggestions.me).toEqual({ rank: 1, value: 5, behindBy: null });
      expect(JSON.stringify(boards)).not.toContain("revenue");
    });
  });
});
