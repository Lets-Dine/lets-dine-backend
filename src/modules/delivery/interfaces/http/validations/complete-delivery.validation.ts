import { PaymentMethod } from "@prisma/client";
import { z } from "zod";

export const completeDeliverySchema = z.object({
  /** What actually came back. Short cash is recorded, never refused. */
  cashCollected: z.number().int().min(0).max(100_000_000).default(0),
  /** The configured payment method the customer paid with. A non-cash method is a sale paid in full, with no cash for the courier to hand over. */
  paymentMethodConfigId: z.string().uuid().nullish(),
  /** The account it landed in, for a method that lets it go to another account than its own. */
  paymentAccountId: z.string().uuid().nullish(),
  /** Split payment: what the customer paid the restaurant directly (QR, card, wallet) besides the courier's cash. Kept on the run for settling. */
  tenders: z
    .array(
      z.object({
        paymentMethodConfigId: z.string().uuid().nullish(),
        method: z.nativeEnum(PaymentMethod).nullish(),
        amount: z.number().int().min(1).max(1_000_000_000),
      })
    )
    .max(10)
    .optional(),
});

export type CompleteDeliveryInput = z.infer<typeof completeDeliverySchema>;
