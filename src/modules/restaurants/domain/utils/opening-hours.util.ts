import { z } from "zod";
import { localClock } from "../../../branches/domain/utils/branch-hours.util";

export const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

export type IHoursRange = { open: string; close: string };

export type WeeklyHours = Record<(typeof WEEKDAYS)[number], IHoursRange[]>;

const OPEN_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const CLOSE_TIME = /^(?:([01]\d|2[0-3]):[0-5]\d|24:00)$/;

function toMinutes(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

const rangeSchema = z.object({
  open: z.string().regex(OPEN_TIME, "Use 24-hour HH:mm"),
  close: z.string().regex(CLOSE_TIME, "Use 24-hour HH:mm, or 24:00 for midnight"),
});

// ponytail: overnight ranges (close before open) are refused; the owner models past-midnight as close "24:00". Add wrap-around if owners ask.
const dayRangesSchema = z
  .array(rangeSchema)
  .max(3, "At most 3 opening ranges a day")
  .superRefine((ranges, ctx) => {
    ranges.forEach((range, i) => {
      if (toMinutes(range.close) <= toMinutes(range.open)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Close must be after open" });
      }
      // Each range must start at or after the previous one ends, which also keeps them sorted.
      if (i > 0 && toMinutes(range.open) < toMinutes(ranges[i - 1].close)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Ranges must be sorted and must not overlap" });
      }
    });
  });

/** All seven days are required; an empty array marks the day closed. */
export const weeklyHoursSchema = z.object({
  sun: dayRangesSchema,
  mon: dayRangesSchema,
  tue: dayRangesSchema,
  wed: dayRangesSchema,
  thu: dayRangesSchema,
  fri: dayRangesSchema,
  sat: dayRangesSchema,
});

/** Whether a restaurant is open at this instant, judged on its own wall clock. */
export function isOpenAt(hours: WeeklyHours, date: Date, timezone: string): boolean {
  const { dayOfWeek, minutes } = localClock(date, timezone);
  return hours[WEEKDAYS[dayOfWeek]].some(range => toMinutes(range.open) <= minutes && minutes < toMinutes(range.close));
}
