import { Controller, Get, Param, Query, UseGuards } from "@nestjs/common";
import { Throttle, ThrottlerGuard } from "@nestjs/throttler";
import { IHttpResponse } from "../../../../common/interfaces";
import { buildHttpResponse } from "../../../../common/utils";
import { IDishRail } from "../../../dishes/domain/interfaces/dish-rail.interface";
import { FetchMenuDto } from "../../application/dto/fetch-menu.dto";
import { FetchMenuHighlightsDto } from "../../application/dto/fetch-menu-highlights.dto";
import { FetchMenuPairingsUsecase } from "../../application/use-cases/fetch-menu-pairings.usecase";
import { FetchMenuHighlightsUsecase } from "../../application/use-cases/fetch-menu-highlights.usecase";
import { FetchMenuUsecase } from "../../application/use-cases/fetch-menu.usecase";
import { MENU_SUCCESS_MESSAGES } from "../../domain/constants";
import { IMenu } from "../../domain/interfaces/menu.interface";

@Controller("public/restaurants")
export class PublicMenuController {
  constructor(
    private readonly fetchMenuUsecase: FetchMenuUsecase,
    private readonly fetchMenuHighlightsUsecase: FetchMenuHighlightsUsecase,
    private readonly fetchMenuPairingsUsecase: FetchMenuPairingsUsecase
  ) {}

  @Get("/:slug/menu")
  async fetchMenu(@Param("slug") slug: string, @Query() query: FetchMenuDto): Promise<IHttpResponse<IMenu>> {
    const menu = await this.fetchMenuUsecase.execute(slug, query);
    return buildHttpResponse(menu, MENU_SUCCESS_MESSAGES.MENU_FETCHED);
  }

  /** Most loved here, trending today, hidden gems, best value — §24's rails. */
  @Get("/:slug/highlights")
  async fetchHighlights(@Param("slug") slug: string, @Query() query: FetchMenuHighlightsDto): Promise<IHttpResponse<IDishRail[]>> {
    const rails = await this.fetchMenuHighlightsUsecase.execute(slug, query);
    return buildHttpResponse(rails, MENU_SUCCESS_MESSAGES.MENU_HIGHLIGHTS_FETCHED);
  }

  /** `dishId -> dishIds ordered with it most` — feeds the cart's "People also add" strip. */
  @Get("/:slug/pairings")
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async fetchPairings(
    @Param("slug") slug: string,
    @Query() query: FetchMenuHighlightsDto
  ): Promise<IHttpResponse<Record<string, string[]>>> {
    const pairings = await this.fetchMenuPairingsUsecase.execute(slug, query);
    return buildHttpResponse(pairings, MENU_SUCCESS_MESSAGES.MENU_PAIRINGS_FETCHED);
  }
}
