import { Module } from "@nestjs/common";
import { AuditLogsModule } from "../audit-logs/audit-logs.module";
import { BranchesModule } from "../branches/branches.module";
import { MoneyAccountsModule } from "../money-accounts/money-accounts.module";
import { UsersModule } from "../users/users.module";
import { FetchAllRestaurantsUsecase } from "./application/use-cases/fetch-all-restaurants.usecase";
import { FetchOnboardingProgressUsecase } from "./application/use-cases/fetch-onboarding-progress.usecase";
import { FetchRestaurantBranchesUsecase } from "./application/use-cases/fetch-restaurant-branches.usecase";
import { FetchRestaurantBySlugUsecase } from "./application/use-cases/fetch-restaurant-by-slug.usecase";
import { FetchRestaurantProfileUsecase } from "./application/use-cases/fetch-restaurant-profile.usecase";
import { RegisterRestaurantUsecase } from "./application/use-cases/register-restaurant.usecase";
import { RequestRestaurantClaimUsecase } from "./application/use-cases/request-restaurant-claim.usecase";
import { SetRestaurantClaimedUsecase } from "./application/use-cases/set-restaurant-claimed.usecase";
import { ResetRestaurantUsecase } from "./application/use-cases/reset-restaurant.usecase";
import { UpdateRestaurantUsecase } from "./application/use-cases/update-restaurant.usecase";
import { RestaurantRepository } from "./domain/repositories/restaurant.repository";
import RestaurantRepositoryImpl from "./infrastructure/repositories/restaurant.repository.impl";
import { PlatformRestaurantController } from "./interfaces/http/platform-restaurant.controller";
import { PublicRestaurantController } from "./interfaces/http/public-restaurant.controller";
import { RestaurantController } from "./interfaces/http/restaurant.controller";
import { BillingModule } from "../billing/billing.module";

@Module({
  imports: [UsersModule, AuditLogsModule, BranchesModule, BillingModule, MoneyAccountsModule],
  controllers: [PublicRestaurantController, RestaurantController, PlatformRestaurantController],
  providers: [
    RegisterRestaurantUsecase,
    FetchRestaurantBySlugUsecase,
    FetchRestaurantBranchesUsecase,
    FetchRestaurantProfileUsecase,
    FetchOnboardingProgressUsecase,
    UpdateRestaurantUsecase,
    RequestRestaurantClaimUsecase,
    SetRestaurantClaimedUsecase,
    ResetRestaurantUsecase,
    FetchAllRestaurantsUsecase,
    RestaurantRepositoryImpl,
    { provide: RestaurantRepository, useExisting: RestaurantRepositoryImpl },
  ],
  exports: [RegisterRestaurantUsecase, { provide: RestaurantRepository, useExisting: RestaurantRepositoryImpl }],
})
export class RestaurantsModule {}
