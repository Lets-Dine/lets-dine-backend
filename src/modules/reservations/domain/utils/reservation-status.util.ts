import { ReservationStatus } from "@prisma/client";

/** A request is answered once (PENDING → CONFIRMED or DECLINED); after that only a cancellation is possible. */
const NEXT_STATUSES: Record<ReservationStatus, ReservationStatus[]> = {
  PENDING: [ReservationStatus.CONFIRMED, ReservationStatus.DECLINED, ReservationStatus.CANCELLED],
  CONFIRMED: [ReservationStatus.CANCELLED],
  DECLINED: [],
  CANCELLED: [],
};

export function canMoveReservation(from: ReservationStatus, to: ReservationStatus): boolean {
  return NEXT_STATUSES[from].includes(to);
}
