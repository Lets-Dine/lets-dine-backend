import { ReservationStatus } from "@prisma/client";
import { z } from "zod";
import { paginationSchema } from "../../../../../common/dto";
import { phoneSchema } from "../../../../restaurants/interfaces/http/validations/register-restaurant.validation";
import { RESERVATION_RULES } from "../../../domain/constants";

export const createReservationSchema = z.object({
  name: z.string().trim().min(1).max(120),
  phone: phoneSchema,
  partySize: z.number().int().min(1).max(RESERVATION_RULES.MAX_PARTY_SIZE),
  startsAt: z
    .string()
    .datetime({ offset: true })
    .transform(value => new Date(value)),
  note: z.string().trim().max(300).optional(),
});

/** Staff can only answer a request or cancel it; PENDING is never something they set. */
export const updateReservationStatusSchema = z.object({
  status: z.enum([ReservationStatus.CONFIRMED, ReservationStatus.DECLINED, ReservationStatus.CANCELLED]),
});

export const fetchReservationsSchema = z.object({
  ...paginationSchema,
  status: z.nativeEnum(ReservationStatus).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

export type CreateReservationInput = z.infer<typeof createReservationSchema>;
export type UpdateReservationStatusInput = z.infer<typeof updateReservationStatusSchema>;
export type FetchReservationsQuery = z.infer<typeof fetchReservationsSchema>;
