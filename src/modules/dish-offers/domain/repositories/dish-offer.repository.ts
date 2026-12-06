import { DishOffer } from "@prisma/client";
import { PrismaTransaction } from "../../../../common/prisma";

export interface IDishOfferInput {
  name: string;
  dishId: string | null;
  categoryId: string | null;
  percentOff: number;
  days: number[];
  startMinute: number;
  endMinute: number;
  startsOn: Date | null;
  endsOn: Date | null;
  isActive: boolean;
}

export abstract class DishOfferRepository {
  /** Every offer at the branch, paused ones too — the manager's list. */
  abstract findByBranch(branchId: string, options?: { tx?: PrismaTransaction }): Promise<DishOffer[]>;
  /** Switched-on offers only; the schedule is checked by `applyOffers`, not here. */
  abstract findActiveByBranch(branchId: string, options?: { tx?: PrismaTransaction }): Promise<DishOffer[]>;
  abstract findById(id: string): Promise<DishOffer | null>;
  abstract create(restaurantId: string, branchId: string, data: IDishOfferInput): Promise<DishOffer>;
  abstract update(id: string, data: Partial<IDishOfferInput>): Promise<DishOffer>;
  abstract delete(id: string): Promise<void>;
}
