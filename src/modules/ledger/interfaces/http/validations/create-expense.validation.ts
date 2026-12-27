import { ExpenseKind, PaymentMethod } from "@prisma/client";
import { z } from "zod";

export const createExpenseSchema = z
  .object({
    kind: z.nativeEnum(ExpenseKind).default(ExpenseKind.EXPENSE),
    amount: z.number().int().min(1).max(2_000_000_000),
    method: z.nativeEnum(PaymentMethod).default(PaymentMethod.CASH),
    category: z.string().trim().min(1).max(60),
    note: z.string().trim().max(300).default(""),
    /** When it actually happened, for a late-entered income or expense. Defaults to now; never in the future. */
    transactionDate: z.string().datetime().optional(),
    /** The account the money left (or, for INCOME, arrived in). Omit to use the default account for the method. */
    accountId: z.string().uuid().optional(),
    /** DEPOSIT / WITHDRAWAL only: the account the money arrived in. Send with `accountId`, or neither. */
    toAccountId: z.string().uuid().optional(),
  })
  .refine(d => d.kind !== ExpenseKind.EXPENSE || d.category.toLowerCase() !== "stock", {
    path: ["category"],
    message: "Stock purchases are recorded from inventory (Buy stock). For a one-off purchase, use another category such as Supplies.",
  })
  .refine(d => !d.transactionDate || new Date(d.transactionDate).getTime() <= Date.now() + 60_000, {
    path: ["transactionDate"],
    message: "Transaction date cannot be in the future",
  });

export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;
