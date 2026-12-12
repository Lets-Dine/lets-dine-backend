import { MoneyAccountType } from "@prisma/client";
import { z } from "zod";

export const createMoneyAccountSchema = z.object({
  name: z.string().trim().min(1).max(60),
  type: z.nativeEnum(MoneyAccountType),
  /** Omit for an account every branch shares. */
  branchId: z
    .string()
    .uuid()
    .nullish()
    .transform(value => value ?? null),
  isDefault: z.boolean().default(false),
  /** Optional starting balance (minor units) to seed on the branch's latest cash-up so the cash book tracks this account immediately. */
  openingBalance: z.number().int().min(0).max(2_000_000_000).optional(),
});

export const updateMoneyAccountSchema = z
  .object({
    name: z.string().trim().min(1).max(60).optional(),
    /** Only "true" is meaningful: another account takes the default by setting it on that one. */
    isDefault: z.boolean().optional(),
    openingBalance: z.number().int().min(0).max(2_000_000_000).optional(),
    archived: z.boolean().optional(),
  })
  .strict()
  .refine(value => Object.keys(value).length > 0, { message: "Nothing to update" });

export type CreateMoneyAccountInput = z.infer<typeof createMoneyAccountSchema>;
export type UpdateMoneyAccountInput = z.infer<typeof updateMoneyAccountSchema>;
