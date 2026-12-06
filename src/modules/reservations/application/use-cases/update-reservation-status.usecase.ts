import { Injectable } from "@nestjs/common";
import { AuditAction } from "@prisma/client";
import { ConflictException, NotFoundException } from "../../../../common/exceptions";
import { AuthEntity } from "../../../../common/interfaces";
import { AuditLogService } from "../../../audit-logs/application/audit-log.service";
import { RESERVATION_ERROR_MESSAGES } from "../../domain/constants";
import { IStaffReservation } from "../../domain/interfaces/reservation.interface";
import { ReservationRepository } from "../../domain/repositories/reservation.repository";
import { canMoveReservation } from "../../domain/utils/reservation-status.util";
import { toStaffReservation } from "../../domain/utils/reservation-view.util";
import { UpdateReservationStatusInput } from "../../interfaces/http/validations/reservation.validation";

@Injectable()
export class UpdateReservationStatusUsecase {
  constructor(
    private readonly reservationRepository: ReservationRepository,
    private readonly auditLogService: AuditLogService
  ) {}

  async execute(id: string, dto: UpdateReservationStatusInput, authEntity: AuthEntity): Promise<IStaffReservation> {
    const existing = await this.reservationRepository.findById(id, authEntity.restaurantId);
    if (!existing) throw new NotFoundException(RESERVATION_ERROR_MESSAGES.NOT_FOUND);

    if (!canMoveReservation(existing.status, dto.status)) {
      throw new ConflictException({
        ...RESERVATION_ERROR_MESSAGES.INVALID_TRANSITION,
        detail: { from: existing.status, to: dto.status },
      });
    }

    // Compare-and-set: a concurrent change to this row makes the write match nothing, so it is refused rather than overwritten.
    const updated = await this.reservationRepository.updateStatusIf(id, existing.status, dto.status);
    if (!updated) {
      throw new ConflictException({
        ...RESERVATION_ERROR_MESSAGES.INVALID_TRANSITION,
        detail: { from: existing.status, to: dto.status },
      });
    }

    await this.auditLogService.record(
      {
        action: AuditAction.reservation_status_changed,
        subject: `Reservation for ${existing.name}, party of ${existing.partySize}`,
        detail: `status: ${existing.status} → ${updated.status}`,
      },
      authEntity
    );

    return toStaffReservation(updated);
  }
}
