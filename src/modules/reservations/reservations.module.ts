import { Module } from "@nestjs/common";
import { ThrottlerModule } from "@nestjs/throttler";
import { AuditLogsModule } from "../audit-logs/audit-logs.module";
import { RestaurantsModule } from "../restaurants/restaurants.module";
import { CancelPublicReservationUsecase } from "./application/use-cases/cancel-public-reservation.usecase";
import { CreateReservationUsecase } from "./application/use-cases/create-reservation.usecase";
import { FetchPublicReservationUsecase } from "./application/use-cases/fetch-public-reservation.usecase";
import { FetchReservationsUsecase } from "./application/use-cases/fetch-reservations.usecase";
import { UpdateReservationStatusUsecase } from "./application/use-cases/update-reservation-status.usecase";
import { ReservationRepository } from "./domain/repositories/reservation.repository";
import ReservationRepositoryImpl from "./infrastructure/repositories/reservation.repository.impl";
import { PublicReservationController } from "./interfaces/http/public-reservation.controller";
import { PublicReservationLookupController } from "./interfaces/http/public-reservation-lookup.controller";
import { RestaurantReservationController } from "./interfaces/http/restaurant-reservation.controller";

@Module({
  imports: [RestaurantsModule, AuditLogsModule, ThrottlerModule.forRoot([{ ttl: 60_000, limit: 10 }])],
  controllers: [PublicReservationController, PublicReservationLookupController, RestaurantReservationController],
  providers: [
    CreateReservationUsecase,
    FetchPublicReservationUsecase,
    CancelPublicReservationUsecase,
    FetchReservationsUsecase,
    UpdateReservationStatusUsecase,
    ReservationRepositoryImpl,
    { provide: ReservationRepository, useExisting: ReservationRepositoryImpl },
  ],
})
export class ReservationsModule {}
