import { z } from "zod";

export const moveOrderItemSchema = z.object({
  targetTableId: z.string().uuid("Select a valid target table"),
  quantity: z.number().int().min(1).optional(),
});

export type MoveOrderItemInput = z.infer<typeof moveOrderItemSchema>;
