import { createZodDto } from "nestjs-zod";
import { moveOrderItemSchema } from "../../interfaces/http/validations/move-order-item.validation";

export class MoveOrderItemDto extends createZodDto(moveOrderItemSchema) {}
