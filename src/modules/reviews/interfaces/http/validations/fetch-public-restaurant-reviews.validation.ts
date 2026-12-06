import { z } from "zod";

export const fetchPublicRestaurantReviewsSchema = z.object({
  limit: z.coerce.number().int().min(1).max(20).default(6),
});

export type FetchPublicRestaurantReviewsQuery = z.infer<typeof fetchPublicRestaurantReviewsSchema>;
