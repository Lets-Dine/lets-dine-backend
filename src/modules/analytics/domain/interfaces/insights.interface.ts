import { IAnalyticsRange } from "./analytics.interface";

export type InsightSeverity = "high" | "medium" | "low";

/** Which admin area fixes it — the clients map this to a screen, so the API never hard-codes a route. */
export type InsightArea = "menu" | "inventory" | "loyalty" | "payments" | "settings" | "customers" | "tables" | "offers";

export interface IInsightItem {
  id: string;
  name: string;
  /** One line of context for items that aren't dishes ("12 orders, none by QR"). */
  detail?: string;
  /** Setup gaps this dish also has, so a slow mover can be told apart from a badly presented one. */
  gaps?: string[];
  /** Dishes only. Units and revenue (minor units) sold this month so far. */
  units?: number;
  revenue?: number;
  /** "Dropping" dishes only: last month's total, and what that pace predicts for this far into the month. */
  previousUnits?: number;
  expectedUnits?: number;
}

export interface IInsight {
  id: string;
  severity: InsightSeverity;
  area: InsightArea;
  message: string;
  /** How many things the message is about. */
  count: number;
  /** Dish checks only: how many dishes were checked, and the share of sales the affected ones carry (0–100). */
  total?: number;
  salesPct?: number;
  /** Every thing the message is about, biggest sellers first. */
  items: IInsightItem[];
}

/** One line of the setup checklist — passed or not — so the owner sees what is already right, too. */
export interface ISetupCheck {
  id: string;
  label: string;
  area: InsightArea;
  passed: boolean;
}

export interface IInsights {
  range: IAnalyticsRange;
  setup: { score: number; gaps: IInsight[]; checks: ISetupCheck[] };
  /** False early in the month: too little data to say anything about demand. */
  performance: { ready: boolean; insights: IInsight[] };
}

export interface ISetupDish {
  id: string;
  name: string;
  price: number;
  hasImage: boolean;
  hasDescription: boolean;
  /** Combos count as having one: they fan out to their components' recipes. */
  hasRecipe: boolean;
}

export interface ISetupFacts {
  /** Non-archived, available dishes. */
  dishes: ISetupDish[];
  /** Ingredients a recipe uses that no delivery has ever priced. */
  ingredientsWithoutCost: { id: string; name: string }[];
  loyaltyEnabled: boolean;
  paymentMethodCount: number;
  openingHoursSet: boolean;
  /** Weekly schedule as stored: { mon|tue|…: [{ open: "HH:mm", close: "HH:mm" }] }. Null when never set. */
  openingHours: Record<string, { open: string; close: string }[]> | null;
}

export interface ILapsedRegular {
  customerId: string;
  name: string;
  orders: number;
  /** Minor units spent across those orders. */
  spent: number;
  lastOrderAt: Date;
  /** How many regulars matched in all; the list itself is capped. */
  totalMatching: number;
}

export interface IOrderTypeAttachment {
  orderType: string;
  orders: number;
  withCustomer: number;
}

export interface ITableQrUsage {
  tableId: string;
  name: string;
  /** Dine-in orders this table took in the range, and how many of them the diner placed from the QR (no staff-added line). */
  orders: number;
  qrOrders: number;
}
