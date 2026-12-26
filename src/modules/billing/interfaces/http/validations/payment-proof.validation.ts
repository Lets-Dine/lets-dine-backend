import { z } from "zod";

/** The Cloudinary URL of the owner's screenshot (uploaded straight from the browser). */
export const paymentProofSchema = z.object({
  url: z.string().trim().url().max(1000).startsWith("https://res.cloudinary.com/"),
});

export const renewSchema = z.object({
  /** Skip eSewa checkout and just return the open invoice, to be paid by QR and proved with a screenshot. */
  manual: z.boolean().optional(),
});

export const paymentQrSchema = z.object({
  url: z.string().trim().url().max(1000).startsWith("https://res.cloudinary.com/").nullable(),
});
