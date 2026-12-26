import { Test, TestingModule } from "@nestjs/testing";
import { EntitlementService } from "../../../../billing/application/entitlement.service";
import { buildAuthEntity } from "../../../../../common/testing";
import { RestaurantRepository } from "../../../../restaurants/domain/repositories/restaurant.repository";
import { AnalyticsRepository } from "../../../domain/repositories/analytics.repository";
import { FetchAnalyticsReportUsecase } from "../fetch-analytics-report.usecase";

const authUser = buildAuthEntity();

describe("FetchAnalyticsReportUsecase", () => {
  let usecase: FetchAnalyticsReportUsecase;
  let analyticsRepository: jest.Mocked<AnalyticsRepository>;
  let entitlementService: { assertFeature: jest.Mock };

  beforeEach(async () => {
    entitlementService = { assertFeature: jest.fn().mockResolvedValue(undefined) };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FetchAnalyticsReportUsecase,
        { provide: EntitlementService, useValue: entitlementService },
        { provide: RestaurantRepository, useValue: { findById: jest.fn().mockResolvedValue({ timezone: "UTC" }) } },
        {
          provide: AnalyticsRepository,
          useValue: {
            fetchOrderWindowTotals: jest.fn().mockResolvedValue({
              current: { orders: 12, cancelled: 3, completed: 10, completedTotal: 5000 },
              previous: { orders: 10, cancelled: 0, completed: 10, completedTotal: 4000 },
            }),
            fetchRevenueComparison: jest.fn().mockResolvedValue({ current: 6000, previous: 4000 }),
            fetchDishesServed: jest.fn().mockResolvedValue(31),
            fetchRevenueByBucket: jest.fn().mockResolvedValue([{ key: "2026-01-14", revenue: 6000 }]),
            fetchWeekdayHourOrders: jest.fn().mockResolvedValue([{ weekday: 3, hour: 19, orders: 4 }]),
            fetchOrderTypeTotals: jest.fn().mockResolvedValue([{ orderType: "DINE_IN", orders: 4, total: 1200 }]),
            fetchCategoryRevenue: jest.fn().mockResolvedValue([{ categoryId: "c", name: "Mains", emoji: "", revenue: 900, units: 6 }]),
            fetchTableTurnover: jest.fn().mockResolvedValue([]),
            fetchPrepTimes: jest.fn().mockResolvedValue({ averageMinutes: 11, p90Minutes: 18, samples: 7, slowest: [] }),
            fetchDishSales: jest.fn().mockResolvedValue([]),
            fetchUpsellBreakdown: jest
              .fn()
              .mockResolvedValueOnce({
                totalOrders: 40,
                orders: 10,
                items: 14,
                revenue: 168000,
                bySource: [{ source: "cart_strip", orders: 10, items: 14, revenue: 168000 }],
              })
              .mockResolvedValueOnce({ totalOrders: 0, orders: 0, items: 0, revenue: 0, bySource: [] }),
          },
        },
      ],
    }).compile();

    usecase = module.get(FetchAnalyticsReportUsecase);
    analyticsRepository = module.get(AnalyticsRepository);
    jest.useFakeTimers().setSystemTime(new Date("2026-01-14T10:30:00.000Z"));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe("execute", () => {
    it("builds the summary with a like-for-like change on every figure", async () => {
      // Act
      const report = await usecase.execute({ period: "week" }, authUser);

      // Assert
      expect(report.summary.revenue).toEqual({ current: 6000, previous: 4000, differencePercentage: 50 });
      expect(report.summary.orders).toEqual({ current: 12, previous: 10, differencePercentage: 20 });
      expect(report.summary.averageOrder).toEqual({ current: 500, previous: 400, differencePercentage: 25 });
      expect(report.summary.cancelled).toEqual({ current: 3, previous: 0, tickets: 15 });
      expect(report.summary.dishesServed).toBe(31);
    });

    it("reports how many orders carried a suggested item, with nothing to compare against when the last period had no orders", async () => {
      const report = await usecase.execute({ period: "week" }, authUser);

      expect(report.upsell).toMatchObject({ orders: 10, items: 14, revenue: 168000, attachRate: 0.25, previousAttachRate: null });
      expect(report.upsell.bySource).toHaveLength(1);
    });

    it("reads a custom window of whole local days, compared with the same length before it", async () => {
      const report = await usecase.execute({ period: "week", from: "2026-01-05", to: "2026-01-07" }, authUser);

      const window = { from: new Date("2026-01-05T00:00:00.000Z"), to: new Date("2026-01-08T00:00:00.000Z") };
      expect(report.range).toEqual(window);
      expect(analyticsRepository.fetchCategoryRevenue).toHaveBeenCalledWith({ restaurantId: authUser.restaurantId }, window);
      expect(analyticsRepository.fetchOrderWindowTotals).toHaveBeenCalledWith({ restaurantId: authUser.restaurantId }, window, {
        from: new Date("2026-01-02T00:00:00.000Z"),
        to: window.from,
      });
    });

    it("returns thirty daily slots ending today, with gaps at zero", async () => {
      const report = await usecase.execute({ period: "today" }, authUser);

      expect(report.dailyRevenue).toHaveLength(30);
      expect(report.dailyRevenue[29]).toEqual({ date: "2026-01-14", revenue: 6000 });
      expect(report.dailyRevenue[0]).toEqual({ date: "2025-12-16", revenue: 0 });
    });

    it("shapes the heatmap and category shares from the raw rows", async () => {
      const report = await usecase.execute({ period: "month" }, authUser);

      expect(report.weekdayHours[2][19]).toBe(4);
      expect(report.categories).toEqual([{ categoryId: "c", name: "Mains", emoji: "", revenue: 900, units: 6, share: 1 }]);
    });

    it("reads every aggregate over the same current window and the scope from the token", async () => {
      await usecase.execute({ period: "today" }, authUser);

      const window = { from: new Date("2026-01-14T00:00:00.000Z"), to: new Date("2026-01-14T10:30:00.000Z") };
      expect(analyticsRepository.fetchCategoryRevenue).toHaveBeenCalledWith({ restaurantId: authUser.restaurantId }, window);
      expect(analyticsRepository.fetchPrepTimes).toHaveBeenCalledWith({ restaurantId: authUser.restaurantId }, window);
    });

    it("refuses a plan without full analytics before running any query", async () => {
      // Arrange
      entitlementService.assertFeature.mockRejectedValue(new Error("upgrade"));

      // Act / Assert
      await expect(usecase.execute({ period: "week" }, authUser)).rejects.toThrow("upgrade");
      expect(analyticsRepository.fetchOrderWindowTotals).not.toHaveBeenCalled();
    });
  });
});
