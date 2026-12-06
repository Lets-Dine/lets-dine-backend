import { DishDietaryType, DishKind, KitchenStation } from "@prisma/client";

/** One bundled dish of a combo, with what the diner menu and the kitchen need to know about it. */
export interface IComboComponent {
  /** Parts with the same slot are alternatives; the diner picks one. */
  slot: number;
  dishId: string;
  name: string;
  quantity: number;
  station: KitchenStation;
  /** The chosen variant, when the dish has any. */
  variantId: string | null;
  variantName: string | null;
  addOnIds: string[];
  addOnNames: string[];
  /** What one of this part costs on the menu — the chosen variant's price (or the dish's) plus its add-ons: what a "sum of parts" suggestion adds up. */
  price: number;
  /** False while the component is unavailable or archived — the combo can't be sold then. */
  isAvailable: boolean;
  isArchived: boolean;
}

export interface IDish {
  id: string;
  restaurantId: string;
  /** The branch whose menu this dish is on. */
  branchId: string;
  categoryId: string;
  name: string;
  slug: string;
  description: string;
  imageUrl: string | null;
  /** Integer minor units (paisa) — §34, never a float. */
  price: number;
  kind: DishKind;
  /** Only on a COMBO that was loaded with its parts. */
  components?: IComboComponent[];
  isAvailable: boolean;
  /** Which pass cooks it — decides the kitchen or bar ticket. */
  station: KitchenStation;
  /** Null = inherit from the branch, then the restaurant. */
  autoConsumeStock: boolean | null;
  isArchived: boolean;
  isFeatured: boolean;
  sortOrder: number;
  spiceLevel: number;
  dietaryType: DishDietaryType;
  createdAt: Date;
  updatedAt: Date;
}
