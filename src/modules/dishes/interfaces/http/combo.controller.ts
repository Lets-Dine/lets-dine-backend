import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { AbilityGuard, AuthGuard, AuthUser, CheckPolicies, checkPermissionRules } from "../../../../common/auth";
import { type AuthEntity, IHttpResponse } from "../../../../common/interfaces";
import { ParseUuidPipe } from "../../../../common/pipes";
import { buildHttpResponse } from "../../../../common/utils";
import { SubscriptionActiveGuard } from "../../../billing/interfaces/http/guards/subscription-active.guard";
import { CreateComboDto, UpdateComboDto } from "../../application/dto/combo.dto";
import { ComboUsecase } from "../../application/use-cases/combo.usecase";
import { DISH_SUCCESS_MESSAGES } from "../../domain/constants";
import { IDishWithStats } from "../../domain/interfaces/dish-with-stats.interface";

/** Combo offers — archive and restore go through `restaurant/dishes/:id/archive|restore`, a combo being a dish. */
@Controller("restaurant/combos")
export class ComboController {
  constructor(private readonly comboUsecase: ComboUsecase) {}

  @Post()
  @UseGuards(AuthGuard, AbilityGuard, SubscriptionActiveGuard)
  @CheckPolicies(checkPermissionRules([["menu:edit"]]))
  async create(@Body() dto: CreateComboDto, @AuthUser() authEntity: AuthEntity): Promise<IHttpResponse<IDishWithStats>> {
    return buildHttpResponse(await this.comboUsecase.create(dto, authEntity), DISH_SUCCESS_MESSAGES.COMBO_CREATED);
  }

  @Get()
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["menu:view"]]))
  async fetchAll(
    @Query("isArchived") isArchived: string | undefined,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<IDishWithStats[]>> {
    const archived = isArchived === undefined ? undefined : isArchived === "true";
    return buildHttpResponse(await this.comboUsecase.fetchAll(authEntity, archived), DISH_SUCCESS_MESSAGES.COMBOS_FETCHED);
  }

  @Get("/:id")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["menu:view"]]))
  async fetchById(@Param("id", ParseUuidPipe) id: string, @AuthUser() authEntity: AuthEntity): Promise<IHttpResponse<IDishWithStats>> {
    return buildHttpResponse(await this.comboUsecase.fetchById(id, authEntity), DISH_SUCCESS_MESSAGES.COMBOS_FETCHED);
  }

  @Patch("/:id")
  @UseGuards(AuthGuard, AbilityGuard, SubscriptionActiveGuard)
  @CheckPolicies(checkPermissionRules([["menu:edit"]]))
  async update(
    @Param("id", ParseUuidPipe) id: string,
    @Body() dto: UpdateComboDto,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<IDishWithStats>> {
    return buildHttpResponse(await this.comboUsecase.update(id, dto, authEntity), DISH_SUCCESS_MESSAGES.COMBO_UPDATED);
  }
}
