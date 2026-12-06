import { Injectable } from "@nestjs/common";
import { AuthEntity, PaginatedResponse } from "../../../../common/interfaces";
import { IStaffReservation } from "../../domain/interfaces/reservation.interface";
import { ReservationRepository } from "../../domain/repositories/reservation.repository";
import { toStaffReservation } from "../../domain/utils/reservation-view.util";
import { FetchReservationsQuery } from "../../interfaces/http/validations/reservation.validation";

@Injectable()
export class FetchReservationsUsecase {
  constructor(private readonly reservationRepository: ReservationRepository) {}

  /** Without a `from`, the list starts now: staff open it to see what is coming up. */
  async execute(query: FetchReservationsQuery, authEntity: AuthEntity): Promise<PaginatedResponse<IStaffReservation>> {
    const page = await this.reservationRepository.fetchAll(
      {
        restaurantId: authEntity.restaurantId,
        status: query.status,
        from: query.from ?? new Date(),
        to: query.to,
      },
      query
    );
    return { ...page, rows: page.rows.map(toStaffReservation) };
  }
}
