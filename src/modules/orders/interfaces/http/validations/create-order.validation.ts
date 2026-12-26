import { z } from "zod";

/**
 * §18/§36 — the cart sends what and how many, never prices or totals. Those are
 * read server-side at checkout.
 */
export const createOrderBase = z.object({
  lines: z
    .array(
      z.object({
        dishId: z.string().uuid(),
        quantity: z.number().int().min(1).max(50),
        note: z.string().max(280).optional(),
        addOnIds: z.array(z.string().uuid()).max(20).optional().default([]),
        variantId: z.string().uuid().optional(),
        /** Set when the diner added this from a suggestion, for upsell attribution. */
        upsellSource: z.enum(["cart_strip", "order_nudge", "waiter_chip"]).optional(),
        /** For a combo with "pick one" parts: which option the diner chose in each. */
        comboChoices: z
          .array(z.object({ slot: z.number().int().min(0).max(11), dishId: z.string().uuid() }))
          .max(12)
          .optional(),
      })
    )
    .min(1)
    .max(60),
  /**
   * Delivery only — ignored for a dine-in session. Overrides the `Customer`
   * row's own default for this one order (e.g. deliver to the office instead
   * of home); phone/name always come from the session's own customer, never
   * the client.
   */
  deliveryAddress: z.string().min(1).max(500).optional(),
  /** Delivery only — where the device was when the diner tapped "use my location". Only stored when both are sent. */
  deliveryLatitude: z.number().min(-90).max(90).optional(),
  deliveryLongitude: z.number().min(-180).max(180).optional(),
  deliveryNote: z.string().max(280).optional(),
  /**
   * A delivery session's customer says how this order reaches them: brought to the address (the default) or
   * collected at the counter. Ignored for a table or floor session.
   */
  fulfilment: z.enum(["DELIVERY", "PICKUP"]).optional(),
  /**
   * Dine-in only (table or floor) — identity captured at order time rather than at session
   * start (§16b). Upserted as a `Customer` keyed by `(restaurantId, phone)`, same as a
   * delivery session's own customer, and the resulting row is linked to the order. Ignored
   * for a delivery session, whose identity always comes from the session instead.
   */
  customer: z
    .object({
      phone: z.string().min(6).max(20),
      name: z.string().min(1).max(60),
    })
    .optional(),
  /**
   * Floor orders only — which cabin/room/spot on the floor to bring this
   * order to, typed in at checkout and snapshotted onto the order. Distinct
   * from `customer`: this is where the order goes, not who it's for. Ignored
   * for a table or delivery session.
   */
  floorVisitorName: z.string().min(1).max(60).optional(),
});

export const createOrderSchema = createOrderBase;

export type CreateOrderInput = z.infer<typeof createOrderSchema>;
