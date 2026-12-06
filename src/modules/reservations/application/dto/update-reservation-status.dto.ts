import { createZodDto } from "nestjs-zod";
import { updateReservationStatusSchema } from "../../interfaces/http/validations/reservation.validation";

export class UpdateReservationStatusDto extends createZodDto(updateReservationStatusSchema) {}
