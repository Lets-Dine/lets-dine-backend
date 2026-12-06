import { createZodDto } from "nestjs-zod";
import { createComboSchema, updateComboSchema } from "../../interfaces/http/validations/combo.validation";

export class CreateComboDto extends createZodDto(createComboSchema) {}
export class UpdateComboDto extends createZodDto(updateComboSchema) {}
