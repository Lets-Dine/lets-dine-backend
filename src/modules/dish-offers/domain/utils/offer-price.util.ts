import { percentOf } from "../../../orders/domain/utils/money.util";

/** When something runs: switched on, on these weekdays (none = every day), between these hours, within these dates. */
export interface ISchedule {
  days: number[];
  startMinute: number;
  endMinute: number;
  startsOn: Date | null;
  endsOn: Date | null;
  isActive: boolean;
}

export interface IOfferRule extends ISchedule {
  id: string;
  name: string;
  dishIds: string[];
  categoryId: string | null;
  percentOff: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
const clockFormat = (timeZone: string) => {
  let format = formatters.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      weekday: "short",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    formatters.set(timeZone, format);
  }
  return format;
};

/** The wall clock in `timeZone` at `now`: weekday (0 = Sunday), minutes after midnight, and the calendar day as YYYY-MM-DD. */
function localClock(now: Date, timeZone: string) {
  const parts = Object.fromEntries(
    clockFormat(timeZone)
      .formatToParts(now)
      .map(part => [part.type, part.value])
  );
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday);
  return { weekday, minute: Number(parts.hour) * 60 + Number(parts.minute), day: `${parts.year}-${parts.month}-${parts.day}` };
}

type Clock = ReturnType<typeof localClock>;

/** Switched on, and the clock falls inside its dates, weekdays and hours. Says nothing of which dish it covers. */
function inWindow(offer: ISchedule, clock: Clock): boolean {
  if (!offer.isActive) return false;
  if (offer.days.length > 0 && !offer.days.includes(clock.weekday)) return false;
  if (clock.minute < offer.startMinute || clock.minute >= offer.endMinute) return false;
  // `@db.Date` comes back as UTC midnight of that date, so its ISO date is the calendar date as entered.
  if (offer.startsOn && clock.day < offer.startsOn.toISOString().slice(0, 10)) return false;
  if (offer.endsOn && clock.day > offer.endsOn.toISOString().slice(0, 10)) return false;
  return true;
}

/** Whether a schedule is running at `now` on the clock of `timeZone`. */
export function withinSchedule(schedule: ISchedule, now: Date, timeZone: string): boolean {
  return inWindow(schedule, localClock(now, timeZone));
}

/** True when the offer is switched on, covers this dish, and `now` falls inside its dates, weekdays and hours. */
export function offerApplies(offer: IOfferRule, dish: { id: string; categoryId: string }, now: Date, timeZone: string): boolean {
  if (offer.dishIds.length > 0 ? !offer.dishIds.includes(dish.id) : offer.categoryId !== dish.categoryId) return false;
  return inWindow(offer, localClock(now, timeZone));
}

/** The offers running at `now`, whatever they cover. */
export function runningOffers(offers: IOfferRule[], now: Date, timeZone: string): IOfferRule[] {
  const clock = localClock(now, timeZone);
  return offers.filter(offer => inWindow(offer, clock));
}

/**
 * The next minute at which the set of running offers changes, within `horizonMinutes`, or null. Clients refetch their prices at
 * that moment, so nobody keeps looking at a price that has just stopped being charged. Stepped a minute at a time on a cached
 * formatter, which is cheap and, unlike date arithmetic across zones, right around clock changes.
 */
export function nextScheduleChange(
  items: (ISchedule & { id: string })[],
  now: Date,
  timeZone: string,
  horizonMinutes = 24 * 60
): Date | null {
  if (items.length === 0) return null;
  const signature = (at: Date) => {
    const clock = localClock(at, timeZone);
    return items
      .filter(item => inWindow(item, clock))
      .map(item => item.id)
      .sort()
      .join();
  };
  const minute = 60_000;
  const start = Math.floor(now.getTime() / minute) * minute;
  const now0 = signature(new Date(start));
  for (let step = 1; step <= horizonMinutes; step++) {
    const at = new Date(start + step * minute);
    if (signature(at) !== now0) return at;
  }
  return null;
}

/**
 * One offer per line, best for the diner wins. `price` is the base dish or variant price in minor units,
 * add-ons are added after, undiscounted. `offerId` is null when nothing applied.
 */
export function applyOffers(
  price: number,
  dish: { id: string; categoryId: string },
  offers: IOfferRule[],
  now: Date,
  timeZone: string
): { price: number; listPrice: number; offerId: string | null; percentOff: number | null } {
  let best: IOfferRule | null = null;
  for (const offer of offers) {
    if (offerApplies(offer, dish, now, timeZone) && (!best || offer.percentOff > best.percentOff)) best = offer;
  }
  return best
    ? { price: price - percentOf(price, best.percentOff / 100), listPrice: price, offerId: best.id, percentOff: best.percentOff }
    : { price, listPrice: price, offerId: null, percentOff: null };
}
