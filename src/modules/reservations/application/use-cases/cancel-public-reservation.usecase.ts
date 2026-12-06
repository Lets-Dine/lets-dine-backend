import { Injectable } from "@nestjs/common";
import { ConflictException, NotFoundException } from "../../../../common/exceptions";
import { RESERVATION_ERROR_MESSAGES } from "../../domain/constants";
import { IPublicReservation } from "../../domain/interfaces/reservation.interface";
import { ReservationRepository } from "../../domain/repositories/reservation.repository";
import { canMoveReservation } from "../../domain/utils/reservation-status.util";
import { toPublicReservation } from "../../domain/utils/reservation-view.util";
import { ReservationStatus } from "@prisma/client";

/**
 * A diner cancels through their link. Same transition rule as staff (PENDING or CONFIRMED only).
 * No audit entry: the audit log records a staff member's action, and a diner has no staff actor to name.
 */
@Injectable()
export class CancelPublicReservationUsecase {
  constructor(private readonly reservationRepository: ReservationRepository) {}

  async execute(token: string): Promise<IPublicReservation> {
    const existing = await this.reservationRepository.findByToken(token);
    if (!existing) throw new NotFoundException(RESERVATION_ERROR_MESSAGES.NOT_FOUND);

    if (!canMoveReservation(existing.status, ReservationStatus.CANCELLED)) {
      throw new ConflictException({
        ...RESERVATION_ERROR_MESSAGES.INVALID_TRANSITION,
        detail: { from: existing.status, to: ReservationStatus.CANCELLED },
      });
    }
    if (existing.startsAt.getTime() < Date.now()) throw new ConflictException(RESERVATION_ERROR_MESSAGES.ALREADY_PAST);

    // Compare-and-set: if staff declined it between our read and this write, the write matches nothing and the diner is told.
    const updated = await this.reservationRepository.updateStatusIf(existing.id, existing.status, ReservationStatus.CANCELLED);
    if (!updated) {
      throw new ConflictException({
        ...RESERVATION_ERROR_MESSAGES.INVALID_TRANSITION,
        detail: { from: existing.status, to: ReservationStatus.CANCELLED },
      });
    }
    return toPublicReservation({ ...existing, status: updated.status });
  }
}
