import { createZodDto } from "nestjs-zod";
import { createReservationSchema } from "../../interfaces/http/validations/reservation.validation";

export class CreateReservationDto extends createZodDto(createReservationSchema) {}
