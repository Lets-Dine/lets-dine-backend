import { z } from "zod";

export const realDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  // 2026-02-30 would roll over to March and 2026-13-01 is invalid; only a date that survives the round trip is real.
  .refine(value => new Date(value).toISOString().slice(0, 10) === value, "Not a real date")
  .transform(value => new Date(value));

const base = z.object({
  name: z.string().trim().min(1).max(120),
  /** Exactly one of these: a single dish, or every dish in a category. */
  dishId: z.string().uuid().nullable().default(null),
  categoryId: z.string().uuid().nullable().default(null),
  percentOff: z.number().int().min(1).max(99),
  /** 0 = Sunday … 6 = Saturday; empty = every day. */
  days: z.array(z.number().int().min(0).max(6)).max(7).default([]),
  /** Minutes after local midnight; the window is start inclusive, end exclusive. */
  startMinute: z.number().int().min(0).max(1439).default(0),
  endMinute: z.number().int().min(1).max(1440).default(1440),
  startsOn: realDate.nullable().default(null),
  endsOn: realDate.nullable().default(null),
  isActive: z.boolean().default(true),
});

export const createOfferSchema = base
  .refine(offer => (offer.dishId === null) !== (offer.categoryId === null), "Set a dish or a category, not both")
  .refine(offer => offer.startMinute < offer.endMinute, "The window must end after it starts")
  .refine(offer => !offer.startsOn || !offer.endsOn || offer.startsOn <= offer.endsOn, "The end date is before the start date");

/** A patch is validated against the merged result in the service, so each field is simply optional here. */
export const updateOfferSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  percentOff: z.number().int().min(1).max(99).optional(),
  days: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  startMinute: z.number().int().min(0).max(1439).optional(),
  endMinute: z.number().int().min(1).max(1440).optional(),
  startsOn: realDate.nullable().optional(),
  endsOn: realDate.nullable().optional(),
  isActive: z.boolean().optional(),
});

export type CreateOfferInput = z.infer<typeof createOfferSchema>;
export type UpdateOfferInput = z.infer<typeof updateOfferSchema>;
