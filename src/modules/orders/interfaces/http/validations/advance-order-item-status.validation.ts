import { OrderItemStatus } from "@prisma/client";
import { z } from "zod";

/** Staff move a line forward, or back to PENDING to undo a start — CANCELLED is never a staff-chosen target. */
export const advanceOrderItemStatusSchema = z.object({
  status: z
    .nativeEnum(OrderItemStatus)
    .refine(status => status !== OrderItemStatus.CANCELLED, {
      message: "An item can only be moved to PENDING, PREPARING, READY or SERVED",
    }),
});

export type AdvanceOrderItemStatusInput = z.infer<typeof advanceOrderItemStatusSchema>;
