import { z } from "zod";

export const adjustBalanceSchema = z.object({
  supplier: z.string().trim().min(1).max(80),
  /** The balance to set, in signed minor units: positive is to pay, negative is to collect, 0 resets. */
  // Bounded well inside the Int column, so the stored difference can never overflow it.
  balance: z.number().int().min(-1_000_000_000).max(1_000_000_000),
  /** Required: a balance that moves with no money or delivery behind it needs its reason on record. */
  note: z.string().trim().min(1).max(200),
});

export type AdjustBalanceInput = z.infer<typeof adjustBalanceSchema>;
