import { Injectable } from "@nestjs/common";
import { AuthEntity } from "../../../../common/interfaces";
import { RestaurantRepository } from "../../../restaurants/domain/repositories/restaurant.repository";
import { IDishSales } from "../../domain/interfaces/analytics-report.interface";
import {
  IInsight,
  IInsightItem,
  IInsights,
  InsightArea,
  InsightSeverity,
  ISetupCheck,
  ISetupDish,
} from "../../domain/interfaces/insights.interface";
import { AnalyticsRepository } from "../../domain/repositories/analytics.repository";
import {
  buildDeadHours,
  buildLapsedRegulars,
  buildLowQrUse,
  buildOrdersWithoutCustomer,
  DEAD_HOURS_WEEKS,
  LAPSED_DAYS,
  LAPSED_LOOKBACK_DAYS,
  REGULAR_MIN_ORDERS,
} from "../../domain/utils/build-behaviour-insights.util";
import { resolveAnalyticsScope } from "../../domain/utils/resolve-analytics-scope.util";
import { resolveComparisonRanges } from "../../domain/utils/resolve-comparison-range.util";
import { FetchInsightsQuery } from "../../interfaces/http/validations/fetch-insights.validation";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Demand says nothing until the month has some days in it. */
const MIN_DAYS_FOR_PERFORMANCE = 7;
const SLOW_MOVER_MAX_UNITS = 2;
/** A dish is "dropping" below this share of last month's pace, and only if last month's pace was real. */
const DROP_RATIO = 0.5;
const MIN_PACE_UNITS = 5;
/** The setup checklist, in the order shown. The dish checks are skipped on an empty menu; the last three are restaurant-wide. */
const CHECKS: { id: string; label: string; area: InsightArea; dish?: true; wide?: true }[] = [
  { id: "no-recipe", label: "Every dish has a recipe", area: "inventory", dish: true },
  { id: "ingredient-no-cost", label: "Every recipe ingredient has a cost", area: "inventory" },
  { id: "no-photo", label: "Every dish has a photo", area: "menu", dish: true },
  { id: "no-description", label: "Every dish has a description", area: "menu", dish: true },
  { id: "zero-price", label: "No dish is priced at zero", area: "menu", dish: true },
  { id: "no-payment-methods", label: "A payment method is enabled", area: "payments", wide: true },
  { id: "no-opening-hours", label: "Opening hours are set", area: "settings", wide: true },
  { id: "no-loyalty", label: "Loyalty points are on", area: "loyalty", wide: true },
];
/** Points off the 100 setup score per gap, so a missing payment method costs more than loyalty being off. */
const PENALTY: Record<InsightSeverity, number> = { high: 20, medium: 10, low: 5 };
const SEVERITY_RANK: Record<InsightSeverity, number> = { high: 0, medium: 1, low: 2 };

/** "1 dish has" / "3 dishes have". */
const dishesHave = (n: number) => (n === 1 ? "1 dish has" : `${n} dishes have`);

/**
 * Monthly "what to do next" cards: setup gaps (config that quietly costs sales) and demand signals, month to
 * date against last month. Deterministic on purpose — every card is backed by a number the owner can check.
 */
@Injectable()
export class FetchInsightsUsecase {
  constructor(
    private readonly analyticsRepository: AnalyticsRepository,
    private readonly restaurantRepository: RestaurantRepository
  ) {}

