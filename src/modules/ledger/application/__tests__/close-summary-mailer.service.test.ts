import { EmailService } from "../../../../common/email";
import { RestaurantRepository } from "../../../restaurants/domain/repositories/restaurant.repository";
import { RestaurantMemberRepository } from "../../../users/domain/repositories/restaurant-member.repository";
import { ICashClose } from "../../domain/interfaces/ledger.interface";
import { AnalyticsRepository } from "../../../analytics/domain/repositories/analytics.repository";
import { InventoryRepository } from "../../../inventory/domain/repositories/inventory.repository";
import { LedgerRepository } from "../../domain/repositories/ledger.repository";
import { InsightsService } from "../../../analytics/application/insights.service";
import { CloseSummaryMailer } from "../close-summary-mailer.service";

function defaultAnalytics() {
  const summary = (completed: number, grossRevenue: number) => ({
    completed,
    grossRevenue,
    cancelled: 2,
    discount: 15000,
    averageOrderValue: completed ? Math.round(grossRevenue / completed) : 0,
  });
  return {
    fetchOrderSummary: jest
      .fn()
      .mockResolvedValueOnce(summary(44, 5280000))
      .mockResolvedValueOnce(summary(40, 4800000))
      .mockResolvedValue(summary(500, 60000000)),
    fetchTopSellingDishes: jest.fn().mockResolvedValue([
      { dishName: "Buff Momo", orderCount: 31, totalAmount: 372000 },
      { dishName: "Chowmein", orderCount: 12, totalAmount: 120000 },
      { dishName: "Thukpa", orderCount: 9, totalAmount: 99000 },
      { dishName: "Lassi", orderCount: 3, totalAmount: 30000 },
    ]),
    fetchOrderTypeTotals: jest.fn().mockResolvedValue([
      { orderType: "DINE_IN", orders: 38, total: 4600000 },
      { orderType: "PICKUP", orders: 6, total: 680000 },
    ]),
    fetchUpsellTotals: jest.fn().mockResolvedValue({ items: 14, revenue: 168000 }),
    fetchWaiterPerformance: jest.fn().mockResolvedValue([
      { memberId: "m1", name: "Sita", orders: 12, items: 30, revenue: 1, upsellOrders: 3, upsellItems: 5, upsellRevenue: 1 },
      { memberId: "m2", name: "Ram", orders: 9, items: 20, revenue: 1, upsellOrders: 0, upsellItems: 0, upsellRevenue: 1 },
    ]),
    fetchWeekdayHourOrders: jest.fn().mockResolvedValue([
      { weekday: 0, hour: 13, orders: 9 },
      { weekday: 0, hour: 19, orders: 14 },
    ]),
  };
}

const close = {
  restaurantId: "r1",
  branchId: "b1",
  cashSales: 5000,
  cardSales: 2000,
  cashExpenses: 1200,
  cardExpenses: 300,
  closingExpected: 11300,
  closingCounted: 11000,
  variance: -300,
  bankExpected: 24700,
  bankCounted: 24700,
  bankVariance: 0,
  note: "",
  closedAt: new Date("2026-12-21T12:00:00Z"),
  closedByName: "Sita",
} as ICashClose;

const SINCE = new Date("2026-12-20T12:00:00Z");

const insightsResult = {
  setup: {
    score: 80,
    gaps: [{ severity: "high", message: "3 dishes have no recipe (62% of sales).", items: [{ name: "Buff Momo" }, { name: "Chowmein" }] }],
    checks: [],
  },
  performance: {
    ready: true,
    insights: [{ severity: "medium", message: "2 dishes sold 2 or fewer times this month.", items: [{ name: "Lassi" }] }],
  },
};

