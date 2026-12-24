import { z } from "zod";

export const reopenDeliveryOrderSchema = z.object({
  /** Why the settlement is being undone: it lands on the credit notes and the audit log. */
  reason: z.string().trim().min(3).max(150),
});

export type ReopenDeliveryOrderInput = z.infer<typeof reopenDeliveryOrderSchema>;
