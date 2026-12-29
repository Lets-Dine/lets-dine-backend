import { formatMinor } from "../../utils/money.util";
import { IEmail } from "../email.service";
import { BRAND, COLOUR, FONT } from "./brand";
import { renderEmailLayout } from "./branded-layout";
import { button, heading, hint, IRow, logoTile, note, paragraph, pill, quote, rows, section } from "./email-blocks";
import { escapeHtml } from "./html";

/** What the orders did over the same period. Every part is optional-by-absence: an empty list or null just drops its line. */
export interface IDayStats {
  /** Completed orders, with their average value and the discount given on them. */
  orders: number;
  averageOrder: number;
  discount: number;
  cancelled: number;
  /** Change in completed orders and in their value against the same period a week earlier; null with nothing to compare. */
  ordersChange: number | null;
  valueChange: number | null;
  /** Best sellers by units, at most three. */
  topDishes: { name: string; units: number; revenue: number }[];
  mix: { label: string; orders: number; total: number }[];
  /** Items diners added from the cart's suggestions, and what they came to; null when there were none. */
  upsell: { items: number; revenue: number } | null;
  /** Restaurant-local hour (0-23). */
  busiestHour: { hour: number; orders: number } | null;
  /** The staff board for the period: top three (ties share a place) by orders taken and by suggested dishes sold. Null when unreadable. */
  topStaff: { orders: IStaffPlace[]; suggestions: IStaffPlace[] } | null;
}

export interface IStaffPlace {
  rank: number;
  name: string;
  value: number;
}

/** The same plain words the staff board's "?" shows, told to the owner about the team. */
const STAFF_HELP = {
  orders: "Orders each person took. Adding a dish to someone else's order counts too.",
  suggestions:
    'Dishes each person added from the "Ask about" suggestions while taking an order. Two plates count as two. Dishes diners picked themselves are not counted here.',
};

/** Stock that needs a look. Warns only: every list is capped, empty parts are left out. */
export interface IStockWatch {
  /** Ingredients at zero or below, and those under their low-stock line but not out. Lists hold the worst few. */
  outCount: number;
  lowCount: number;
  out: string[];
  low: { name: string; quantity: string }[];
  /** Stock past or near its best-before day. */
  expiring: { count: number; value: number; unpriced: boolean; names: string[] } | null;
  /** Thrown away since the last close; `cost` is a floor when `unpriced` entries exist. */
  waste: { count: number; cost: number; unpriced: boolean; topReason: string; topIngredient: string } | null;
}

export interface IDayCloseEmail {
  restaurantName: string;
  /** The restaurant's own logo, when it has set one. */
  restaurantLogoUrl?: string | null;
  branchName: string;
  closedAt: Date;
  /** The branch's time zone, so the date and time read as they did on the floor. */
  timeZone: string;
  currency: string;
  closedByName: string | null;
  /** All amounts are minor units. */
  cashSales: number;
  cardSales: number;
  /** Money in that is not a sale. */
  income: number;
  expenses: number;
  /** Cash moved into the bank, and bank money moved into the drawer. */
  deposits: number;
  withdrawals: number;
  /** One row per money account (or the cash drawer and bank on a plain cash-up). */
  accounts: { name: string; expected: number; counted: number; variance: number }[];
  note: string;
  /** Left out when the figures could not be read. */
  stats?: IDayStats;
  stock?: IStockWatch;
}

/** Counted minus expected, so a negative variance is a shortfall. */
const shortOrOver = (minor: number) => (minor < 0 ? `Short ${formatMinor(-minor)}` : `Over ${formatMinor(minor)}`);