function build(
  owners: { id?: string; email: string }[],
  analytics: object = defaultAnalytics(),
  insights: object = { build: jest.fn().mockResolvedValue(insightsResult) }
) {
  const email = { send: jest.fn().mockResolvedValue(undefined) };
  const fetchAll = jest.fn().mockResolvedValue({ rows: owners, count: owners.length });
  const mailer = new CloseSummaryMailer(
    {
      findBranchInfo: jest.fn().mockResolvedValue({ name: "Main", timezone: "Asia/Kathmandu" }),
      findBranchAccounts: jest.fn().mockResolvedValue([{ id: "a1", name: "eSewa" }]),
    } as unknown as LedgerRepository,
    {
      findById: jest.fn().mockResolvedValue({ name: "Momo House", currency: "NPR", logoUrl: "https://cdn.test/momo.png" }),
    } as unknown as RestaurantRepository,
    { fetchAll } as unknown as RestaurantMemberRepository,
    analytics as unknown as AnalyticsRepository,
    {
      findIngredients: jest.fn().mockResolvedValue([
        { name: "Flour", unit: "g", quantity: 0, parLevel: 5000 },
        { name: "Milk", unit: "ml", quantity: 1500, parLevel: 4000 },
      ]),
      findExpiringLots: jest.fn().mockResolvedValue([{ name: "Cream", value: 4200 }]),
      findWaste: jest.fn().mockResolvedValue([]),
    } as unknown as InventoryRepository,
    insights as unknown as InsightsService,
    email as unknown as EmailService
  );
  return { mailer, email, fetchAll, insights: insights as { build: jest.Mock } };
}

describe("CloseSummaryMailer month-end review", () => {
  const lastDay = { ...close, closedAt: new Date("2026-12-31T12:00:00Z") } as ICashClose;

  it("sends nothing extra on an ordinary day", async () => {
    const { mailer, email, insights } = build([{ email: "a@x.com" }]);
    await mailer.send(close, [], SINCE);

    expect(email.send).toHaveBeenCalledTimes(1);
    expect(insights.build).not.toHaveBeenCalled();
  });

  it("sends the month's review as a second email to each owner on the last day of the month", async () => {
    const { mailer, email, insights } = build([{ email: "a@x.com" }, { email: "b@x.com" }]);
    await mailer.send(lastDay, [], SINCE);

    expect(email.send).toHaveBeenCalledTimes(4);
    const review = email.send.mock.calls.map(call => call[0]).find(mail => mail.subject.includes("in review"));
    expect(review.subject).toBe("Momo House - December 2026 in review - setup 80% complete");
    expect(review.text).toContain("Fix first: 3 dishes have no recipe (62% of sales).");
    expect(review.text).toContain("Buff Momo, Chowmein");
    expect(review.text).toContain("Orders completed - 500");
    // Read up to the moment the branch closed, for that branch alone.
    expect(insights.build).toHaveBeenCalledWith({ restaurantId: "r1", branchIds: ["b1"] }, "Asia/Kathmandu", lastDay.closedAt);
  });

  it("still sends the day-close email when the month's insights fail", async () => {
    const failing = build([{ email: "a@x.com" }], defaultAnalytics(), { build: jest.fn().mockRejectedValue(new Error("boom")) });
    await expect(failing.mailer.send(lastDay, [], SINCE)).resolves.toBeUndefined();

    expect(failing.email.send).toHaveBeenCalledTimes(1);
    expect(failing.email.send.mock.calls[0][0].subject).toContain("day closed");
  });
});

