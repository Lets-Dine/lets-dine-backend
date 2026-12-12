import { PaymentMethod } from "@prisma/client";
import { z } from "zod";

/** Collects some or all of what a bill still owes. The amount is checked against what the server says is owed. */
export const collectPaymentSchema = z
  .object({
    amount: z.number().int().min(1),
    method: z.nativeEnum(PaymentMethod).optional(),
    paymentMethodConfigId: z.string().uuid().optional(),
    accountId: z.string().uuid().optional(),
    reference: z.string().trim().max(100).default(""),
    /** A retry of the same request carries the same key and gets the first collection back, not a second one. */
    idempotencyKey: z.string().trim().min(8).max(100),
  })
  .refine(body => body.method || body.paymentMethodConfigId, { message: "Give a payment method", path: ["method"] });
export type CollectPaymentInput = z.infer<typeof collectPaymentSchema>;

export const refundPaymentSchema = z
  .object({
    amount: z.number().int().min(1),
    /** Not needed when refunding a collection: the refund goes back the way the money came in. */
    method: z.nativeEnum(PaymentMethod).optional(),
    paymentMethodConfigId: z.string().uuid().optional(),
    /** Where the money is paid out of, when it is not a collection being reversed. */
    accountId: z.string().uuid().optional(),
    /** The collection being reversed, when known. */
    tenderId: z.string().uuid().optional(),
    reason: z.string().trim().max(200).default(""),
    idempotencyKey: z.string().trim().min(8).max(100),
  })
  .refine(body => body.tenderId || body.method || body.paymentMethodConfigId, {
    message: "Give a payment method or the collection being refunded",
    path: ["method"],
  });
export type RefundPaymentInput = z.infer<typeof refundPaymentSchema>;
