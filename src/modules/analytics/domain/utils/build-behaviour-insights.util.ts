import { IWeekdayHourCell } from "../interfaces/analytics-report.interface";
import { IInsight, ILapsedRegular, IOrderTypeAttachment, ISetupFacts, ITableQrUsage } from "../interfaces/insights.interface";

/** Whole weeks of orders the quiet-hours scan reads; each weekday then occurs exactly this many times. */
export const DEAD_HOURS_WEEKS = 4;
const MIN_DEAD_HOURS_ORDERS = 20;
/** An hour is quiet below this share of the average hour inside the day's trading band. */
const QUIET_RATIO = 0.4;
const MIN_QUIET_STRETCH_HOURS = 2;
/** When this share of open hours is quiet, filling gaps is the wrong frame: the job is getting orders at all. */
const MOSTLY_QUIET_SHARE = 0.7;
const BEST_SLOTS = 3;

export const REGULAR_MIN_ORDERS = 3;
export const LAPSED_DAYS = 30;
/** Past this a customer is gone, not lapsed, and a nudge is unlikely to bring them back. */
export const LAPSED_LOOKBACK_DAYS = 180;

const MIN_ORDERS_FOR_RATES = 20;
const MIN_TABLE_ORDERS = 5;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const ORDER_TYPE_LABEL: Record<string, string> = { DINE_IN: "Dine-in", DELIVERY: "Delivery", PICKUP: "Pickup" };

const hourLabel = (hour: number): string => {
  const h = hour % 24;
  return `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? "am" : "pm"}`;
};

const DAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

type Band = { first: number; last: number };

/** Hours the restaurant is open each ISO weekday (1 = Monday), from its configured schedule. Empty when it never set one. */
function bandsFromOpeningHours(openingHours: ISetupFacts["openingHours"]): Map<number, Band> {
  const bands = new Map<number, Band>();
  DAY_KEYS.forEach((key, index) => {
    for (const { open, close } of openingHours?.[key] ?? []) {
      const [openH, openM] = open.split(":").map(Number);
      const [closeH, closeM] = close.split(":").map(Number);
      const first = openH;
      // ponytail: a night shift (close at or before open) is read as open until midnight; the after-midnight part isn't scanned.
      const end = closeH * 60 + closeM <= openH * 60 + openM ? 24 : closeH + (closeM > 0 ? 1 : 0);
      const last = end - 1;
      if (Number.isNaN(first) || Number.isNaN(last) || last < first) continue;
      const band = bands.get(index + 1);
      bands.set(index + 1, band ? { first: Math.min(band.first, first), last: Math.max(band.last, last) } : { first, last });
    }
  });
  return bands;
}

/** Fallback when no schedule is set: from the first to the last hour that took an order that weekday. */
function bandsFromOrders(cells: IWeekdayHourCell[]): Map<number, Band> {
  const bands = new Map<number, Band>();
  for (const { weekday, hour } of cells) {
    const band = bands.get(weekday);
    bands.set(weekday, band ? { first: Math.min(band.first, hour), last: Math.max(band.last, hour) } : { first: hour, last: hour });
  }
  return bands;
}

/**
 * Stretches of at least two open hours that take under 40% of the average hour's orders (with a sparse month that
 * means none at all). "Open" is the restaurant's own opening hours, else the hours it actually traded. Reads
 * `DEAD_HOURS_WEEKS` weeks of cells; null when there is too little to say.
 */
