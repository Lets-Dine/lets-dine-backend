import {
  ICategoryRevenue,
  ICategoryShare,
  IDailyRevenue,
  IDishSales,
  IOrderWindowTotals,
  IReportDishes,
  IWeekdayHourCell,
} from "../interfaces/analytics-report.interface";
import { IRevenueBucket } from "../interfaces/analytics.interface";
import { zonedDateParts } from "./resolve-comparison-range.util";

/** Fewer ratings than this and a dish is neither "best" nor "worst" — the same bar the menu's own ranking uses. */
export const MIN_RATINGS_TO_RANK = 5;
/** "Worst rated" is where the kitchen should look first, so a dish has to actually score poorly to be on it. */
export const WORST_RATING_BELOW = 4.2;
export const REPORT_DISH_LIMIT = 8;
export const REPORT_TABLE_LIMIT = 8;
export const DAILY_REVENUE_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The last `days` restaurant-local dates ("2026-01-14"), oldest first, today last. Calendar arithmetic, so DST cannot skip or repeat one. */
export function lastLocalDates(now: Date, timeZone: string, days: number): string[] {
  const { year, month, day } = zonedDateParts(now, timeZone);
  return Array.from({ length: days }, (_, index) =>
    new Date(Date.UTC(year, month - 1, day - (days - 1 - index))).toISOString().slice(0, 10)
  );
}

/** Every restaurant-local date `range` touches, oldest first. `range.to` is an instant (or an exclusive midnight), so the last date is the one just before it. */
export function localDatesIn(range: { from: Date; to: Date }, timeZone: string): string[] {
  const last = new Date(range.to.getTime() - 1);
  const a = zonedDateParts(range.from, timeZone);
  const b = zonedDateParts(last, timeZone);
  const days = Math.round((Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / DAY_MS) + 1;
  return lastLocalDates(last, timeZone, Math.max(days, 1));
}

/** The instant the oldest of `days` local dates begins — the lower bound of the daily revenue query. */
export function dailyRevenueStart(now: Date, days: number): Date {
  // One day of slack either side of a DST change is harmless: the date keys below, not this bound, define the slots.
  return new Date(now.getTime() - days * DAY_MS);
}

export function fillDailyRevenue(dates: string[], buckets: IRevenueBucket[]): IDailyRevenue[] {
  const byDate = new Map(buckets.map(bucket => [bucket.key, bucket.revenue]));
  return dates.map(date => ({ date, revenue: byDate.get(date) ?? 0 }));
}

/** `[weekday 0 = Monday .. 6][hour 0..23]` */
export function toWeekdayGrid(cells: IWeekdayHourCell[]): number[][] {
  const grid = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  for (const cell of cells) {
    if (cell.weekday >= 1 && cell.weekday <= 7 && cell.hour >= 0 && cell.hour <= 23) grid[cell.weekday - 1][cell.hour] += cell.orders;
  }
  return grid;
}

export function toCategoryShares(rows: ICategoryRevenue[]): ICategoryShare[] {
  const total = rows.reduce((sum, row) => sum + row.revenue, 0);
  return rows
    .filter(row => row.revenue > 0)
    .map(row => ({ ...row, share: total > 0 ? row.revenue / total : 0 }))
    .sort((a, b) => b.revenue - a.revenue);
}

export function averageOrderValue(totals: IOrderWindowTotals): number {
  return totals.completed > 0 ? Math.round(totals.completedTotal / totals.completed) : 0;
}

/**
 * Five rankings from one pass over the menu. Least ordered is limited to dishes a diner could actually order
 * today (available, not archived) — an unavailable dish selling nothing is not a finding.
 */
export function rankDishes(dishes: IDishSales[], limit: number = REPORT_DISH_LIMIT): IReportDishes {
  const live = dishes.filter(dish => !dish.isArchived);
  const rated = live.filter(dish => dish.avgRating !== null && dish.ratingCount >= MIN_RATINGS_TO_RANK);

  return {
    mostOrdered: dishes
      .filter(dish => dish.units > 0)
      .sort((a, b) => b.units - a.units || b.revenue - a.revenue || a.name.localeCompare(b.name))
      .slice(0, limit),
    leastOrdered: live
      .filter(dish => dish.isAvailable)
      .sort((a, b) => a.units - b.units || a.name.localeCompare(b.name))
      .slice(0, limit),
    bestRated: [...rated].sort((a, b) => (b.avgRating ?? 0) - (a.avgRating ?? 0) || b.ratingCount - a.ratingCount).slice(0, limit),
    worstRated: rated
      .filter(dish => (dish.avgRating ?? 5) < WORST_RATING_BELOW)
      .sort((a, b) => (a.avgRating ?? 0) - (b.avgRating ?? 0) || b.ratingCount - a.ratingCount)
      .slice(0, limit),
    reorder: live
      .filter(dish => dish.recommendRate !== null && dish.ratingCount >= MIN_RATINGS_TO_RANK)
      .sort((a, b) => (b.recommendRate ?? 0) - (a.recommendRate ?? 0) || b.ratingCount - a.ratingCount)
      .slice(0, limit),
  };
}
