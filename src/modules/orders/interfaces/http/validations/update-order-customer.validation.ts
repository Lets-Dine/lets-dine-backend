import { z } from "zod";

/** Same shape a dine-in order takes at order time; `null` takes the customer off. */
export const updateOrderCustomerSchema = z.object({
  customer: z
    .object({
      phone: z.string().min(6).max(20),
      name: z.string().min(1).max(60),
    })
    .nullable(),
});

export type UpdateOrderCustomerInput = z.infer<typeof updateOrderCustomerSchema>;
