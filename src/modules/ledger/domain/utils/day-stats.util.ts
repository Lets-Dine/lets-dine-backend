import { IOrderTypeTotals, IWeekdayHourCell } from "../../../analytics/domain/interfaces/analytics-report.interface";
import { IDayStats } from "../../../../common/email/templates/day-close.email";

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
