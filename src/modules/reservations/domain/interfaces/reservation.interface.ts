import { ReservationStatus } from "@prisma/client";

export interface IReservation {
  id: string;
  restaurantId: string;
  name: string;
  phone: string;
  partySize: number;
  startsAt: Date;
  note: string;
  status: ReservationStatus;
  /** Secret link the diner keeps. Never sent to staff, who do not need it. */
  token: string;
  createdAt: Date;
  updatedAt: Date;
}

/** What staff see: everything except the diner's secret link. */
export type IStaffReservation = Omit<IReservation, "token">;

/** What a diner sees through their link: their own request and the restaurant's public details, no ids and no guest phone. */
export interface IPublicReservation {
  name: string;
  partySize: number;
  startsAt: Date;
  note: string;
  status: ReservationStatus;
  restaurant: { name: string; slug: string; phone: string | null; timezone: string };
}

export type IReservationWithRestaurant = IReservation & {
  restaurant: { name: string; slug: string; phone: string | null; timezone: string };
};
