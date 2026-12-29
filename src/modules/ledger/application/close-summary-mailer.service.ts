import { Injectable, Logger } from "@nestjs/common";
import { StaffRole } from "@prisma/client";
import { EmailService } from "../../../common/email";
import { dayCloseEmail, IDayStats, IStockWatch } from "../../../common/email/templates/day-close.email";
import { IMonthEndFinding, monthEndEmail } from "../../../common/email/templates/month-end.email";
import { InsightsService } from "../../analytics/application/insights.service";
import { IInsight } from "../../analytics/domain/interfaces/insights.interface";
import { isLastDayOfMonth, resolveComparisonRanges } from "../../analytics/domain/utils/resolve-comparison-range.util";
import { AnalyticsRepository } from "../../analytics/domain/repositories/analytics.repository";
import { rankStaffBoard } from "../../analytics/domain/utils/rank-staff-board.util";
import { InventoryRepository } from "../../inventory/domain/repositories/inventory.repository";
import { summarizeWaste } from "../../inventory/domain/utils/waste.util";
import { RestaurantRepository } from "../../restaurants/domain/repositories/restaurant.repository";
import { RestaurantMemberRepository } from "../../users/domain/repositories/restaurant-member.repository";
import { ICashClose } from "../domain/interfaces/ledger.interface";
import { ICashCloseAccountCreate, LedgerRepository } from "../domain/repositories/ledger.repository";
import { busiestHour, orderMix, percentChange, stockWatch } from "../domain/utils/day-stats.util";

/** Emails the restaurant's owners a summary when a branch closes its books. Never throws: a mail problem must not undo a cash close. */
@Injectable()
export class CloseSummaryMailer {
  private readonly logger = new Logger(CloseSummaryMailer.name);

  constructor(
    private readonly ledgerRepository: LedgerRepository,
    private readonly restaurantRepository: RestaurantRepository,
    private readonly memberRepository: RestaurantMemberRepository,
    private readonly analyticsRepository: AnalyticsRepository,
    private readonly inventoryRepository: InventoryRepository,
    private readonly insightsService: InsightsService,
    private readonly emailService: EmailService
  ) {}

  /** `since` is the previous close, so the order figures cover exactly the period the money figures do. */
  async send(close: ICashClose, countedAccounts: ICashCloseAccountCreate[], since: Date): Promise<void> {
    try {
      const scope = { restaurantId: close.restaurantId, branchId: close.branchId };
      const [restaurant, branch, accountRefs, owners] = await Promise.all([
        this.restaurantRepository.findById(close.restaurantId),
        this.ledgerRepository.findBranchInfo(close.branchId),
        this.ledgerRepository.findBranchAccounts(scope),
        // ponytail: first 50 owners only; a restaurant has a handful.
        this.memberRepository.fetchAll(
          { restaurantId: close.restaurantId, role: StaffRole.OWNER, isActive: true, dayCloseEmail: true },
          { limit: 50 }
        ),
      ]);
      if (!restaurant || owners.rows.length === 0) return;

      const stats = await this.collectStats(close, since, branch.timezone);
      const stock = await this.collectStock(close, since);
      const names = new Map(accountRefs.map(a => [a.id, a.name]));
      // A plain cash-up counts no accounts, so show the drawer and the bank the way the close recorded them.
      const accounts = countedAccounts.length
        ? countedAccounts.map(a => ({
            name: names.get(a.accountId) ?? "Account",
            expected: a.expected,
            counted: a.counted,
            variance: a.variance,
          }))
        : [
            { name: "Cash drawer", expected: close.closingExpected, counted: close.closingCounted, variance: close.variance },
            { name: "Bank", expected: close.bankExpected, counted: close.bankCounted, variance: close.bankVariance },
          ];

      const mail = dayCloseEmail({
        restaurantName: restaurant.name,
        restaurantLogoUrl: restaurant.logoUrl,
        branchName: branch.name,
        closedAt: close.closedAt,
        timeZone: branch.timezone,
        currency: restaurant.currency,
        closedByName: close.closedByName,
        cashSales: close.cashSales,
        cardSales: close.cardSales,
        income: close.cashIncome + close.cardIncome,
        expenses: close.cashExpenses + close.cardExpenses,
        deposits: close.deposits,
        withdrawals: close.withdrawals,
        accounts,
        note: close.note,
        stats,
        stock: stock ?? undefined,
      });
      const results = await Promise.allSettled(owners.rows.map(o => this.emailService.send({ ...mail, to: o.email })));
      results.forEach((r, i) => {
        if (r.status === "rejected")
          this.logger.error(`Day-close summary to owner ${owners.rows[i].id} failed: ${(r.reason as Error).message}`);
      });

      // The last day of the month also brings the month's review, as its own email.
      if (isLastDayOfMonth(close.closedAt, branch.timezone)) {
        await this.sendMonthEnd(close, restaurant, branch, owners.rows);
      }
    } catch (error) {
      this.logger.error(`Day-close summary for branch ${close.branchId} not sent: ${(error as Error).message}`);
    }
  }

