import { z } from "zod";
import { weeklyHoursSchema } from "../../../domain/utils/opening-hours.util";
import { phoneSchema } from "./register-restaurant.validation";

/** Empty clears to null; otherwise an http(s) link of at most 500 characters. */
const optionalHttpUrl = z
  .string()
  .trim()
  .nullish()
  .transform(v => (v === undefined ? undefined : v || null))
  .pipe(
    z
      .string()
      .max(500)
      .url()
      .regex(/^https?:\/\//, "Use an http or https link")
      .nullish()
  );

export const updateRestaurantSchema = z
  .object({
    name: z.string().min(1).max(120).optional(),
    /** Registered name printed on receipts. Omitted leaves it unchanged; empty is refused. */
    legalName: z.string().trim().min(1).max(120).optional(),
    tagline: z.string().max(160).optional(),
    description: z.string().max(2000).optional(),
    coverImageUrl: z.string().url().max(5000).nullish(),
    logoUrl: z.string().url().max(5000).nullish(),
    currency: z.string().length(3).toUpperCase().optional(),
    timezone: z.string().min(1).max(60).optional(),
    /** §41 — fees are configuration, and changing them is an audited settings change. */
    serviceChargeRate: z.number().min(0).max(1).optional(),
    taxRate: z.number().min(0).max(1).optional(),
    /** Flat minor-unit delivery charge; null clears it back to "no fee". */
    deliveryFeeAmount: z.number().int().min(0).nullish(),
    /** Off = no delivery orders; the menu stays visible. */
    deliveryEnabled: z.boolean().optional(),
    /** Off = diners cannot order for pick-up; staff can still ring one up. */
    pickupEnabled: z.boolean().optional(),
    deliveryChannel: z.enum(["APP", "WHATSAPP"]).optional(),
    /** Same rule as the owner phone at sign-up, with the country code included (wa.me needs it). Empty clears it; "+", spaces and dashes are dropped. */
    whatsappNumber: z
      .string()
      .trim()
      .nullish()
      .transform(v => (v === undefined ? undefined : v || null))
      .pipe(phoneSchema.nullish())
      .transform(v => (v ? v.replace(/\D/g, "") : v)),
    /** Display number for diners, same rule as the sign-up phone; unlike `whatsappNumber` it keeps its "+" and is not reduced to digits. Empty clears it. */
    phone: z
      .string()
      .trim()
      .nullish()
      .transform(v => (v === undefined ? undefined : v || null))
      .pipe(phoneSchema.nullish()),
    instagramUrl: optionalHttpUrl,
    facebookUrl: optionalHttpUrl,
    tiktokUrl: optionalHttpUrl,
    websiteUrl: optionalHttpUrl,
    /** Weekly hours; null clears them back to "not set". */
    openingHours: weeklyHoursSchema.nullish(),
    /** Whether diners can request a table through the public page. */
    reservationsEnabled: z.boolean().optional(),
    /** Whether starting a dish takes its recipe off stock. */
    autoConsumeStock: z.boolean().optional(),
    /** VAT/PAN registration number for receipts; null/empty clears it. */
    vatPanNumber: z
      .string()
      .trim()
      .max(30)
      .nullish()
      .transform(v => (v === undefined ? undefined : v || null)),
    /** Whether the restaurant is VAT-registered (needs a PAN to count); off, its bills say they are not tax invoices. */
    vatRegistered: z.boolean().optional(),
    /** Pinned on a map; the name is free text the owner can edit. Send all three, or all null to clear. */
    addressName: z.string().trim().min(1).max(200).nullish(),
    latitude: z.number().min(-90).max(90).nullish(),
    longitude: z.number().min(-180).max(180).nullish(),
    isActive: z.boolean().optional(),
  })
  .refine(d => (d.latitude == null) === (d.longitude == null), { message: "latitude and longitude go together", path: ["latitude"] });

export type UpdateRestaurantInput = z.infer<typeof updateRestaurantSchema>;