const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? "AM" : "PM"}`;
const change = (pct: number | null) =>
  pct === null ? "" : pct === 0 ? "same as last week" : `${pct > 0 ? "+" : "-"}${Math.abs(pct)}% vs last week`;
const tone = (pct: number | null) => (pct === null || pct === 0 ? undefined : pct > 0 ? ("good" as const) : ("bad" as const));

const format = (d: Date, timeZone: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { timeZone, ...options }).format(d);

/** The day-close summary an owner gets when a branch closes its books. */
export function dayCloseEmail(d: IDayCloseEmail): Omit<IEmail, "to"> {
  const money = (minor: number) => `${d.currency} ${formatMinor(minor)}`;
  const longDate = format(d.closedAt, d.timeZone, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const shortDate = format(d.closedAt, d.timeZone, { weekday: "short", day: "numeric", month: "short" });
  const time = format(d.closedAt, d.timeZone, { hour: "numeric", minute: "2-digit", hour12: true }).toUpperCase();

  const sales = d.cashSales + d.cardSales;
  const net = sales + d.income - d.expenses;
  // Judged per account: a shortfall in one and a surplus in another must not read as balanced.
  const off = d.accounts.filter(a => a.variance !== 0);
  const verdict =
    off.length === 0 ? "Balanced" : off.length === 1 ? `${shortOrOver(off[0].variance)} ${d.currency}` : `${off.length} accounts off`;
  const by = d.closedByName ? `Closed by ${d.closedByName} at ${time}` : `Closed at ${time}`;
  const subject = `${d.restaurantName} - day closed, ${shortDate} - ${verdict.toLowerCase()}`;

  const takings: IRow[] = [
    { cells: ["Sales", money(sales)], emphasis: "strong" },
    { cells: ["Cash", money(d.cashSales)], emphasis: "quiet" },
    { cells: ["Card & wallets", money(d.cardSales)], emphasis: "quiet" },
    ...(d.income ? [{ cells: ["Other income", money(d.income)] }] : []),
    { cells: ["Expenses", `- ${money(d.expenses)}`] },
    { cells: ["Left after expenses", money(net)], emphasis: "strong" as const },
  ];
  const s = d.stats;
  const glance: IRow[] = s
    ? [
        { cells: ["Orders completed", String(s.orders), change(s.ordersChange)], tone: tone(s.ordersChange) },
        { cells: ["Average order", money(s.averageOrder), change(s.valueChange)], tone: tone(s.valueChange) },
        ...(s.discount ? [{ cells: ["Discounts given", money(s.discount), ""] }] : []),
        ...(s.cancelled ? [{ cells: ["Cancelled orders", String(s.cancelled), ""] }] : []),
        ...(s.upsell ? [{ cells: ["Added from suggestions", `${s.upsell.items} items`, money(s.upsell.revenue)] }] : []),
        ...(s.busiestHour
          ? [
              {
                cells: [
                  "Busiest hour",
                  `${hourLabel(s.busiestHour.hour)} - ${hourLabel((s.busiestHour.hour + 1) % 24)}`,
                  `${s.busiestHour.orders} orders`,
                ],
              },
            ]
          : []),
      ]
    : [];
  const dishRows: IRow[] = (s?.topDishes ?? []).map(t => ({ cells: [t.name, `${t.units} sold`, money(t.revenue)] }));
  const mixRows: IRow[] = (s?.mix ?? []).map(m => ({ cells: [m.label, `${m.orders} orders`, money(m.total)] }));
  const placeRows = (places: IStaffPlace[] | undefined, one: string, many: string): IRow[] =>
    (places ?? []).map(p => ({ cells: [`${p.rank}. ${p.name}`, `${p.value} ${p.value === 1 ? one : many}`] }));
  const staffOrders = placeRows(s?.topStaff?.orders, "order", "orders");
  const staffSuggestions = placeRows(s?.topStaff?.suggestions, "dish", "dishes");
  const k = d.stock;
  const names = (xs: string[], total: number) => xs.join(", ") + (total > xs.length ? ` and ${total - xs.length} more` : "");
  const stockRows: IRow[] = k
    ? [
        ...(k.outCount ? [{ cells: ["Out of stock", names(k.out, k.outCount)], tone: "bad" as const }] : []),
        ...(k.lowCount
          ? [
              {
                cells: [
                  "Running low",
                  names(
                    k.low.map(l => `${l.name} (${l.quantity})`),
                    k.lowCount
                  ),
                ],
              },
            ]
          : []),
        ...(k.expiring
          ? [
              {
                cells: [
                  "Expiring within 3 days",
                  `${names(k.expiring.names, k.expiring.count)} - ${k.expiring.unpriced ? "at least " : ""}${money(k.expiring.value)}`,
                ],
              },
            ]
          : []),
        ...(k.waste
          ? [
              {
                cells: [
                  "Thrown away today",
                  `${k.waste.unpriced ? "at least " : ""}${money(k.waste.cost)} - mostly ${k.waste.topIngredient} (${k.waste.topReason})`,
                ],
              },
            ]
          : []),
      ]
    : [];
  const movements: IRow[] = [
    ...(d.deposits ? [{ cells: ["Cash moved to the bank", money(d.deposits)] }] : []),
    ...(d.withdrawals ? [{ cells: ["Bank money moved to the drawer", money(d.withdrawals)] }] : []),
  ];
  const accountRows: IRow[] = d.accounts.map(a => ({
    cells: [a.name, formatMinor(a.expected), formatMinor(a.counted), a.variance === 0 ? "Balanced" : shortOrOver(a.variance)],
    tone: a.variance === 0 ? "good" : "bad",
  }));

  const text = [
    `${d.restaurantName}`,
    `${d.branchName} - ${longDate}`,
    `${by}. ${verdict}.`,
    "",
    `Sales: ${money(sales)} (cash ${money(d.cashSales)}, card & wallets ${money(d.cardSales)})`,
    ...(d.income ? [`Other income: ${money(d.income)}`] : []),
    `Expenses: ${money(d.expenses)}`,
    `Left after expenses: ${money(net)}`,
    ...(d.deposits ? [`Cash moved to the bank: ${money(d.deposits)}`] : []),
    ...(d.withdrawals ? [`Bank money moved to the drawer: ${money(d.withdrawals)}`] : []),
    ...(glance.length ? ["", "Orders:", ...glance.map(r => r.cells.filter(Boolean).join(" - "))] : []),
    ...(dishRows.length ? ["", "Top dishes:", ...dishRows.map(r => r.cells.join(" - "))] : []),
    ...(mixRows.length ? ["", "Order mix:", ...mixRows.map(r => r.cells.join(" - "))] : []),
    ...(staffOrders.length ? ["", "Top staff - most orders:", ...staffOrders.map(r => r.cells.join(" - ")), `(${STAFF_HELP.orders})`] : []),
    ...(staffSuggestions.length
      ? ["", "Top staff - most suggestions sold:", ...staffSuggestions.map(r => r.cells.join(" - ")), `(${STAFF_HELP.suggestions})`]
      : []),
    ...(stockRows.length ? ["", "Stock to watch:", ...stockRows.map(r => r.cells.join(": "))] : []),
    "",
    `Accounts (${d.currency}):`,
    ...d.accounts.map(
      a =>
        `${a.name}: expected ${formatMinor(a.expected)}, counted ${formatMinor(a.counted)}, ${a.variance === 0 ? "balanced" : shortOrOver(a.variance).toLowerCase()}`
    ),
    ...(d.note ? ["", `Note: ${d.note}`] : []),
    "",
    `See today's insights: ${BRAND.url}/admin/analytics?period=today`,
    "",
    "FeastoX - support@feastox.com",
  ].join("\n");

  return {
    subject,
    text,
    html: renderEmailLayout({
      title: subject,
      preheader: `${verdict}. ${money(sales)} in sales, ${money(net)} left after expenses.`,
      footerReason: "You are receiving this because you are an owner of this restaurant on FeastoX.",
      body: [
        logoTile(d.restaurantLogoUrl, d.restaurantName),
        heading(d.restaurantName),
        `<p style="margin:0 0 6px;font-family:${FONT.sans};font-size:16px;line-height:1.5;color:${COLOUR.ink};">${escapeHtml(d.branchName)} &middot; ${escapeHtml(longDate)}</p>`,
        paragraph(by),
        pill(verdict, off.length === 0 ? "good" : "bad"),
        section("Takings", rows(takings)),
        ...(glance.length ? [section("Orders", rows(glance))] : []),
        ...(dishRows.length ? [section("Top dishes", rows(dishRows))] : []),
        ...(mixRows.length ? [section("Order mix", rows(mixRows))] : []),
        ...(staffOrders.length ? [section("Top staff - most orders", rows(staffOrders) + hint(STAFF_HELP.orders))] : []),
        ...(staffSuggestions.length
          ? [section("Top staff - most suggestions sold", rows(staffSuggestions) + hint(STAFF_HELP.suggestions))]
          : []),
        ...(stockRows.length ? [section("Stock to watch", rows(stockRows))] : []),
        ...(movements.length ? [section("Money moved", rows(movements))] : []),
        section("Accounts", rows(accountRows, ["Account", "Expected", "Counted", "Difference"])),
        ...(d.note ? [quote(d.closedByName ? `Note from ${d.closedByName}` : "Note", d.note)] : []),
        button("See today's insights", `${BRAND.url}/admin/analytics?period=today`),
        note("Amounts are in " + d.currency + ". Differences are counted minus expected."),
      ],
    }),
  };
}
