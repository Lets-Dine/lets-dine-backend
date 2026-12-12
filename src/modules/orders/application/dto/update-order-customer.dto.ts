import { createZodDto } from "nestjs-zod";
import { updateOrderCustomerSchema } from "../../interfaces/http/validations/update-order-customer.validation";

export class UpdateOrderCustomerDto extends createZodDto(updateOrderCustomerSchema) {}