  /**
   * The month's insights for the branch that closed, to the same owners. Its own failure is logged and swallowed:
   * the day-close email has already gone, and a month-end problem must not look like a failed close.
   * ponytail: sent on the close that lands on the month's last day, so a branch that skips that day's close gets none, and a second close that day sends it twice.
   */
  private async sendMonthEnd(
    close: ICashClose,
    restaurant: { name: string; logoUrl?: string | null; currency: string },
    branch: { name: string; timezone: string },
    owners: { id: string; email: string }[]
  ): Promise<void> {
    try {
      const scope = { restaurantId: close.restaurantId, branchIds: [close.branchId] };
      const [insights, month] = await Promise.all([
        this.insightsService.build(scope, branch.timezone, close.closedAt),
        this.collectMonthFigures(scope, branch.timezone, close.closedAt),
      ]);
      const mail = monthEndEmail({
        restaurantName: restaurant.name,
        restaurantLogoUrl: restaurant.logoUrl,
        branchName: branch.name,
        monthLabel: new Intl.DateTimeFormat("en-GB", { timeZone: branch.timezone, month: "long", year: "numeric" }).format(close.closedAt),
        currency: restaurant.currency,
        month,
        setupScore: insights.setup.score,
        gaps: insights.setup.gaps.map(toFinding),
        signals: insights.performance.insights.map(toFinding),
        demandReady: insights.performance.ready,
      });
      const results = await Promise.allSettled(owners.map(o => this.emailService.send({ ...mail, to: o.email })));
      results.forEach((r, i) => {
        if (r.status === "rejected") this.logger.error(`Month-end summary to owner ${owners[i].id} failed: ${(r.reason as Error).message}`);
      });
    } catch (error) {
      this.logger.error(`Month-end summary for branch ${close.branchId} not sent: ${(error as Error).message}`);
    }
  }

  /** Completed orders and their value for the month against the month before. Any failure drops the section, never the email. */
  private async collectMonthFigures(scope: { restaurantId: string; branchIds: string[] }, timeZone: string, now: Date) {
    try {
      const { current, previous } = resolveComparisonRanges("month", timeZone, now);
      const [thisMonth, lastMonth] = await Promise.all([
        this.analyticsRepository.fetchOrderSummary(scope, current),
        this.analyticsRepository.fetchOrderSummary(scope, previous),
      ]);
      return {
        orders: thisMonth.completed,
        revenue: thisMonth.grossRevenue,
        ordersChange: percentChange(thisMonth.completed, lastMonth.completed),
        revenueChange: percentChange(thisMonth.grossRevenue, lastMonth.grossRevenue),
      };
    } catch (error) {
      this.logger.warn(`Month figures for branch ${scope.branchIds[0]} left out of the month-end summary: ${(error as Error).message}`);
      return undefined;
    }
  }

