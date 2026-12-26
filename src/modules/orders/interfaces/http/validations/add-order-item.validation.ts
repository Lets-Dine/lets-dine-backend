import { z } from "zod";

export const addOrderItemSchema = z.object({
  dishId: z.string().uuid(),
  addOnIds: z.array(z.string().uuid()).max(20).optional().default([]),
  variantId: z.string().uuid().optional(),
  /** For a combo with "pick one" parts: which option the diner chose in each. */
  comboChoices: z
    .array(z.object({ slot: z.number().int().min(0).max(11), dishId: z.string().uuid() }))
    .max(12)
    .optional(),
  /** Set when staff added this from a suggestion; only a new line carries it, never one merged into an existing line. */
  upsellSource: z.enum(["cart_strip", "order_nudge", "waiter_chip"]).optional(),
  /** For the kitchen, e.g. "no onion". A unit with a different note is its own line, never merged into another. */
  note: z.string().trim().max(280).optional(),
  /** The regular this table was seated for; used only when this item opens the visit's first order. */
  customerId: z.string().uuid().optional(),
});

export type AddOrderItemInput = z.infer<typeof addOrderItemSchema>;

/** Several dishes (with quantities) onto an existing pick-up/delivery order in one send, so they share one KOT. */
export const addOrderItemsSchema = z.object({
  lines: z
    .array(addOrderItemSchema.extend({ quantity: z.number().int().min(1).max(50).default(1) }))
    .min(1)
    .max(50),
});

export type AddOrderItemsInput = z.infer<typeof addOrderItemsSchema>;
