import { Injectable } from "@nestjs/common";
import { NotFoundException } from "../../../../common/exceptions";
import { RESERVATION_ERROR_MESSAGES } from "../../domain/constants";
import { IPublicReservation } from "../../domain/interfaces/reservation.interface";
import { ReservationRepository } from "../../domain/repositories/reservation.repository";
import { toPublicReservation } from "../../domain/utils/reservation-view.util";

/** The diner's own request, found by the secret link they were given. An unknown link is simply not found. */
@Injectable()
export class FetchPublicReservationUsecase {
  constructor(private readonly reservationRepository: ReservationRepository) {}

  async execute(token: string): Promise<IPublicReservation> {
    const reservation = await this.reservationRepository.findByToken(token);
    if (!reservation) throw new NotFoundException(RESERVATION_ERROR_MESSAGES.NOT_FOUND);
    return toPublicReservation(reservation);
  }
}