  /** The order figures for the period. Any failure drops the section, never the email. */
  private async collectStats(close: ICashClose, since: Date, timeZone: string): Promise<IDayStats | undefined> {
    try {
      const scope = { restaurantId: close.restaurantId, branchIds: [close.branchId] };
      const range = { from: since, to: close.closedAt };
      const week = 7 * 24 * 60 * 60 * 1000;
      const lastWeek = { from: new Date(since.getTime() - week), to: new Date(close.closedAt.getTime() - week) };
      const [now, before, dishes, mix, hours, upsell, waiters] = await Promise.all([
        this.analyticsRepository.fetchOrderSummary(scope, range),
        this.analyticsRepository.fetchOrderSummary(scope, lastWeek),
        this.analyticsRepository.fetchTopSellingDishes(scope, range),
        this.analyticsRepository.fetchOrderTypeTotals(scope, range),
        this.analyticsRepository.fetchWeekdayHourOrders(scope, range, timeZone),
        // Its own failure must not take the other figures with it.
        this.analyticsRepository
          .fetchUpsellTotals(scope, range)
          .catch(() => null),
        this.analyticsRepository.fetchWaiterPerformance(scope, range).catch((error: Error) => {
          this.logger.warn(`Staff board for branch ${close.branchId} left out of the day-close summary: ${error.message}`);
          return null;
        }),
      ]);
      // Same ranking the staff see on their board, for the same window as the rest of the email. No viewer, so only the top.
      const place = (value: (w: NonNullable<typeof waiters>[number]) => number) =>
        rankStaffBoard(
          (waiters ?? []).map(w => ({ memberId: w.memberId, name: w.name, value: value(w) })),
          ""
        ).top.map(({ rank, name, value }) => ({ rank, name, value }));
      return {
        orders: now.completed,
        averageOrder: now.averageOrderValue,
        discount: now.discount,
        cancelled: now.cancelled,
        ordersChange: percentChange(now.completed, before.completed),
        valueChange: percentChange(now.grossRevenue, before.grossRevenue),
        topDishes: dishes.slice(0, 3).map(d => ({ name: d.dishName, units: d.orderCount, revenue: d.totalAmount })),
        mix: orderMix(mix),
        upsell: upsell && upsell.items > 0 ? upsell : null,
        busiestHour: busiestHour(hours),
        topStaff: waiters ? { orders: place(w => w.orders), suggestions: place(w => w.upsellItems) } : null,
      };
    } catch (error) {
      this.logger.warn(`Order figures for branch ${close.branchId} left out of the day-close summary: ${(error as Error).message}`);
      return undefined;
    }
  }

  /** Stock worth a look, for the branch that closed. Any failure drops the section, never the email. */
  private async collectStock(close: ICashClose, since: Date): Promise<IStockWatch | null> {
    try {
      const day = 24 * 60 * 60 * 1000;
      const [ingredients, expiring, waste] = await Promise.all([
        this.inventoryRepository.findIngredients(close.branchId),
        // Expiry days are midnight UTC; stock that expires up to 3 days out, or already has, is listed.
        this.inventoryRepository.findExpiringLots(close.branchId, new Date(close.closedAt.getTime() + 3 * day)),
        this.inventoryRepository.findWaste(close.branchId, since, close.closedAt),
      ]);
      return stockWatch(ingredients, expiring, summarizeWaste(waste));
    } catch (error) {
      this.logger.warn(`Stock figures for branch ${close.branchId} left out of the day-close summary: ${(error as Error).message}`);
      return null;
    }
  }
}

const FINDING_NAMES = 5;

/** An insight trimmed for an email: its message and the first few things it is about. */
function toFinding(insight: IInsight): IMonthEndFinding {
  return {
    severity: insight.severity,
    message: insight.message,
    names: insight.items.slice(0, FINDING_NAMES).map(item => item.name),
    more: Math.max(0, insight.items.length - FINDING_NAMES),
  };
}
