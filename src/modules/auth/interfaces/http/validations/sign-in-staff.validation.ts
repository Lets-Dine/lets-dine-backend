import { z } from "zod";

export const signInStaffSchema = z.object({
  email: z.string().email().max(180),
  pin: z.string().regex(/^\d{4,8}$/, "PIN must be 4 to 8 digits"),
  /** Only needed by somebody who works at more than one restaurant. */
  restaurantId: z.string().uuid().optional(),
  /** Branch to start in; falls back to the default (or first) branch the member can reach. */
  branchId: z.string().uuid().optional(),
  /** Random id the client keeps per browser/phone, so the owner can see a login used on many devices. Older clients omit it. */
  deviceId: z.string().min(8).max(100).optional(),
});

export type SignInStaffInput = z.infer<typeof signInStaffSchema>;
