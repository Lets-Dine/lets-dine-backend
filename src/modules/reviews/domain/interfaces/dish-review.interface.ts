export interface IDishReview {
  id: string;
  restaurantId: string;
  dishId: string;
  orderId: string;
  sessionId: string;
  overall: number;
  taste: number;
  portion: number;
  value: number;
  wouldOrderAgain: boolean;
  comment: string;
  isHidden: boolean;
  /** §9 — from the fixed vocabulary, so they stay countable. */
  tags: string[];
  /** Joined from the dish, so lists can show what was rated without a second lookup. */
  dishName: string;
  createdAt: Date;
  updatedAt: Date;
  /** Every review here is tied to a completed order — §10 leaves no other path. */
  verified: true;
}

/** The public-facing shape of a review: no order, session, branch or moderation fields. */
export type IPublicDishReview = Pick<
  IDishReview,
  | "id"
  | "dishId"
  | "dishName"
  | "overall"
  | "taste"
  | "portion"
  | "value"
  | "wouldOrderAgain"
  | "comment"
  | "tags"
  | "createdAt"
  | "verified"
>;
