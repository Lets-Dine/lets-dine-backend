import { IOrderTypeTotals, IWeekdayHourCell } from "../../../analytics/domain/interfaces/analytics-report.interface";
import { IDayStats, IStockWatch } from "../../../../common/email/templates/day-close.email";

/** Percent change from `previous` to `current`, whole numbers; null when there is nothing before to compare with. */
export const percentChange = (current: number, previous: number): number | null =>
  previous > 0 ? Math.round(((current - previous) / previous) * 100) : null;

/** The restaurant-local hour with the most orders, or null when there were none. Ties go to the earlier hour. */
export function busiestHour(cells: IWeekdayHourCell[]): { hour: number; orders: number } | null {
  const hours = new Array<number>(24).fill(0);
  for (const cell of cells) hours[cell.hour] += cell.orders;
  const top = Math.max(...hours);
  return top > 0 ? { hour: hours.indexOf(top), orders: top } : null;
}

const MIX_LABEL: Record<string, string> = { DINE_IN: "Dine-in", PICKUP: "Pick-up", DELIVERY: "Delivery" };

export const orderMix = (rows: IOrderTypeTotals[]): IDayStats["mix"] =>
  rows.map(r => ({ label: MIX_LABEL[r.orderType] ?? r.orderType, orders: r.orders, total: r.total }));

const SHOWN = 3;
const qty = (n: number, unit: string) => {
  const big = unit === "g" ? "kg" : unit === "ml" ? "L" : null;
  return big && Math.abs(n) >= 1000 ? `${Number((n / 1000).toFixed(2))} ${big}` : `${n} ${unit}`;
};
const REASON: Record<string, string> = {
  SPOILED: "spoiled",
  EXPIRED: "expired",
  SPILLED: "spilled",
  TRIM: "prep trim",
  RETURNED: "sent back",
  OTHER: "other",
};

/** The stock section of the day-close mail, or null on a calm day. Pure so the thresholds can be tested. */
export function stockWatch(
  ingredients: { name: string; unit: string; quantity: number; parLevel: number }[],
  expiring: { name: string; value: number | null }[],
  waste: { count: number; cost: number; unpriced: number; byReason: { reason: string }[]; byIngredient: { name: string }[] }
): IStockWatch | null {
  const out = ingredients.filter(i => i.quantity <= 0);
  // Least stocked relative to its line first.
  const low = ingredients
    .filter(i => i.quantity > 0 && i.parLevel > 0 && i.quantity <= i.parLevel)
    .sort((a, b) => a.quantity / a.parLevel - b.quantity / b.parLevel);
  const expNames = [...new Set(expiring.map(e => e.name))];
  const result: IStockWatch = {
    outCount: out.length,
    lowCount: low.length,
    out: out.slice(0, SHOWN).map(i => i.name),
    low: low.slice(0, SHOWN).map(i => ({ name: i.name, quantity: qty(i.quantity, i.unit) })),
    expiring: expiring.length
      ? {
          count: expNames.length,
          value: expiring.reduce((t, e) => t + (e.value ?? 0), 0),
          unpriced: expiring.some(e => e.value === null),
          names: expNames.slice(0, SHOWN),
        }
      : null,
    waste: waste.count
      ? {
          count: waste.count,
          cost: waste.cost,
          unpriced: waste.unpriced > 0,
          topReason: REASON[waste.byReason[0].reason] ?? waste.byReason[0].reason.toLowerCase(),
          topIngredient: waste.byIngredient[0].name,
        }
      : null,
  };
  return result.outCount || result.lowCount || result.expiring || result.waste ? result : null;
}
