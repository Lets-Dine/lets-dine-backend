import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { createZodDto } from "nestjs-zod";
import { AbilityGuard, AuthGuard, AuthUser, CheckPolicies, checkPermissionRules } from "../../../../common/auth";
import { type AuthEntity, IHttpResponse } from "../../../../common/interfaces";
import { ParseUuidPipe } from "../../../../common/pipes";
import { buildHttpResponse } from "../../../../common/utils";
import { SubscriptionActiveGuard } from "../../../billing/interfaces/http/guards/subscription-active.guard";
import { DishOffersService } from "../../application/dish-offers.service";
import { createOfferSchema, updateOfferSchema } from "./offer.validation";

class CreateOfferDto extends createZodDto(createOfferSchema) {}
class UpdateOfferDto extends createZodDto(updateOfferSchema) {}

@Controller("restaurant/offers")
@UseGuards(AuthGuard, AbilityGuard, SubscriptionActiveGuard)
export class DishOfferController {
  constructor(private readonly offers: DishOffersService) {}

  @Get()
  @CheckPolicies(checkPermissionRules([["menu:view"]]))
  async list(@AuthUser() authEntity: AuthEntity) {
    return buildHttpResponse(await this.offers.list(authEntity), { key: "DISH_OFFERS_FETCHED", message: "Offers fetched successfully" });
  }

  /** Open to every signed-in member: the till prices what it sells by it, whatever the role. */
  @Get("live")
  async live(@AuthUser() authEntity: AuthEntity) {
    return buildHttpResponse(await this.offers.live(authEntity.branchId), {
      key: "DISH_OFFERS_LIVE",
      message: "Running offers fetched successfully",
    });
  }

  @Post()
  @CheckPolicies(checkPermissionRules([["menu:edit"]]))
  async create(@Body() dto: CreateOfferDto, @AuthUser() authEntity: AuthEntity) {
    return buildHttpResponse(await this.offers.create(dto, authEntity), {
      key: "DISH_OFFER_CREATED",
      message: "Offer created successfully",
    });
  }

  @Patch(":id")
  @CheckPolicies(checkPermissionRules([["menu:edit"]]))
  async update(@Param("id", ParseUuidPipe) id: string, @Body() dto: UpdateOfferDto, @AuthUser() authEntity: AuthEntity) {
    return buildHttpResponse(await this.offers.update(id, dto, authEntity), {
      key: "DISH_OFFER_UPDATED",
      message: "Offer updated successfully",
    });
  }

  @Delete(":id")
  @CheckPolicies(checkPermissionRules([["menu:edit"]]))
  async remove(@Param("id", ParseUuidPipe) id: string, @AuthUser() authEntity: AuthEntity): Promise<IHttpResponse<null>> {
    await this.offers.remove(id, authEntity);
    return buildHttpResponse(null, { key: "DISH_OFFER_DELETED", message: "Offer deleted successfully" });
  }
}
