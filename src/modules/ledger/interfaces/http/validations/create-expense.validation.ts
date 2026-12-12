import { ExpenseKind, PaymentMethod } from "@prisma/client";
import { z } from "zod";

export const createExpenseSchema = z.object({
  kind: z.nativeEnum(ExpenseKind).default(ExpenseKind.EXPENSE),
  amount: z.number().int().min(1).max(2_000_000_000),
  method: z.nativeEnum(PaymentMethod).default(PaymentMethod.CASH),
  category: z.string().trim().min(1).max(60),
  note: z.string().trim().max(300).default(""),
  /** The account the money left (or, for INCOME, arrived in). Omit to use the default account for the method. */
  accountId: z.string().uuid().optional(),
  /** DEPOSIT / WITHDRAWAL only: the account the money arrived in. Send with `accountId`, or neither. */
  toAccountId: z.string().uuid().optional(),
});

export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;
