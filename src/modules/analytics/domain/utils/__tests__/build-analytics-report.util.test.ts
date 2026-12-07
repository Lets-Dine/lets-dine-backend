import { IDishSales } from "../../interfaces/analytics-report.interface";
import {
  averageOrderValue,
  fillDailyRevenue,
  lastLocalDates,
  localDatesIn,
  rankDishes,
  toCategoryShares,
  toWeekdayGrid,
} from "../build-analytics-report.util";

const dish = (overrides: Partial<IDishSales>): IDishSales => ({
  dishId: overrides.name ?? "d",
  name: "Dish",
  isAvailable: true,
  isArchived: false,
  units: 0,
  revenue: 0,
  avgRating: null,
  ratingCount: 0,
  recommendRate: null,
  ...overrides,
});

describe("build-analytics-report util", () => {
  describe("lastLocalDates", () => {
    it("lists local calendar dates oldest first, ending today in the restaurant's zone", () => {
      // Arrange — 20:00 UTC on the 14th is already the 15th in Kathmandu (+05:45)
      const now = new Date("2026-01-14T20:00:00.000Z");

      // Act
      const dates = lastLocalDates(now, "Asia/Kathmandu", 3);

      // Assert
      expect(dates).toEqual(["2026-01-13", "2026-01-14", "2026-01-15"]);
    });

    it("steps through a month boundary", () => {
      expect(lastLocalDates(new Date("2026-03-02T12:00:00.000Z"), "UTC", 4)).toEqual([
        "2026-02-27",
        "2026-02-28",
        "2026-03-01",
        "2026-03-02",
      ]);
    });
  });

  it("lists the local dates a window touches, treating `to` as exclusive", () => {
    const range = { from: new Date("2026-01-12T18:15:00.000Z"), to: new Date("2026-01-14T18:15:00.000Z") }; // Kathmandu 13th 00:00 → 15th 00:00
    expect(localDatesIn(range, "Asia/Kathmandu")).toEqual(["2026-01-13", "2026-01-14"]);
  });

  it("fills days with no payments with zero", () => {
    expect(fillDailyRevenue(["2026-01-13", "2026-01-14"], [{ key: "2026-01-14", revenue: 500 }])).toEqual([
      { date: "2026-01-13", revenue: 0 },
      { date: "2026-01-14", revenue: 500 },
    ]);
  });

  it("puts Monday in row 0 and Sunday in row 6", () => {
    const grid = toWeekdayGrid([
      { weekday: 1, hour: 12, orders: 3 },
      { weekday: 7, hour: 23, orders: 2 },
    ]);

    expect(grid).toHaveLength(7);
    expect(grid[0][12]).toBe(3);
    expect(grid[6][23]).toBe(2);
  });

  it("shares category revenue and drops empty categories", () => {
    const shares = toCategoryShares([
      { categoryId: "a", name: "Drinks", emoji: "", revenue: 200, units: 4 },
      { categoryId: "b", name: "Mains", emoji: "", revenue: 800, units: 5 },
      { categoryId: "c", name: "Empty", emoji: "", revenue: 0, units: 0 },
    ]);

    expect(shares.map(share => [share.name, share.share])).toEqual([
      ["Mains", 0.8],
      ["Drinks", 0.2],
    ]);
  });

  it("averages completed orders only, and is zero with none", () => {
    expect(averageOrderValue({ orders: 4, cancelled: 0, completed: 2, completedTotal: 1001 })).toBe(501);
    expect(averageOrderValue({ orders: 3, cancelled: 1, completed: 0, completedTotal: 0 })).toBe(0);
  });

  describe("rankDishes", () => {
    it("ranks sold dishes by units and the least ordered among dishes a diner could order", () => {
      // Arrange
      const dishes = [
        dish({ name: "Momo", units: 40 }),
        dish({ name: "Thukpa", units: 0 }),
        dish({ name: "Chowmein", units: 5 }),
        dish({ name: "Sold Out", units: 0, isAvailable: false }),
        dish({ name: "Retired", units: 12, isArchived: true }),
      ];

      // Act
      const ranked = rankDishes(dishes);

      // Assert
      expect(ranked.mostOrdered.map(d => d.name)).toEqual(["Momo", "Retired", "Chowmein"]);
      expect(ranked.leastOrdered.map(d => d.name)).toEqual(["Thukpa", "Chowmein", "Momo"]);
    });

    it("needs five ratings to rank a dish best, worst or reorder", () => {
      const dishes = [
        dish({ name: "Loved", avgRating: 4.9, ratingCount: 30, recommendRate: 0.97 }),
        dish({ name: "Fine", avgRating: 4.1, ratingCount: 9, recommendRate: 0.6 }),
        dish({ name: "Two Votes", avgRating: 5, ratingCount: 2, recommendRate: 1 }),
      ];

      const ranked = rankDishes(dishes);

      expect(ranked.bestRated.map(d => d.name)).toEqual(["Loved", "Fine"]);
      // Only dishes that actually score poorly are worth flagging — a 4.9 is never "where to look first".
      expect(ranked.worstRated.map(d => d.name)).toEqual(["Fine"]);
      expect(ranked.reorder.map(d => d.name)).toEqual(["Loved", "Fine"]);
    });
  });
});
