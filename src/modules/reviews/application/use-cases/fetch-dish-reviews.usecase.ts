import { Injectable } from "@nestjs/common";
import { PaginatedResponse } from "../../../../common/interfaces";
import { IPublicDishReview } from "../../domain/interfaces/dish-review.interface";
import { DishReviewRepository } from "../../domain/repositories/dish-review.repository";
import { FetchDishReviewsQuery } from "../../interfaces/http/validations/fetch-dish-reviews.validation";

/** §8 — the reviews under a dish, public and always purchase-verified. */
@Injectable()
export class FetchDishReviewsUsecase {
  constructor(private readonly dishReviewRepository: DishReviewRepository) {}

  async execute(dishId: string, query: FetchDishReviewsQuery): Promise<PaginatedResponse<IPublicDishReview>> {
    const { minRating, maxRating, onlyWithComment, ...pagination } = query;

    const { rows, count } = await this.dishReviewRepository.fetchAll({ dishId, minRating, maxRating, onlyWithComment }, pagination);

    // Public: a diner's order and session ids stay server-side.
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
        verified: true as const,
      })),
      count,
    };
  }
}
