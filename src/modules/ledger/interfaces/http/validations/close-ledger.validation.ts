import { z } from "zod";

export const closeLedgerSchema = z.object({
  /** The cash physically in the drawer. On a branch's first close this is simply its opening float. */
  closingCounted: z.number().int().min(0),
  /** The bank (card / off-cash) balance as the bank shows it. On a first close, its opening balance. */
  bankCounted: z.number().int().min(0),
  /** Other accounts counted in this cash-up (any account not listed keeps showing movements only). */
  accounts: z
    .array(z.object({ accountId: z.string().uuid(), counted: z.number().int().min(0) }))
    .max(50)
    .default([])
    .refine(list => new Set(list.map(a => a.accountId)).size === list.length, { message: "An account can be counted once per cash-up" }),
  note: z.string().trim().max(300).default(""),
});

export type CloseLedgerInput = z.infer<typeof closeLedgerSchema>;
