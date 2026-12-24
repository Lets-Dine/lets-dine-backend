import { DeliverySettlementMethod, PaymentMethod } from "@prisma/client";
import { z } from "zod";

export const settleDeliveryOrderSchema = z.object({
  /** Pay the courier's fee as part of settling. False leaves it owed, to be paid later from the courier's page. */
  payFee: z.boolean().default(true),
  /** How the fee is paid, when it is. */
  feeMethod: z.nativeEnum(DeliverySettlementMethod).default(DeliverySettlementMethod.CASH),
  /** Leave the whole bill owed by the customer instead of collected now (needs a customer). Not when the courier handed over cash. */
  credit: z.boolean().optional(),
  /** Payments the customer made straight to the restaurant (QR, card, wallet), on top of any cash the courier collected. Each is a method the branch has set up, or a plain method. */
  tenders: z
    .array(
      z.object({
        paymentMethodConfigId: z.string().uuid().nullish(),
        method: z.nativeEnum(PaymentMethod).nullish(),
        amount: z.number().int().min(1).max(1_000_000_000),
        reference: z.string().trim().max(100).optional(),
      })
    )
    .max(10)
    .optional(),
  /** How much of the courier's collected cash is handed over now. Less than collected leaves the rest on the courier's account as cash held. Default: all of it. */
  cashHandedOver: z.number().int().min(0).max(1_000_000_000).optional(),
  /** The money account the fee is paid from. Without one, the branch default for the method. */
  payFromAccountId: z.string().uuid().nullish(),
});

export type SettleDeliveryOrderInput = z.infer<typeof settleDeliveryOrderSchema>;
