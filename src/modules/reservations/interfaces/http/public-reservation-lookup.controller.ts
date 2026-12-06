import { Controller, Get, HttpCode, HttpStatus, Param, Post, UseGuards } from "@nestjs/common";
import { Throttle, ThrottlerGuard } from "@nestjs/throttler";
import { IHttpResponse } from "../../../../common/interfaces";
import { buildHttpResponse } from "../../../../common/utils";
import { CancelPublicReservationUsecase } from "../../application/use-cases/cancel-public-reservation.usecase";
import { FetchPublicReservationUsecase } from "../../application/use-cases/fetch-public-reservation.usecase";
import { RESERVATION_SUCCESS_MESSAGES } from "../../domain/constants";
import { IPublicReservation } from "../../domain/interfaces/reservation.interface";

/** A diner's own request, reached through the secret link. Cancelling is throttled like the create endpoint; the lookup allows the status page's 30s polling. */
@Controller("public/reservations")
export class PublicReservationLookupController {
  constructor(
    private readonly fetchPublicReservationUsecase: FetchPublicReservationUsecase,
    private readonly cancelPublicReservationUsecase: CancelPublicReservationUsecase
  ) {}

  @Get("/:token")
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 300, ttl: 60 * 60_000 } })
  async fetch(@Param("token") token: string): Promise<IHttpResponse<IPublicReservation>> {
    const reservation = await this.fetchPublicReservationUsecase.execute(token);
    return buildHttpResponse(reservation, RESERVATION_SUCCESS_MESSAGES.RESERVATION_FETCHED);
  }

  @Post("/:token/cancel")
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60 * 60_000 } })
  async cancel(@Param("token") token: string): Promise<IHttpResponse<IPublicReservation>> {
    const reservation = await this.cancelPublicReservationUsecase.execute(token);
    return buildHttpResponse(reservation, RESERVATION_SUCCESS_MESSAGES.RESERVATION_CANCELLED);
  }
}
