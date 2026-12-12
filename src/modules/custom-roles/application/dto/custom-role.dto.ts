import { createZodDto } from "nestjs-zod";
import { createCustomRoleSchema, updateCustomRoleSchema } from "../../interfaces/http/validations/custom-role.validation";

export class CreateCustomRoleDto extends createZodDto(createCustomRoleSchema) {}
export class UpdateCustomRoleDto extends createZodDto(updateCustomRoleSchema) {}
