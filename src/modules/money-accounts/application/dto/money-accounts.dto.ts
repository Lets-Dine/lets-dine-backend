import { createZodDto } from "nestjs-zod";
import { createMoneyAccountSchema, updateMoneyAccountSchema } from "../../interfaces/http/validations/money-account.validation";
import { createPaymentMethodSchema, updatePaymentMethodSchema } from "../../interfaces/http/validations/payment-method.validation";

export class CreateMoneyAccountDto extends createZodDto(createMoneyAccountSchema) {}
export class UpdateMoneyAccountDto extends createZodDto(updateMoneyAccountSchema) {}
export class CreatePaymentMethodDto extends createZodDto(createPaymentMethodSchema) {}
export class UpdatePaymentMethodDto extends createZodDto(updatePaymentMethodSchema) {}