  async execute(query: FetchInsightsQuery, authEntity: AuthEntity): Promise<IInsights> {
    const restaurant = await this.restaurantRepository.findById(authEntity.restaurantId);
    const timeZone = restaurant?.timezone ?? "UTC";
    const { current, previous } = resolveComparisonRanges("month", timeZone);
    const scope = resolveAnalyticsScope(authEntity, query.branchId);
    // Staff with no branch assigned see nothing; an empty menu would be false data, not a finding.
    if (scope.branchIds?.length === 0) {
      return { range: current, setup: { score: 100, gaps: [], checks: [] }, performance: { ready: false, insights: [] } };
    }

    const now = new Date();
    const [facts, sales, lastSales, hourCells, regulars, attachment, qrTables] = await Promise.all([
      this.analyticsRepository.fetchSetupFacts(scope),
      this.analyticsRepository.fetchDishSales(scope, current),
      this.analyticsRepository.fetchDishSales(scope, previous),
      this.analyticsRepository.fetchWeekdayHourOrders(
        scope,
        { from: new Date(now.getTime() - DEAD_HOURS_WEEKS * 7 * DAY_MS), to: now },
        timeZone
      ),
      this.analyticsRepository.fetchLapsedRegulars(scope, {
        since: new Date(now.getTime() - LAPSED_LOOKBACK_DAYS * DAY_MS),
        before: new Date(now.getTime() - LAPSED_DAYS * DAY_MS),
        minOrders: REGULAR_MIN_ORDERS,
      }),
      this.analyticsRepository.fetchOrderAttachment(scope, current),
      this.analyticsRepository.fetchTableQrUsage(scope, current),
    ]);

    // Two months of revenue decide which dishes matter most, so the early month's few orders don't skew the ranking.
    const revenue = new Map<string, number>();
    for (const row of [...sales, ...lastSales]) revenue.set(row.dishId, (revenue.get(row.dishId) ?? 0) + row.revenue);
    const biggestFirst = (a: { id: string }, b: { id: string }) => (revenue.get(b.id) ?? 0) - (revenue.get(a.id) ?? 0);
    const soldNow = new Map(sales.map(row => [row.dishId, row]));
    const items = (dishes: ISetupDish[]): IInsightItem[] => dishes.map(dish => dishItem(dish, soldNow.get(dish.id)));
    const totalRevenue = facts.dishes.reduce((sum, dish) => sum + (revenue.get(dish.id) ?? 0), 0);

    const dishGap = (
      id: string,
      area: InsightArea,
      missing: (dish: ISetupDish) => boolean,
      text: (who: string, share: string) => string,
      fixed?: InsightSeverity
    ) => {
      const hit = facts.dishes.filter(missing).sort(biggestFirst);
      if (!hit.length) return null;
      const weight =
        totalRevenue > 0
          ? hit.reduce((sum, dish) => sum + (revenue.get(dish.id) ?? 0), 0) / totalRevenue
          : hit.length / facts.dishes.length;
      const pct = Math.round(weight * 100);
      const severity = fixed ?? (pct >= 50 ? "high" : pct >= 20 ? "medium" : "low");
      // A dish with no sales yet (new, or the month just began) has no share worth quoting.
      const share = pct > 0 ? ` (${pct}% of sales)` : "";
      return {
        id,
        severity,
        area,
        message: text(dishesHave(hit.length), share),
        count: hit.length,
        total: facts.dishes.length,
        salesPct: pct,
        items: items(hit),
      } satisfies IInsight;
    };

    const noDishes = facts.dishes.length === 0;
    const restaurantWide = scope.branchIds === undefined;
    const setupChecks: (IInsight | null)[] = [
      ...(noDishes
        ? [
            {
              id: "no-dishes",
              severity: "high",
              area: "menu",
              message: "The menu has no available dishes.",
              count: 0,
              items: [],
            } satisfies IInsight,
          ]
        : [
            dishGap(
              "no-recipe",
              "inventory",
              dish => !dish.hasRecipe,
              (who, share) => `${who} no recipe${share}, so margin and stock use can't be tracked.`
            ),
            dishGap(
              "no-photo",
              "menu",
              dish => !dish.hasImage,
              (who, share) => `${who} no photo${share}.`
            ),
            dishGap(
              "no-description",
              "menu",
              dish => !dish.hasDescription,
              (who, share) => `${who} no description${share}.`
            ),
            dishGap(
              "zero-price",
              "menu",
              dish => dish.price <= 0,
              who => `${who} a price of zero. Fine for free items, otherwise they sell at a loss.`,
              "medium"
            ),
          ]),
      facts.ingredientsWithoutCost.length
        ? ({
            id: "ingredient-no-cost",
            severity: "medium",
            area: "inventory",
            message: `${facts.ingredientsWithoutCost.length} ingredients used in recipes have no cost, so dish costs are understated.`,
            count: facts.ingredientsWithoutCost.length,
            items: facts.ingredientsWithoutCost,
          } satisfies IInsight)
        : null,
      // Loyalty, payment methods and hours belong to the whole restaurant, so a branch-scoped caller isn't shown them.
      !restaurantWide || facts.loyaltyEnabled
        ? null
        : {
            id: "no-loyalty",
            severity: "low",
            area: "loyalty",
            message: "Loyalty points are off, so there is no reason for guests to come back.",
            count: 0,
            items: [],
          },
      !restaurantWide || facts.paymentMethodCount > 0
        ? null
        : { id: "no-payment-methods", severity: "high", area: "payments", message: "No payment method is enabled.", count: 0, items: [] },
      !restaurantWide || facts.openingHoursSet
        ? null
        : {
            id: "no-opening-hours",
            severity: "medium",
            area: "settings",
            message: "Opening hours are not set, so diners can't tell when you're open.",
            count: 0,
            items: [],
          },
    ];
    const gaps = setupChecks
      .filter((gap): gap is IInsight => gap !== null)
      .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);

