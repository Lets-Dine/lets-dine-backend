import { randomBytes } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { BadRequestException, NotFoundException } from "../../../../common/exceptions";
import { RESTAURANT_ERROR_MESSAGES } from "../../../restaurants/domain/constants";
import { RestaurantRepository } from "../../../restaurants/domain/repositories/restaurant.repository";
import { isOpenAt } from "../../../restaurants/domain/utils/opening-hours.util";
import { RESERVATION_ERROR_MESSAGES, RESERVATION_RULES } from "../../domain/constants";
import { IReservation } from "../../domain/interfaces/reservation.interface";
import { ReservationRepository } from "../../domain/repositories/reservation.repository";
import { CreateReservationInput } from "../../interfaces/http/validations/reservation.validation";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** A diner's request. It is PENDING until staff answer it; nothing is held at the table yet. */
@Injectable()
export class CreateReservationUsecase {
  constructor(
    private readonly restaurantRepository: RestaurantRepository,
    private readonly reservationRepository: ReservationRepository
  ) {}

  async execute(slug: string, dto: CreateReservationInput): Promise<IReservation> {
    const restaurant = await this.restaurantRepository.findBySlug(slug);
    if (!restaurant || !restaurant.isActive) throw new NotFoundException(RESTAURANT_ERROR_MESSAGES.NOT_FOUND);
    if (!restaurant.reservationsEnabled) throw new BadRequestException(RESERVATION_ERROR_MESSAGES.DISABLED);

    const now = Date.now();
    if (dto.startsAt.getTime() < now + RESERVATION_RULES.MIN_NOTICE_MINUTES * MINUTE) {
      throw new BadRequestException(RESERVATION_ERROR_MESSAGES.TOO_SOON);
    }
    if (dto.startsAt.getTime() > now + RESERVATION_RULES.MAX_DAYS_AHEAD * DAY) {
      throw new BadRequestException(RESERVATION_ERROR_MESSAGES.TOO_FAR);
    }

    // Hours are opt-in: with none set, any time is accepted. Only the start time is checked; ponytail: a party that stays past closing is not policed.
    if (restaurant.openingHours && !isOpenAt(restaurant.openingHours, dto.startsAt, restaurant.timezone)) {
      throw new BadRequestException(RESERVATION_ERROR_MESSAGES.OUTSIDE_HOURS);
    }

    return this.reservationRepository.create({
      restaurantId: restaurant.id,
      name: dto.name,
      phone: dto.phone,
      partySize: dto.partySize,
      startsAt: dto.startsAt,
      note: dto.note ?? "",
      // 128 bits from the OS RNG: the link is the only credential the diner gets.
      token: randomBytes(16).toString("base64url"),
    });
  }
}
