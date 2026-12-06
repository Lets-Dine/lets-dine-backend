import { DeliveryChannel } from "@prisma/client";
import { IPaginationOptions, PaginatedResponse } from "../../../../common/interfaces";
import { PrismaTransaction } from "../../../../common/prisma";
import { IRestaurant } from "../interfaces/restaurant.interface";
import { WeeklyHours } from "../utils/opening-hours.util";

export interface IRestaurantCreate {
  name: string;
  legalName: string;
  slug: string;
  tagline?: string;
  description?: string;
  coverImageUrl?: string | null;
  logoUrl?: string | null;
  currency?: string;
  timezone?: string;
  serviceChargeRate?: number;
  taxRate?: number;
  deliveryFeeAmount?: number | null;
  deliveryEnabled?: boolean;
  pickupEnabled?: boolean;
  deliveryChannel?: DeliveryChannel;
  whatsappNumber?: string | null;
  autoConsumeStock?: boolean;
  vatPanNumber?: string | null;
  vatRegistered?: boolean;
  addressName?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  googleUrl?: string | null;
  phone?: string | null;
  instagramUrl?: string | null;
  facebookUrl?: string | null;
  tiktokUrl?: string | null;
  websiteUrl?: string | null;
  openingHours?: WeeklyHours | null;
  reservationsEnabled?: boolean;
  claimedAt?: Date | null;
  referredByRestaurantId?: string;
}

export type IRestaurantUpdate = Partial<Omit<IRestaurantCreate, "slug" | "referredByRestaurantId">> & { isActive?: boolean };

export interface RestaurantFetchOptions {
  tx?: PrismaTransaction;
}

export interface IRestaurantsFetchQuery {
  keyword?: string;
  isActive?: boolean;
}

export interface IRestaurantsFetchOptions extends IPaginationOptions {
  tx?: PrismaTransaction;
}

/** Raw counts the first-run checklist is derived from. Menu and floor rows are counted in the branch being worked in. */
export interface ISetupSignals {
  categories: number;
  dishes: number;
  tables: number;
  activeMembers: number;
  orders: number;
}

export abstract class RestaurantRepository {
  abstract $transaction<T>(fn: (tx: PrismaTransaction) => Promise<T>): Promise<T>;
  abstract findById(id: string, options?: RestaurantFetchOptions): Promise<IRestaurant | null>;
  /**
   * The restaurant with this branch's fee overrides applied — every total that is computed or
   * recomputed for a branch's order or payment must use this, not `findById`, or the amounts
   * would drift from what the branch actually charges. A null override inherits the restaurant's.
   */
  abstract findByIdForBranch(id: string, branchId: string, options?: RestaurantFetchOptions): Promise<IRestaurant | null>;
  abstract findBySlug(slug: string, options?: RestaurantFetchOptions): Promise<IRestaurant | null>;
  abstract create(data: IRestaurantCreate, options?: { tx?: PrismaTransaction; actorId?: string }): Promise<IRestaurant>;
  abstract update(id: string, data: IRestaurantUpdate, options?: { tx?: PrismaTransaction; actorId?: string }): Promise<IRestaurant>;
  abstract createClaimRequest(data: { restaurantId: string; name: string; phone: string }): Promise<void>;
  abstract countSetupSignals(restaurantId: string, branchId: string): Promise<ISetupSignals>;
  abstract fetchAll(query: IRestaurantsFetchQuery, options?: IRestaurantsFetchOptions): Promise<PaginatedResponse<IRestaurant>>;
}