export function buildDeadHours(cells: IWeekdayHourCell[], openingHours: ISetupFacts["openingHours"] = null): IInsight | null {
  const total = cells.reduce((sum, cell) => sum + cell.orders, 0);
  if (total < MIN_DEAD_HOURS_ORDERS) return null;

  const scheduled = bandsFromOpeningHours(openingHours);
  const bands = scheduled.size > 0 ? scheduled : bandsFromOrders(cells);

  const grid = new Map(cells.map(cell => [`${cell.weekday}:${cell.hour}`, cell.orders]));
  let slots = 0;
  let openOrders = 0;
  for (const [weekday, { first, last }] of bands) {
    slots += last - first + 1;
    for (let hour = first; hour <= last; hour++) openOrders += grid.get(`${weekday}:${hour}`) ?? 0;
  }
  if (slots === 0) return null;
  const averageHour = openOrders / slots;
  const quiet = (weekday: number, hour: number) => (grid.get(`${weekday}:${hour}`) ?? 0) < averageHour * QUIET_RATIO;

  let quietSlots = 0;
  const slotOrders: { weekday: number; hour: number; orders: number }[] = [];
  for (const [weekday, { first, last }] of bands) {
    for (let hour = first; hour <= last; hour++) {
      if (quiet(weekday, hour)) quietSlots++;
      slotOrders.push({ weekday, hour, orders: grid.get(`${weekday}:${hour}`) ?? 0 });
    }
  }

  // Nearly everything is quiet: a list of gaps would be the whole week. Say so, and start from what already works.
  if (quietSlots / slots >= MOSTLY_QUIET_SHARE) {
    const best = slotOrders
      .filter(slot => slot.orders > 0)
      .sort((a, b) => b.orders - a.orders)
      .slice(0, BEST_SLOTS);
    return {
      id: "dead-hours",
      severity: "high",
      area: "offers",
      message:
        `${Math.round((quietSlots / slots) * 100)}% of your open hours (${quietSlots} of ${slots}) were quiet over the last ${DEAD_HOURS_WEEKS} weeks, so the job is getting orders at all, not filling gaps.` +
        (best.length
          ? " Start with the slots below, your busiest: offer something there, and make sure every table has a QR and the menu is live."
          : " Make sure every table has a QR and the menu is live."),
      count: best.length,
      items: best.map(slot => ({
        id: `${slot.weekday}-${slot.hour}`,
        name: `${WEEKDAYS[slot.weekday - 1]}, ${hourLabel(slot.hour)} – ${hourLabel(slot.hour + 1)}`,
        detail: `${slot.orders} ${slot.orders === 1 ? "order" : "orders"} in ${DEAD_HOURS_WEEKS} weeks`,
      })),
    };
  }

  const items: IInsight["items"] = [];
  for (const [weekday, { first, last }] of [...bands].sort((a, b) => a[0] - b[0])) {
    let start: number | null = null;
    for (let hour = first; hour <= last + 1; hour++) {
      const isQuiet = hour <= last && quiet(weekday, hour);
      if (isQuiet && start === null) start = hour;
      if (!isQuiet && start !== null) {
        if (hour - start >= MIN_QUIET_STRETCH_HOURS) {
          let orders = 0;
          for (let h = start; h < hour; h++) orders += grid.get(`${weekday}:${h}`) ?? 0;
          items.push({
            id: `${weekday}-${start}`,
            name: `${WEEKDAYS[weekday - 1]}, ${hourLabel(start)} – ${hourLabel(hour)}`,
            detail:
              `${orders} ${orders === 1 ? "order" : "orders"} in ${DEAD_HOURS_WEEKS} weeks` +
              (averageHour >= 1 ? `, against about ${Math.round(averageHour * (hour - start))} in an average stretch` : ""),
          });
        }
        start = null;
      }
    }
  }
  if (items.length === 0) return null;

  return {
    id: "dead-hours",
    severity: "medium",
    area: "offers",
    message: `${items.length} quiet ${items.length === 1 ? "stretch" : "stretches"} while you're open: ${
      averageHour * QUIET_RATIO < 1 ? "no orders at all" : "under 40% of an average hour's orders"
    } in the last ${DEAD_HOURS_WEEKS} weeks. A happy-hour offer or a combo could fill them.`,
    count: items.length,
    items,
  };
}

/** Customers with 3+ orders whose last one was 30–180 days ago. `now` is injected so the days-ago text is testable. */
export function buildLapsedRegulars(rows: ILapsedRegular[], now: Date): IInsight | null {
  if (rows.length === 0) return null;
  const count = rows[0].totalMatching;

  return {
    id: "lapsed-regulars",
    severity: count >= 10 ? "high" : "medium",
    area: "customers",
    message: `${count === 1 ? "1 regular has" : `${count} regulars have`} not ordered in over ${LAPSED_DAYS} days. A win-back offer is the cheapest sale you can make.`,
    count,
    items: rows.map(row => ({
      id: row.customerId,
      name: row.name,
      revenue: row.spent,
      detail: `${row.orders} orders, last ${Math.floor((now.getTime() - row.lastOrderAt.getTime()) / DAY_MS)} days ago`,
    })),
  };
}

/** Orders with no customer on them can never be invited back. Quiet until there are enough orders for a share to mean something. */
export function buildOrdersWithoutCustomer(rows: IOrderTypeAttachment[]): IInsight | null {
  const orders = rows.reduce((sum, row) => sum + row.orders, 0);
  const without = rows.reduce((sum, row) => sum + row.orders - row.withCustomer, 0);
  if (orders < MIN_ORDERS_FOR_RATES) return null;
  const pct = Math.round((without / orders) * 100);
  if (pct < 30) return null;

  return {
    id: "orders-no-customer",
    severity: pct >= 70 ? "high" : pct >= 40 ? "medium" : "low",
    area: "customers",
    message: `${pct}% of this month's orders (${without} of ${orders}) have no customer on them, so you can't invite those guests back. Ask for a phone number at the till or when they order.`,
    count: without,
    items: rows
      .filter(row => row.orders > row.withCustomer)
      .sort((a, b) => b.orders - b.withCustomer - (a.orders - a.withCustomer))
      .map(row => ({
        id: row.orderType,
        name: ORDER_TYPE_LABEL[row.orderType] ?? row.orderType,
        detail: `${row.orders - row.withCustomer} of ${row.orders} orders`,
      })),
  };
}

/** How much of the dine-in ordering guests do themselves from the table QR, and which busy tables never do. */
export function buildLowQrUse(tables: ITableQrUsage[]): IInsight | null {
  const orders = tables.reduce((sum, table) => sum + table.orders, 0);
  const byQr = tables.reduce((sum, table) => sum + table.qrOrders, 0);
  if (orders < MIN_ORDERS_FOR_RATES) return null;
  const pct = Math.round((byQr / orders) * 100);
  if (pct >= 50) return null;

  const never = tables.filter(table => table.orders >= MIN_TABLE_ORDERS && table.qrOrders === 0).sort((a, b) => b.orders - a.orders);
  return {
    id: "low-qr-use",
    severity: pct < 20 ? "high" : "medium",
    area: "tables",
    message: `Only ${pct}% of dine-in orders came from guests ordering by QR. Staff keyed in the rest. Put the QR where guests can see it and point them to it.`,
    count: never.length,
    items: never.map(table => ({ id: table.tableId, name: table.name, detail: `${table.orders} orders, none by QR` })),
  };
}
