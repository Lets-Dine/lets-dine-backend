import { DeliverySettlementMethod } from "@prisma/client";
import { z } from "zod";

export const settleDeliveryOrderSchema = z.object({
  /** Pay the courier's fee as part of settling. False leaves it owed, to be paid later from the courier's page. */
  payFee: z.boolean().default(true),
  /** How the fee is paid, when it is. */
  feeMethod: z.nativeEnum(DeliverySettlementMethod).default(DeliverySettlementMethod.CASH),
  /** The money account the fee is paid from. Without one, the branch default for the method. */
  payFromAccountId: z.string().uuid().nullish(),
});

export type SettleDeliveryOrderInput = z.infer<typeof settleDeliveryOrderSchema>;
