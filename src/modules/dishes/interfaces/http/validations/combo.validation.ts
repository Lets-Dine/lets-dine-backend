import { z } from "zod";
import { createDishSchema } from "./create-dish.validation";

const components = z
  .array(
    z.object({
      /** Parts sharing a slot are alternatives. Omitted = a slot of its own. */
      slot: z.number().int().min(0).max(11).optional(),
      dishId: z.string().uuid(),
      quantity: z.number().int().min(1).max(20).default(1),
      /** Required when the dish has variants; checked against the dish in the use case. */
      variantId: z.string().uuid().nullish(),
      addOnIds: z.array(z.string().uuid()).max(10).default([]),
    })
  )
  .min(1)
  .max(12);

/** A combo is a dish that bundles others: it has no variants, add-ons, station or recipe of its own. */
const comboOnly = { station: true, autoConsumeStock: true, spiceLevel: true } as const;

export const createComboSchema = createDishSchema.omit(comboOnly).extend({ components });
export const updateComboSchema = createComboSchema
  .partial()
  .refine(value => Object.keys(value).length > 0, { message: "Provide at least one change" });

export type CreateComboInput = z.infer<typeof createComboSchema>;
export type UpdateComboInput = z.infer<typeof updateComboSchema>;
