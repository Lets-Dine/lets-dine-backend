import { createZodDto } from "nestjs-zod";
import { addOrderItemSchema, addOrderItemsSchema } from "../../interfaces/http/validations/add-order-item.validation";

export class AddOrderItemDto extends createZodDto(addOrderItemSchema) {}

export class AddOrderItemsDto extends createZodDto(addOrderItemsSchema) {}
