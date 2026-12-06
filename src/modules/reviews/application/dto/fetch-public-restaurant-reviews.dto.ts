import { createZodDto } from "nestjs-zod";
import { fetchPublicRestaurantReviewsSchema } from "../../interfaces/http/validations/fetch-public-restaurant-reviews.validation";

export class FetchPublicRestaurantReviewsDto extends createZodDto(fetchPublicRestaurantReviewsSchema) {}
