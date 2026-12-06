import { DishDietaryType, DishKind, KitchenStation } from "@prisma/client";
import { IPaginationOptions, PaginatedResponse } from "../../../../common/interfaces";
import { PrismaTransaction } from "../../../../common/prisma";
import { IComboComponent, IDish } from "../interfaces/dish.interface";
import { DishOptions } from "../utils/combo.util";
import { IDishWithStats } from "../interfaces/dish-with-stats.interface";

export interface IDishCreate {
  restaurantId: string;
  branchId: string;
  categoryId: string;
  name: string;
  slug: string;
  description?: string;
  imageUrl?: string | null;
  price: number;
  kind?: DishKind;
  isAvailable?: boolean;
  autoConsumeStock?: boolean | null;
  isFeatured?: boolean;
  sortOrder?: number;
  spiceLevel?: number;
  dietaryType?: DishDietaryType;
  station?: KitchenStation;
}

export type IDishUpdate = Partial<Omit<IDishCreate, "restaurantId" | "branchId">> & { isArchived?: boolean };

export interface DishFetchOptions {
  tx?: PrismaTransaction;
}

export interface IDishesFetchQuery {
  restaurantId?: string;
  /** Only this branch's menu. */
  branchId?: string;
  categoryId?: string;
  keyword?: string;
  isAvailable?: boolean;
  isArchived?: boolean;
  isFeatured?: boolean;
  kind?: DishKind;
  ids?: string[];
}

export interface IDishesFetchOptions extends IPaginationOptions {
  tx?: PrismaTransaction;
}

export interface IDishesWithStatsOptions {
  tx?: PrismaTransaction;
  /** Length of each ordering window, in days. Mirrors DishStatsRepository's §12 windows. */
  windowDays?: number;
}

export abstract class DishRepository {
  abstract $transaction<T>(fn: (tx: PrismaTransaction) => Promise<T>): Promise<T>;
  abstract findById(id: string, options?: DishFetchOptions): Promise<IDish | null>;
  abstract findBySlug(branchId: string, slug: string, options?: DishFetchOptions): Promise<IDish | null>;
  abstract findManyByIds(ids: string[], options?: DishFetchOptions): Promise<IDish[]>;
  abstract create(data: IDishCreate, options?: { tx?: PrismaTransaction; actorId?: string }): Promise<IDish>;
  abstract update(id: string, data: IDishUpdate, options?: { tx?: PrismaTransaction; actorId?: string }): Promise<IDish>;
  /** The parts of each combo, keyed by combo id. A dish that is no combo has no entry. */
  abstract findComponents(comboIds: string[], options?: DishFetchOptions): Promise<Map<string, IComboComponent[]>>;
  /** Replaces a combo's parts wholesale. */
  abstract setComponents(
    comboId: string,
    parts: { slot?: number; dishId: string; quantity: number; variantId?: string | null; addOnIds?: string[] }[],
    options?: { tx?: PrismaTransaction }
  ): Promise<void>;
  /** What each dish offers a combo part: its live variants and the add-ons linked to it. */
  abstract findOptionsByDish(dishIds: string[], options?: DishFetchOptions): Promise<Map<string, DishOptions>>;
  /** Live (non-archived) combos that bundle this dish. */
  abstract findCombosUsing(dishId: string, options?: DishFetchOptions): Promise<IDish[]>;
  abstract fetchAll(query: IDishesFetchQuery, options?: IDishesFetchOptions): Promise<PaginatedResponse<IDish>>;
  /**
   * Every dish of a restaurant with its §12 stats and §49 badges in one round
   * trip — dish rows plus review/order aggregates joined in SQL instead of the
   * fetch-then-fan-out-per-stat pattern `fetchAll` + `DishStatsService.attach` uses.
   */
  abstract findAllWithStats(query: IDishesFetchQuery, options?: IDishesWithStatsOptions): Promise<IDishWithStats[]>;
}
