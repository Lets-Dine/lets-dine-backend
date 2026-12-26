import { createZodDto } from "nestjs-zod";
import { fetchInsightsSchema } from "../../interfaces/http/validations/fetch-insights.validation";

export class FetchInsightsDto extends createZodDto(fetchInsightsSchema) {}
