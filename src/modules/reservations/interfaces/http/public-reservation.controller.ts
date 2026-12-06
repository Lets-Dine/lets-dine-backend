import { Body, Controller, Param, Post, UseGuards } from "@nestjs/common";
import { Throttle, ThrottlerGuard } from "@nestjs/throttler";
import { IHttpResponse } from "../../../../common/interfaces";
import { buildHttpResponse } from "../../../../common/utils";
import { CreateReservationDto } from "../../application/dto/create-reservation.dto";
import { CreateReservationUsecase } from "../../application/use-cases/create-reservation.usecase";
import { RESERVATION_SUCCESS_MESSAGES } from "../../domain/constants";

/** Diner-facing: no auth, throttled like the public contact form, because anyone on the internet can reach it. */
@Controller("public/restaurants")
export class PublicReservationController {
  constructor(private readonly createReservationUsecase: CreateReservationUsecase) {}

  /** The token is the diner's only way back to this request; it is returned once, here. */
  @Post("/:slug/reservations")
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60 * 60_000 } })
  async create(
    @Param("slug") slug: string,
    @Body() dto: CreateReservationDto
  ): Promise<IHttpResponse<{ id: string; status: string; token: string }>> {
    const { id, status, token } = await this.createReservationUsecase.execute(slug, dto);
    return buildHttpResponse({ id, status, token }, RESERVATION_SUCCESS_MESSAGES.RESERVATION_CREATED);
  }
}
