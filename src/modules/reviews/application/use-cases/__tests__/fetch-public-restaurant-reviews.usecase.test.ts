import { Test } from "@nestjs/testing";
import { NotFoundException } from "../../../../../common/exceptions";
import { IRestaurant } from "../../../../restaurants/domain/interfaces/restaurant.interface";
import { RestaurantRepository } from "../../../../restaurants/domain/repositories/restaurant.repository";
import { IDishReview } from "../../../domain/interfaces/dish-review.interface";
import { DishReviewRepository } from "../../../domain/repositories/dish-review.repository";
import { FetchPublicRestaurantReviewsUsecase } from "../fetch-public-restaurant-reviews.usecase";

function buildRestaurant(overrides: Partial<IRestaurant> = {}): IRestaurant {
  return { id: "restaurant-1", isActive: true, ...overrides } as IRestaurant;
}

function buildReview(overrides: Partial<IDishReview> = {}): IDishReview {
  return {
    id: "review-1",
    restaurantId: "restaurant-1",
    dishId: "dish-1",
    dishName: "Paneer Tikka",
    orderId: "order-1",
    sessionId: "session-1",
    overall: 5,
    taste: 5,
    portion: 4,
    value: 4,
    wouldOrderAgain: true,
    comment: "Lovely",
    isHidden: false,
    tags: ["smoky"],
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
    verified: true,
    ...overrides,
  };
}

describe("FetchPublicRestaurantReviewsUsecase", () => {
  let usecase: FetchPublicRestaurantReviewsUsecase;
  let restaurantRepo: jest.Mocked<RestaurantRepository>;
  let reviewRepo: jest.Mocked<DishReviewRepository>;

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      providers: [
        FetchPublicRestaurantReviewsUsecase,
        { provide: RestaurantRepository, useValue: { findBySlug: jest.fn() } },
        { provide: DishReviewRepository, useValue: { fetchAll: jest.fn() } },
      ],
    }).compile();
    usecase = module.get(FetchPublicRestaurantReviewsUsecase);
    restaurantRepo = module.get(RestaurantRepository);
    reviewRepo = module.get(DishReviewRepository);
    reviewRepo.fetchAll.mockResolvedValue({ rows: [], count: 0 });
  });

  it("404s on an unknown slug without touching reviews", async () => {
    restaurantRepo.findBySlug.mockResolvedValue(null);
    await expect(usecase.execute("nope", { limit: 6 })).rejects.toBeInstanceOf(NotFoundException);
    expect(reviewRepo.fetchAll).not.toHaveBeenCalled();
  });

  it("404s on an inactive restaurant", async () => {
    restaurantRepo.findBySlug.mockResolvedValue(buildRestaurant({ isActive: false }));
    await expect(usecase.execute("closed", { limit: 6 })).rejects.toBeInstanceOf(NotFoundException);
    expect(reviewRepo.fetchAll).not.toHaveBeenCalled();
  });

  it("asks only for visible, commented reviews of that restaurant, capped at the limit", async () => {
    restaurantRepo.findBySlug.mockResolvedValue(buildRestaurant());
    await usecase.execute("tasty", { limit: 3 });
    expect(reviewRepo.fetchAll).toHaveBeenCalledWith(
      { restaurantId: "restaurant-1", onlyWithComment: true, isHidden: false },
      { limit: 3 }
    );
  });

  it("strips internal fields and keeps the public shape", async () => {
    restaurantRepo.findBySlug.mockResolvedValue(buildRestaurant());
    reviewRepo.fetchAll.mockResolvedValue({ rows: [buildReview()], count: 1 });

    const result = await usecase.execute("tasty", { limit: 6 });

    expect(result.count).toBe(1);
    expect(result.rows).toEqual([
      {
        id: "review-1",
        dishId: "dish-1",
        dishName: "Paneer Tikka",
        overall: 5,
        taste: 5,
        portion: 4,
        value: 4,
        wouldOrderAgain: true,
        comment: "Lovely",
        tags: ["smoky"],
        createdAt: new Date("2026-01-01"),
        verified: true,
      },
    ]);
    for (const hidden of ["orderId", "sessionId", "restaurantId", "isHidden", "updatedAt"]) {
      expect(result.rows[0]).not.toHaveProperty(hidden);
    }
  });
});