    const checks: ISetupCheck[] = CHECKS.filter(check => !(check.dish && noDishes) && !(check.wide && !restaurantWide)).map(
      ({ id, label, area }) => ({ id, label, area, passed: !gaps.some(gap => gap.id === id) })
    );

    const daysElapsed = (Date.now() - current.from.getTime()) / DAY_MS;
    const ready = daysElapsed >= MIN_DAYS_FOR_PERFORMANCE;

    return {
      range: current,
      setup: { score: Math.max(0, 100 - gaps.reduce((sum, gap) => sum + PENALTY[gap.severity], 0)), gaps, checks },
      performance: {
        ready,
        // Quiet hours and lapsed regulars look back a fixed window, so they hold from day one; the rest read the month.
        insights: [
          ...(ready
            ? this.performanceInsights(
                facts.dishes,
                sales,
                lastSales,
                daysElapsed,
                (previous.to.getTime() - previous.from.getTime()) / DAY_MS,
                biggestFirst
              )
            : []),
          ...(ready ? [buildOrdersWithoutCustomer(attachment), buildLowQrUse(qrTables)] : []),
          buildDeadHours(hourCells, facts.openingHours),
          buildLapsedRegulars(regulars, now),
        ]
          .filter((insight): insight is IInsight => insight !== null)
          .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]),
      },
    };
  }

  private performanceInsights(
    dishes: ISetupDish[],
    sales: IDishSales[],
    lastSales: IDishSales[],
    daysElapsed: number,
    lastMonthDays: number,
    biggestFirst: (a: { id: string }, b: { id: string }) => number
  ): IInsight[] {
    const insights: IInsight[] = [];
    const soldNow = new Map(sales.map(row => [row.dishId, row]));
    const units = new Map(sales.map(row => [row.dishId, row.units]));

    // ponytail: no dish created-at to check, so a dish added this week can show as a slow mover. Add the check if owners complain.
    const slow = dishes.filter(dish => (units.get(dish.id) ?? 0) <= SLOW_MOVER_MAX_UNITS).sort(biggestFirst);
    if (slow.length) {
      const withGaps = slow.filter(dish => dishGaps(dish).length > 0).length;
      insights.push({
        id: "slow-movers",
        severity: "medium",
        area: "menu",
        message:
          `${slow.length === 1 ? "1 dish" : `${slow.length} dishes`} sold ${SLOW_MOVER_MAX_UNITS} or fewer times this month.` +
          (withGaps ? ` ${withGaps} of them also have setup gaps. Fix those before dropping them.` : " Promote or retire them."),
        count: slow.length,
        total: dishes.length,
        items: slow.map(dish => dishItem(dish, soldNow.get(dish.id))),
      });
    }

    // Last month's pace over the same number of days, so month-to-date is compared with like for like.
    const dropping = lastSales
      .filter(row => row.isAvailable && !row.isArchived)
      .map(row => ({ row, pace: (row.units / lastMonthDays) * daysElapsed }))
      .filter(({ row, pace }) => pace >= MIN_PACE_UNITS && (units.get(row.dishId) ?? 0) < pace * DROP_RATIO)
      .sort((a, b) => b.row.revenue - a.row.revenue);
    if (dropping.length) {
      insights.push({
        id: "dropping",
        severity: "high",
        area: "menu",
        message: `${dropping.length === 1 ? "1 dish is" : `${dropping.length} dishes are`} selling at less than half of last month's pace.`,
        count: dropping.length,
        items: dropping.map(({ row, pace }) => ({
          id: row.dishId,
          name: row.name,
          ...gapsOf(dishes, row.dishId),
          units: units.get(row.dishId) ?? 0,
          revenue: soldNow.get(row.dishId)?.revenue ?? 0,
          previousUnits: row.units,
          expectedUnits: Math.round(pace),
        })),
      });
    }

    return insights.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
  }
}

function dishGaps(dish: ISetupDish): string[] {
  return [!dish.hasImage && "photo", !dish.hasDescription && "description", !dish.hasRecipe && "recipe", dish.price <= 0 && "price"].filter(
    (gap): gap is string => typeof gap === "string"
  );
}

/** `{ gaps }` for a dish still on the menu with setup gaps, else nothing — spread into an item. */
function gapsOf(dishes: ISetupDish[], id: string): { gaps?: string[] } {
  const dish = dishes.find(candidate => candidate.id === id);
  const gaps = dish ? dishGaps(dish) : [];
  return gaps.length ? { gaps } : {};
}

/** A dish as a list item: its own gaps and this month's sales. */
function dishItem(dish: ISetupDish, sold?: IDishSales): IInsightItem {
  const gaps = dishGaps(dish);
  return { id: dish.id, name: dish.name, ...(gaps.length ? { gaps } : {}), units: sold?.units ?? 0, revenue: sold?.revenue ?? 0 };
}
