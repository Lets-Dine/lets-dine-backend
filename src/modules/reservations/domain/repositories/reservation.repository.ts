import { ReservationStatus } from "@prisma/client";
import { IPaginationOptions, PaginatedResponse } from "../../../../common/interfaces";
import { IReservation, IReservationWithRestaurant } from "../interfaces/reservation.interface";

export interface IReservationCreate {
  restaurantId: string;
  name: string;
  phone: string;
  partySize: number;
  startsAt: Date;
  note: string;
  token: string;
}

export interface IReservationsFetchQuery {
  restaurantId: string;
  status?: ReservationStatus;
  from?: Date;
  to?: Date;
}

export abstract class ReservationRepository {
  abstract create(data: IReservationCreate): Promise<IReservation>;
  abstract findById(id: string, restaurantId: string): Promise<IReservation | null>;
  abstract findByToken(token: string): Promise<IReservationWithRestaurant | null>;
  /** Moves the row only if it is still in `from`; null means someone else changed it first. */
  abstract updateStatusIf(id: string, from: ReservationStatus, to: ReservationStatus): Promise<IReservation | null>;
  abstract fetchAll(query: IReservationsFetchQuery, options?: IPaginationOptions): Promise<PaginatedResponse<IReservation>>;
}
