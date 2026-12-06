import { Module } from "@nestjs/common";
import { BranchesModule } from "../branches/branches.module";
import { BillingModule } from "../billing/billing.module";
import { DishesModule } from "../dishes/dishes.module";
import { DishOffersService } from "./application/dish-offers.service";
import { DishOfferRepository } from "./domain/repositories/dish-offer.repository";
import DishOfferRepositoryImpl from "./infrastructure/repositories/dish-offer.repository.impl";
import { DishOfferController } from "./interfaces/http/dish-offer.controller";

@Module({
  imports: [BillingModule, BranchesModule, DishesModule],
  controllers: [DishOfferController],
  providers: [DishOffersService, DishOfferRepositoryImpl, { provide: DishOfferRepository, useExisting: DishOfferRepositoryImpl }],
  exports: [DishOffersService],
})
export class DishOffersModule {}
