import { Test, TestingModule } from "@nestjs/testing";
import { buildAuthEntity } from "../../../../../common/testing";
import { RestaurantRepository } from "../../../../restaurants/domain/repositories/restaurant.repository";
import { ISetupDish, ISetupFacts } from "../../../domain/interfaces/insights.interface";
import { AnalyticsRepository } from "../../../domain/repositories/analytics.repository";
import { InsightsService } from "../../insights.service";
import { FetchInsightsUsecase } from "../fetch-insights.usecase";

const authUser = buildAuthEntity();

const dish = (id: string, over: Partial<ISetupDish> = {}): ISetupDish => ({
  id,
  name: id,
  price: 500,
  hasImage: true,
  hasDescription: true,
  hasRecipe: true,
  ...over,
});
const sale = (dishId: string, units: number, revenue = units * 500) =>
  ({
    dishId,
    name: dishId,
    isAvailable: true,
    isArchived: false,
    units,
    revenue,
    avgRating: null,
    ratingCount: 0,
    recommendRate: null,
  }) as any;
const healthy: ISetupFacts = {
  dishes: [],
  ingredientsWithoutCost: [],
  loyaltyEnabled: true,
  paymentMethodCount: 1,
  openingHoursSet: true,
  openingHours: null,
};

describe("FetchInsightsUsecase", () => {
  let usecase: FetchInsightsUsecase;
  let analyticsRepository: jest.Mocked<AnalyticsRepository>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FetchInsightsUsecase,
        InsightsService,
        {
          provide: AnalyticsRepository,
          useValue: {
            fetchSetupFacts: jest.fn(),
            fetchDishSales: jest.fn(),
            fetchWeekdayHourOrders: jest.fn().mockResolvedValue([]),
            fetchLapsedRegulars: jest.fn().mockResolvedValue([]),
            fetchOrderAttachment: jest.fn().mockResolvedValue([]),
            fetchTableQrUsage: jest.fn().mockResolvedValue([]),
          },
        },
        { provide: RestaurantRepository, useValue: { findById: jest.fn().mockResolvedValue({ timezone: "UTC" }) } },
      ],
    }).compile();
    usecase = module.get(FetchInsightsUsecase);
    analyticsRepository = module.get(AnalyticsRepository);
  });

  afterEach(() => jest.useRealTimers());

  describe("execute", () => {
    it("scores a complete setup at 100 with no gaps", async () => {
      // Arrange
      jest.useFakeTimers().setSystemTime(new Date("2026-03-20T12:00:00.000Z"));
      analyticsRepository.fetchSetupFacts.mockResolvedValue({ ...healthy, dishes: [dish("a")] });
      analyticsRepository.fetchDishSales.mockResolvedValue([sale("a", 30)]);

      // Act
      const result = await usecase.execute({}, authUser);

      // Assert
      expect(result.setup.score).toBe(100);
      expect(result.setup.gaps).toEqual([]);
      expect(result.setup.checks.every(check => check.passed)).toBe(true);
      expect(result.performance.insights).toEqual([]);
    });

    it("weights setup gaps by sales and ranks the biggest seller first", async () => {
      // Arrange
      jest.useFakeTimers().setSystemTime(new Date("2026-03-20T12:00:00.000Z"));
      analyticsRepository.fetchSetupFacts.mockResolvedValue({
        ...healthy,
        dishes: [dish("small", { hasRecipe: false }), dish("big", { hasRecipe: false }), dish("ok")],
      });
      analyticsRepository.fetchDishSales.mockResolvedValue([sale("small", 1), sale("big", 90), sale("ok", 9)]);

      // Act
      const result = await usecase.execute({}, authUser);

      // Assert
      const [gap] = result.setup.gaps;
      expect(gap).toMatchObject({ id: "no-recipe", severity: "high", count: 2 });
      expect(gap.items.map(item => item.id)).toEqual(["big", "small"]);
      expect(gap).toMatchObject({ total: 3, salesPct: 91 });
      expect(gap.items[0]).toMatchObject({ units: 90, revenue: 45000 });
      expect(result.setup.checks.find(check => check.id === "no-recipe")?.passed).toBe(false);
      expect(result.setup.score).toBe(80);
    });

    it("flags an empty menu as failing every dish check", async () => {
      // Arrange
      jest.useFakeTimers().setSystemTime(new Date("2026-03-20T12:00:00.000Z"));
      analyticsRepository.fetchSetupFacts.mockResolvedValue(healthy);
      analyticsRepository.fetchDishSales.mockResolvedValue([]);

      // Act
      const result = await usecase.execute({}, authUser);

      // Assert
      expect(result.setup.gaps.map(gap => gap.id)).toEqual(["no-dishes"]);
      expect(result.setup.score).toBe(80);
    });

    it("shows nothing, not an empty-menu alarm, to staff with no branch assigned", async () => {
      // Arrange
      jest.useFakeTimers().setSystemTime(new Date("2026-03-20T12:00:00.000Z"));

      // Act
      const result = await usecase.execute({}, buildAuthEntity({ branchIds: [] }));

      // Assert
      expect(result.setup).toEqual({ score: 100, gaps: [], checks: [] });
      expect(analyticsRepository.fetchSetupFacts).not.toHaveBeenCalled();
    });

    it("hides restaurant-wide gaps from a branch-scoped caller", async () => {
      // Arrange
      jest.useFakeTimers().setSystemTime(new Date("2026-03-20T12:00:00.000Z"));
      analyticsRepository.fetchSetupFacts.mockResolvedValue({
        ...healthy,
        dishes: [dish("a")],
        loyaltyEnabled: false,
        paymentMethodCount: 0,
        openingHoursSet: false,
      });
      analyticsRepository.fetchDishSales.mockResolvedValue([sale("a", 30)]);

      // Act
      const result = await usecase.execute({}, buildAuthEntity({ branchIds: ["b1"] }));

      // Assert
      expect(result.setup.gaps).toEqual([]);
    });

    it("stays quiet about demand in the first week of the month", async () => {
      // Arrange
      jest.useFakeTimers().setSystemTime(new Date("2026-03-03T12:00:00.000Z"));
      analyticsRepository.fetchSetupFacts.mockResolvedValue({ ...healthy, dishes: [dish("a")] });
      analyticsRepository.fetchDishSales.mockResolvedValue([]);

      // Act
      const result = await usecase.execute({}, authUser);

      // Assert
      expect(result.performance).toEqual({ ready: false, insights: [] });
    });

    it("tells a badly presented slow mover apart, and flags a dish selling below last month's pace", async () => {
      // Arrange
      jest.useFakeTimers().setSystemTime(new Date("2026-03-20T12:00:00.000Z"));
      analyticsRepository.fetchSetupFacts.mockResolvedValue({ ...healthy, dishes: [dish("plain", { hasImage: false }), dish("fading")] });
      analyticsRepository.fetchDishSales.mockImplementation(async (_scope, range) =>
        range.from.getUTCMonth() === 2 ? [sale("plain", 1), sale("fading", 3)] : [sale("plain", 1), sale("fading", 62)]
      );

      // Act
      const result = await usecase.execute({}, authUser);

      // Assert
      const ids = result.performance.insights.map(insight => insight.id);
      expect(ids).toEqual(["dropping", "slow-movers"]);
      const slow = result.performance.insights.find(insight => insight.id === "slow-movers")!;
      expect(slow.items.find(item => item.id === "plain")?.gaps).toEqual(["photo"]);
      expect(slow.message).toContain("setup gaps");
    });
  });
});
