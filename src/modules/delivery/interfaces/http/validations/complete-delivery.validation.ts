import { z } from "zod";

export const completeDeliverySchema = z.object({
  /** What actually came back. Short cash is recorded, never refused. */
  cashCollected: z.number().int().min(0).max(100_000_000).default(0),
  /** The configured payment method the customer paid with. A non-cash method is a sale paid in full, with no cash for the courier to hand over. */
  paymentMethodConfigId: z.string().uuid().nullish(),
  /** The account it landed in, for a method that lets it go to another account than its own. */
  paymentAccountId: z.string().uuid().nullish(),
});

export type CompleteDeliveryInput = z.infer<typeof completeDeliverySchema>;
