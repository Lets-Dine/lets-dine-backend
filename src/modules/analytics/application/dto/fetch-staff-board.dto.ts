import { createZodDto } from "nestjs-zod";
import { fetchStaffBoardSchema } from "../../interfaces/http/validations/fetch-staff-board.validation";

export class FetchStaffBoardDto extends createZodDto(fetchStaffBoardSchema) {}
