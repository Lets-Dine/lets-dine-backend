import { createZodDto } from "nestjs-zod";
import { signUpCodeSchema } from "../../../restaurants/interfaces/http/validations/register-restaurant.validation";

export class SignUpCodeDto extends createZodDto(signUpCodeSchema) {}
