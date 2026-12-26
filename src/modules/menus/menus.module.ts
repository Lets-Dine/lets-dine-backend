import { Module } from "@nestjs/common";
import { ThrottlerModule } from "@nestjs/throttler";
import { AddOnsModule } from "../add-ons/add-ons.module";
import { BranchesModule } from "../branches/branches.module";
import { DishOffersModule } from "../dish-offers/dish-offers.module";
import { DishesModule } from "../dishes/dishes.module";
import { DishVariantsModule } from "../dish-variants/dish-variants.module";
import { MenuCategoriesModule } from "../menu-categories/menu-categories.module";
import { RestaurantsModule } from "../restaurants/restaurants.module";
import { FetchMenuHighlightsUsecase } from "./application/use-cases/fetch-menu-highlights.usecase";
import { FetchMenuPairingsUsecase } from "./application/use-cases/fetch-menu-pairings.usecase";
import { FetchMenuUsecase } from "./application/use-cases/fetch-menu.usecase";
import { RestaurantRatingRepository } from "./domain/repositories/restaurant-rating.repository";
import RestaurantRatingRepositoryImpl from "./infrastructure/repositories/restaurant-rating.repository.impl";
import { RestaurantMenuController } from "./interfaces/http/restaurant-menu.controller";
import { PublicMenuController } from "./interfaces/http/public-menu.controller";

@Module({
  imports: [
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 60 }]),
    BranchesModule,
    RestaurantsModule,
    MenuCategoriesModule,
    DishesModule,
    AddOnsModule,
    DishVariantsModule,
    DishOffersModule,
  ],
  controllers: [PublicMenuController, RestaurantMenuController],
  providers: [
    FetchMenuUsecase,
    FetchMenuHighlightsUsecase,
    FetchMenuPairingsUsecase,
    RestaurantRatingRepositoryImpl,
    { provide: RestaurantRatingRepository, useExisting: RestaurantRatingRepositoryImpl },
  ],
  exports: [{ provide: RestaurantRatingRepository, useExisting: RestaurantRatingRepositoryImpl }],
})
export class MenusModule {}
