import { createZodDto } from "nestjs-zod";
import { fetchAnalyticsReportSchema } from "../../interfaces/http/validations/fetch-analytics-report.validation";

export class FetchAnalyticsReportDto extends createZodDto(fetchAnalyticsReportSchema) {}
