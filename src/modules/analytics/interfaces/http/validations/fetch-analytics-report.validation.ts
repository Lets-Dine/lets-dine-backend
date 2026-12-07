import { z } from "zod";

const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const MAX_CUSTOM_DAYS = 366;

export const fetchAnalyticsReportSchema = z
  .object({
    period: z.enum(["today", "week", "month"]),
    /** Narrow to one branch. Owners default to every branch; others to the branches they are assigned to. */
    branchId: z.string().uuid().optional(),
    /** A custom window, restaurant-local dates and both inclusive. When given, it replaces `period`'s window. */
    /** "range" draws the daily revenue trend over the selected window; default is the last 30 days. */
    trend: z.enum(["30d", "range"]).optional(),
    from: localDate.optional(),
    to: localDate.optional(),
  })
  .refine(query => (query.from === undefined) === (query.to === undefined), { message: "from and to go together", path: ["to"] })
  .refine(
    query => {
      if (!query.from || !query.to) return true;
      const days = (Date.parse(query.to) - Date.parse(query.from)) / 86_400_000 + 1;
      return days >= 1 && days <= MAX_CUSTOM_DAYS;
    },
    { message: `to must not be before from, and the range is at most ${MAX_CUSTOM_DAYS} days`, path: ["to"] }
  );

export type FetchAnalyticsReportQuery = z.infer<typeof fetchAnalyticsReportSchema>;
