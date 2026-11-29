import { createZodDto } from "nestjs-zod";
import {
  createContactSchema,
  createFeedbackSchema,
  fetchFeedbackSchema,
  updateFeedbackStatusSchema,
} from "../../interfaces/http/validations/feedback.validation";

export class CreateFeedbackDto extends createZodDto(createFeedbackSchema) {}
export class CreateContactDto extends createZodDto(createContactSchema) {}
export class FetchFeedbackDto extends createZodDto(fetchFeedbackSchema) {}
export class UpdateFeedbackStatusDto extends createZodDto(updateFeedbackStatusSchema) {}