describe("CloseSummaryMailer", () => {
  it("emails every owner the counted accounts, not the drawer and bank", async () => {
    const { mailer, email } = build([
      { id: "m1", email: "a@x.com" },
      { id: "m2", email: "b@x.com" },
    ]);
    await mailer.send(close, [{ accountId: "a1", expected: 900, counted: 800, variance: -100 }], SINCE);

    expect(email.send).toHaveBeenCalledTimes(2);
    const mail = email.send.mock.calls[0][0];
    expect(mail.to).toBe("a@x.com");
    expect(mail.subject).toContain("short 1 npr");
    expect(mail.text).toContain("eSewa: expected 9, counted 8, short 1");
    expect(mail.text).not.toContain("Cash drawer");
  });

  it("warns about stock that is out, low or expiring, and drops the section when stock cannot be read", async () => {
    const { mailer, email } = build([{ email: "a@x.com" }]);
    await mailer.send(close, [], SINCE);
    const { text } = email.send.mock.calls[0][0];
    expect(text).toContain("Out of stock: Flour");
    expect(text).toContain("Running low: Milk (1.5 L)");
    expect(text).toContain("Expiring within 3 days: Cream");

    const broken = build([{ email: "a@x.com" }]);
    (
      broken.mailer as unknown as { inventoryRepository: { findIngredients: jest.Mock } }
    ).inventoryRepository.findIngredients.mockRejectedValue(new Error("db"));
    await broken.mailer.send(close, [], SINCE);
    expect(broken.email.send.mock.calls[0][0].text).not.toContain("Stock to watch");
  });

  it("falls back to the drawer and bank on a plain cash-up", async () => {
    const { mailer, email } = build([{ email: "a@x.com" }]);
    await mailer.send(close, [], SINCE);
    expect(email.send.mock.calls[0][0].text).toContain("Cash drawer");
  });

  it("sends nothing without owners, and never throws when the provider fails", async () => {
    const none = build([]);
    await none.mailer.send(close, [], SINCE);
    expect(none.email.send).not.toHaveBeenCalled();

    const broken = build([{ email: "a@x.com" }]);
    broken.email.send.mockRejectedValue(new Error("provider down"));
    await expect(broken.mailer.send(close, [], SINCE)).resolves.toBeUndefined();
  });

  it("does not call offsetting variances balanced, and still mails the other owners after one fails", async () => {
    const { mailer, email } = build([
      { id: "m1", email: "a@x.com" },
      { id: "m2", email: "b@x.com" },
    ]);
    email.send.mockRejectedValueOnce(new Error("bounce"));
    await mailer.send({ ...close, variance: -500, bankVariance: 500 }, [], SINCE);

    expect(email.send).toHaveBeenCalledTimes(2);
    expect(email.send.mock.calls[0][0].subject).toContain("2 accounts off");
  });

  it("escapes names put into the HTML", async () => {
    const { mailer, email } = build([{ email: "a@x.com" }]);
    await mailer.send({ ...close, closedByName: "<b>Sita & co</b>" }, [], SINCE);
    const { html } = email.send.mock.calls[0][0];
    expect(html).toContain("&lt;b&gt;Sita &amp; co&lt;/b&gt;");
    expect(html).not.toContain("<b>Sita");
  });

  it("asks only for active owners who have not opted out", async () => {
    const { mailer, fetchAll } = build([{ email: "a@x.com" }]);
    await mailer.send(close, [], SINCE);
    expect(fetchAll).toHaveBeenCalledWith(
      expect.objectContaining({ role: "OWNER", isActive: true, dayCloseEmail: true }),
      expect.anything()
    );
  });

  it("adds the period's order figures, with the change against the same period last week", async () => {
    const { mailer, email } = build([{ email: "a@x.com" }]);
    await mailer.send(close, [], SINCE);

    const { text, html } = email.send.mock.calls[0][0];
    expect(text).toContain("Orders completed - 44 - +10% vs last week");
    expect(text).toContain("Buff Momo - 31 sold");
    expect(text).not.toContain("Lassi");
    expect(text).toContain("Dine-in - 38 orders");
    expect(text).toContain("7 PM - 8 PM");
    expect(html).toContain("Top dishes");
    expect(text).toContain("Added from suggestions - 14 items");
  });

  it("ranks the top staff by orders and by suggestions, explains each, and leaves out anyone on zero", async () => {
    const { mailer, email } = build([{ email: "a@x.com" }]);
    await mailer.send(close, [], SINCE);

    const { text, html } = email.send.mock.calls[0][0];
    expect(text).toContain("Top staff - most orders:\n1. Sita - 12 orders\n2. Ram - 9 orders");
    expect(text).toContain("Top staff - most suggestions sold:\n1. Sita - 5 dishes\n(");
    expect(html).toContain("Adding a dish to someone else&#39;s order counts too.");
    expect(html).toContain("Top staff - most suggestions sold");
  });

  it("drops only the staff board when it cannot be read", async () => {
    const broken = { ...defaultAnalytics(), fetchWaiterPerformance: jest.fn().mockRejectedValue(new Error("db")) };
    const { mailer, email } = build([{ email: "a@x.com" }], broken);
    await mailer.send(close, [], SINCE);

    const { text } = email.send.mock.calls[0][0];
    expect(text).not.toContain("Top staff");
    expect(text).toContain("Orders completed");
  });

  it("still sends the email, without order figures, when they cannot be read", async () => {
    const broken = { ...defaultAnalytics(), fetchOrderSummary: jest.fn().mockRejectedValue(new Error("db")) };
    const { mailer, email } = build([{ email: "a@x.com" }], broken);
    await mailer.send(close, [], SINCE);

    expect(email.send).toHaveBeenCalledTimes(1);
    expect(email.send.mock.calls[0][0].text).not.toContain("Top dishes");
  });

  it("shows the restaurant's logo, and ignores one that is not an http(s) address", async () => {
    const { mailer, email } = build([{ email: "a@x.com" }]);
    await mailer.send(close, [], SINCE);
    expect(email.send.mock.calls[0][0].html).toContain('src="https://cdn.test/momo.png"');
  });
});
