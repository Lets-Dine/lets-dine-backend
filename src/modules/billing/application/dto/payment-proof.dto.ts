import { createZodDto } from "nestjs-zod";
import { paymentProofSchema, paymentQrSchema, renewSchema } from "../../interfaces/http/validations/payment-proof.validation";

export class PaymentProofDto extends createZodDto(paymentProofSchema) {}
export class RenewDto extends createZodDto(renewSchema) {}
export class PaymentQrDto extends createZodDto(paymentQrSchema) {}
