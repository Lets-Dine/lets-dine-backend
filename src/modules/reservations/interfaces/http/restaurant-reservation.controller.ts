import { Body, Controller, Get, Param, Patch, Query, UseGuards } from "@nestjs/common";
import { AbilityGuard, AuthGuard, AuthUser, CheckPolicies, checkPermissionRules } from "../../../../common/auth";
import { type AuthEntity, IHttpResponse, PaginatedResponse } from "../../../../common/interfaces";
import { ParseUuidPipe } from "../../../../common/pipes";
import { buildHttpResponse } from "../../../../common/utils";
import { FetchReservationsDto } from "../../application/dto/fetch-reservations.dto";
import { UpdateReservationStatusDto } from "../../application/dto/update-reservation-status.dto";
import { FetchReservationsUsecase } from "../../application/use-cases/fetch-reservations.usecase";
import { UpdateReservationStatusUsecase } from "../../application/use-cases/update-reservation-status.usecase";
import { RESERVATION_SUCCESS_MESSAGES } from "../../domain/constants";
import { IStaffReservation } from "../../domain/interfaces/reservation.interface";

/** Staff answer requests at the desk, so the same permission that lets them run orders lets them answer these. */
@Controller("reservations")
export class RestaurantReservationController {
  constructor(
    private readonly fetchReservationsUsecase: FetchReservationsUsecase,
    private readonly updateReservationStatusUsecase: UpdateReservationStatusUsecase
  ) {}

  @Get()
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["orders:view"]]))
  async fetchAll(
    @Query() query: FetchReservationsDto,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<PaginatedResponse<IStaffReservation>>> {
    const reservations = await this.fetchReservationsUsecase.execute(query, authEntity);
    return buildHttpResponse(reservations, RESERVATION_SUCCESS_MESSAGES.RESERVATIONS_FETCHED);
  }

  @Patch("/:id/status")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["orders:advance"]]))
  async updateStatus(
    @Param("id", ParseUuidPipe) id: string,
    @Body() dto: UpdateReservationStatusDto,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<IStaffReservation>> {
    const reservation = await this.updateReservationStatusUsecase.execute(id, dto, authEntity);
    return buildHttpResponse(reservation, RESERVATION_SUCCESS_MESSAGES.RESERVATION_STATUS_UPDATED);
  }
}
