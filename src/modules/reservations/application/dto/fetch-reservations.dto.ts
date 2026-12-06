import { createZodDto } from "nestjs-zod";
import { fetchReservationsSchema } from "../../interfaces/http/validations/reservation.validation";

export class FetchReservationsDto extends createZodDto(fetchReservationsSchema) {}
