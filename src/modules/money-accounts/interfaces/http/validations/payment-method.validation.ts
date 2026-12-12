import { PaymentMethodKind } from "@prisma/client";
import { z } from "zod";

export const createPaymentMethodSchema = z.object({
  name: z.string().trim().min(1).max(60),
  kind: z.nativeEnum(PaymentMethodKind),
  accountId: z.string().uuid(),
  allowAccountOverride: z.boolean().default(false),
  enabled: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(999).default(0),
  qrImageUrl: z.string().url().max(2048).nullable().optional(),
});

export const updatePaymentMethodSchema = z
  .object({
    name: z.string().trim().min(1).max(60).optional(),
    accountId: z.string().uuid().optional(),
    allowAccountOverride: z.boolean().optional(),
    enabled: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(999).optional(),
    qrImageUrl: z.string().url().max(2048).nullable().optional(),
    archived: z.boolean().optional(),
  })
  .strict()
  .refine(value => Object.keys(value).length > 0, { message: "Nothing to update" });

export type CreatePaymentMethodInput = z.infer<typeof createPaymentMethodSchema>;
export type UpdatePaymentMethodInput = z.infer<typeof updatePaymentMethodSchema>;
