import { z } from "zod";

export const fetchInsightsSchema = z.object({
  /** Narrow to one branch; omitted = every branch the caller can see. */
  branchId: z.string().uuid().optional(),
});

export type FetchInsightsQuery = z.infer<typeof fetchInsightsSchema>;
