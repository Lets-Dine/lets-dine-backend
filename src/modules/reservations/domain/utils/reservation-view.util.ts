import { IPublicReservation, IReservation, IReservationWithRestaurant, IStaffReservation } from "../interfaces/reservation.interface";

/** Staff never get the secret link back, so it is removed here rather than trusted to each caller. */
export function toStaffReservation(reservation: IReservation): IStaffReservation {
  const { token: _token, ...rest } = reservation;
  return rest;
}

/** Diner-facing view: no ids, no token, and not the guest's own phone number. */
export function toPublicReservation(reservation: IReservationWithRestaurant): IPublicReservation {
  return {
    name: reservation.name,
    partySize: reservation.partySize,
    startsAt: reservation.startsAt,
    note: reservation.note,
    status: reservation.status,
    restaurant: reservation.restaurant,
  };
}
