import { z } from "zod";

export const fetchStaffBoardSchema = z.object({
  period: z.enum(["today", "week"]),
});

export type FetchStaffBoardQuery = z.infer<typeof fetchStaffBoardSchema>;
