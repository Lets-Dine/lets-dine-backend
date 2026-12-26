import { Controller, Get, UseGuards } from "@nestjs/common";
import { AbilityGuard, AuthGuard, AuthUser, CheckPolicies, checkPermissionRules } from "../../../../common/auth";
import { type AuthEntity, IHttpResponse } from "../../../../common/interfaces";
import { buildHttpResponse } from "../../../../common/utils";
import { FetchMenuPairingsUsecase } from "../../application/use-cases/fetch-menu-pairings.usecase";
import { MENU_SUCCESS_MESSAGES } from "../../domain/constants";

@Controller("restaurant/menu")
export class RestaurantMenuController {
  constructor(private readonly fetchMenuPairingsUsecase: FetchMenuPairingsUsecase) {}

  /** The signed-in branch's "goes with" pairs, for the waiter's order screen. */
  @Get("/pairings")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["menu:view"]]))
  async fetchPairings(@AuthUser() authEntity: AuthEntity): Promise<IHttpResponse<Record<string, string[]>>> {
    const pairings = await this.fetchMenuPairingsUsecase.forBranch(authEntity.branchId);
    return buildHttpResponse(pairings, MENU_SUCCESS_MESSAGES.MENU_PAIRINGS_FETCHED);
  }
}
