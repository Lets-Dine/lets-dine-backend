import { Injectable } from "@nestjs/common";
import { NotFoundException } from "../../../../common/exceptions";
import { PaginatedResponse } from "../../../../common/interfaces";
import { RESTAURANT_ERROR_MESSAGES } from "../../../restaurants/domain/constants";
import { RestaurantRepository } from "../../../restaurants/domain/repositories/restaurant.repository";
import { IPublicDishReview } from "../../domain/interfaces/dish-review.interface";
import { DishReviewRepository } from "../../domain/repositories/dish-review.repository";
import { FetchPublicRestaurantReviewsQuery } from "../../interfaces/http/validations/fetch-public-restaurant-reviews.validation";

/** Diner-facing: the latest written reviews of a restaurant, newest first. Hidden reviews never leave here. */
@Injectable()
export class FetchPublicRestaurantReviewsUsecase {
  constructor(
    private readonly restaurantRepository: RestaurantRepository,
    private readonly dishReviewRepository: DishReviewRepository
  ) {}

  async execute(slug: string, query: FetchPublicRestaurantReviewsQuery): Promise<PaginatedResponse<IPublicDishReview>> {
    const restaurant = await this.restaurantRepository.findBySlug(slug);
    if (!restaurant || !restaurant.isActive) throw new NotFoundException(RESTAURANT_ERROR_MESSAGES.NOT_FOUND);

    const { rows, count } = await this.dishReviewRepository.fetchAll(
      { restaurantId: restaurant.id, onlyWithComment: true, isHidden: false },
      { limit: query.limit }
    );

    return {
      rows: rows.map(({ id, dishId, dishName, overall, taste, portion, value, wouldOrderAgain, comment, tags, createdAt }) => ({
        id,
        dishId,
        dishName,
        overall,
        taste,
        portion,
        value,
        wouldOrderAgain,
        comment,
        tags,
        createdAt,
        verified: true,
      })),
      count,
    };
  }
}
