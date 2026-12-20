import { z } from "zod";

export const setDeliveryDiscountSchema = z.object({
  /** A flat minor-unit reduction off the order's subtotal; 0 removes it. Service charge and tax follow the discounted subtotal. */
  discount: z.number().int().min(0).max(100_000_000),
  /** A manager vouching for a discount the caller may not give alone: who, and their own PIN. Ignored when not needed. */
  approval: z.object({ memberId: z.string().uuid(), pin: z.string().regex(/^\d{4,8}$/, "PIN must be 4 to 8 digits") }).optional(),
});

export type SetDeliveryDiscountInput = z.infer<typeof setDeliveryDiscountSchema>;
