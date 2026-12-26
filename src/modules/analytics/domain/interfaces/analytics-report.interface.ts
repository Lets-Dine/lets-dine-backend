import { ComparisonPeriod, IAnalyticsRange } from "./analytics.interface";

/** What the admin Analytics page reads in one round trip. Money is integer minor units. */

export interface IReportFigure {
  current: number;
  previous: number;
  differencePercentage: number;
}

export interface IReportSummary {
  /** Cash collected net of refunds — the same figure the revenue tile has always used. */
  revenue: IReportFigure;
  /** Orders that were not cancelled. */
  orders: IReportFigure;
  /** Completed orders' totals over completed orders. In-flight and cancelled orders do not drag it down. */
  averageOrder: IReportFigure;
  cancelled: { current: number; previous: number; tickets: number };
  /** Units on SERVED lines of non-cancelled orders placed in the current window. Delivery lines never reach SERVED. */
  dishesServed: number;
}

export interface IDailyRevenue {
  /** Restaurant-local calendar date, "2026-01-14". Days with no payments are present at 0. */
  date: string;
  revenue: number;
}

/** One non-empty cell of the weekday × hour grid. `weekday` is ISO: 1 = Monday .. 7 = Sunday. */
export interface IWeekdayHourCell {
  weekday: number;
  hour: number;
  orders: number;
}

export interface ICategoryRevenue {
  categoryId: string;
  name: string;
  emoji: string;
  revenue: number;
  units: number;
}

export interface ICategoryShare extends ICategoryRevenue {
  /** Fraction of the window's item revenue, 0-1. */
  share: number;
}

/** Non-cancelled orders of one kind (DINE_IN, DELIVERY, PICKUP) placed in the window, and what they came to. */
export interface IOrderTypeTotals {
  orderType: string;
  orders: number;
  total: number;
}

export interface ITableTurnover {
  tableId: string;
  name: string;
  orders: number;
  /** Completed orders only. */
  revenue: number;
  /** Mean minutes from the order being placed to it being completed; null until one has finished. */
  averageMinutes: number | null;
}

export interface IStageDuration {
  averageMinutes: number | null;
  samples: number;
}

export interface IPrepTime {
  averageMinutes: number | null;
  /** 9 in 10 dishes were ready within this. */
  p90Minutes: number | null;
  samples: number;
  stages?: {
    placedToPreparing: IStageDuration;
    preparingToReady: IStageDuration;
    readyToServed: IStageDuration;
    placedToServed: IStageDuration;
    placedToCompleted: IStageDuration;
  };
  slowest: {
    dishId: string;
    name: string;
    averageMinutes: number;
    samples: number;
    placedToPreparingMinutes?: number | null;
    preparingToReadyMinutes?: number | null;
    readyToServedMinutes?: number | null;
  }[];
}

/** One dish on the menu (or sold in the window), before ranking. */
export interface IDishSales {
  dishId: string;
  name: string;
  isAvailable: boolean;
  isArchived: boolean;
  units: number;
  revenue: number;
  avgRating: number | null;
  ratingCount: number;
  recommendRate: number | null;
}

export interface IReportDishes {
  mostOrdered: IDishSales[];
  leastOrdered: IDishSales[];
  bestRated: IDishSales[];
  worstRated: IDishSales[];
  reorder: IDishSales[];
}

/** One window's order counts, straight from the database. */
export interface IOrderWindowTotals {
  orders: number;
  cancelled: number;
  completed: number;
  completedTotal: number;
}

/** What suggestions (cart strip, waiter chips, order nudge) added over a window, against all non-cancelled orders. */
export interface IUpsellBreakdown {
  totalOrders: number;
  /** Orders with at least one suggested item. */
  orders: number;
  items: number;
  revenue: number;
  bySource: { source: string; orders: number; items: number; revenue: number }[];
}

export interface IUpsellReport extends Omit<IUpsellBreakdown, "totalOrders"> {
  /** Orders with a suggested item as a share of all orders, 0..1; null with no orders. */
  attachRate: number | null;
  previousAttachRate: number | null;
}

/** What one staff member put on orders in a window: lines they added at the till or to a table, and how many of those were suggestions. */
export interface IWaiterPerformance {
  memberId: string;
  name: string;
  /** Distinct orders they added at least one line to. */
  orders: number;
  items: number;
  revenue: number;
  /** Orders where one of their lines was a suggested item, and those lines. */
  upsellOrders: number;
  upsellItems: number;
  upsellRevenue: number;
}

export interface IAnalyticsReport {
  period: ComparisonPeriod;
  range: IAnalyticsRange;
  summary: IReportSummary;
  /** The trailing 30 restaurant-local days, oldest first, today last. */
  dailyRevenue: IDailyRevenue[];
  /** `[weekday 0 = Monday .. 6][hour 0..23]` */
  weekdayHours: number[][];
  categories: ICategoryShare[];
  orderTypes: IOrderTypeTotals[];
  tables: ITableTurnover[];
  prep: IPrepTime;
  dishes: IReportDishes;
  upsell: IUpsellReport;
}
