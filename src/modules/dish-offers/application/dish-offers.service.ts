import { Injectable } from "@nestjs/common";
import { DishOffer } from "@prisma/client";
import { BadRequestException, NotFoundException } from "../../../common/exceptions";
import { AuthEntity, isInActiveBranch } from "../../../common/interfaces";
import { PrismaTransaction } from "../../../common/prisma";
import { BranchRepository } from "../../branches/domain/repositories/branch.repository";
import { DISH_ERROR_MESSAGES } from "../../dishes/domain/constants";
import { DishRepository } from "../../dishes/domain/repositories/dish.repository";
import { DishOfferRepository } from "../domain/repositories/dish-offer.repository";
import { applyOffers, nextScheduleChange, runningOffers } from "../domain/utils/offer-price.util";
import { CreateOfferInput, UpdateOfferInput } from "../interfaces/http/offer.validation";

const BRANCH_NOT_FOUND = { key: "BRANCH_NOT_FOUND", message: "Branch not found" };
const NOT_FOUND = { key: "DISH_OFFER_NOT_FOUND", message: "Offer not found" };
const BAD_WINDOW = { key: "DISH_OFFER_BAD_WINDOW", message: "The window must end after it starts" };
const BAD_DATES = { key: "DISH_OFFER_BAD_DATES", message: "The end date is before the start date" };

/** Scheduled percentage-off offers: the manager's CRUD, and the one place an order line's base price is discounted. */
@Injectable()
export class DishOffersService {
  constructor(
    private readonly offerRepository: DishOfferRepository,
    private readonly dishRepository: DishRepository,
    private readonly branchRepository: BranchRepository
  ) {}

  list(authEntity: AuthEntity): Promise<DishOffer[]> {
    return this.offerRepository.findByBranch(authEntity.branchId);
  }

  async create(dto: CreateOfferInput, authEntity: AuthEntity): Promise<DishOffer> {
    for (const dishId of new Set(dto.dishIds)) {
      const dish = await this.dishRepository.findById(dishId);
      if (!dish || !isInActiveBranch(authEntity, dish)) throw new NotFoundException(DISH_ERROR_MESSAGES.NOT_FOUND);
    }
    return this.offerRepository.create(authEntity.restaurantId, authEntity.branchId, dto);
  }

  async update(id: string, dto: UpdateOfferInput, authEntity: AuthEntity): Promise<DishOffer> {
    const existing = await this.owned(id, authEntity);
    const merged = { ...existing, ...dto };
    if (merged.startMinute >= merged.endMinute) throw new BadRequestException(BAD_WINDOW);
    if (merged.startsOn && merged.endsOn && merged.startsOn > merged.endsOn) throw new BadRequestException(BAD_DATES);
    return this.offerRepository.update(id, dto);
  }

  async remove(id: string, authEntity: AuthEntity): Promise<void> {
    await this.owned(id, authEntity);
    await this.offerRepository.delete(id);
  }

  /**
   * Prices a dish's base (dish or variant) price at `now`, on the branch's own clock (a branch can sit in another timezone
   * than its restaurant, and its opening hours already follow it). Loads the branch's offers once, so a cart of many lines
   * costs one query. Add-ons go on top of the result, undiscounted.
   */
  async pricer(branchId: string, options?: { tx?: PrismaTransaction; now?: Date }) {
    const [branch, offers] = await Promise.all([
      this.branchRepository.findById(branchId, { tx: options?.tx }),
      this.offerRepository.findActiveByBranch(branchId, { tx: options?.tx }),
    ]);
    if (!branch) throw new NotFoundException(BRANCH_NOT_FOUND);
    const timeZone = branch.timezone;
    const now = options?.now ?? new Date();
    return (price: number, dish: { id: string; categoryId: string }) => applyOffers(price, dish, offers, now, timeZone);
  }

  /**
   * The offers running at the branch right now, as bare rules, and when that set next changes. Screens that hold their own copy
   * of the menu apply these to their prices and refetch at `changeAt`.
   */
  async live(branchId: string, options?: { now?: Date }) {
    const now = options?.now ?? new Date();
    const [branch, offers] = await Promise.all([
      this.branchRepository.findById(branchId),
      this.offerRepository.findActiveByBranch(branchId),
    ]);
    if (!branch) throw new NotFoundException(BRANCH_NOT_FOUND);
    return {
      rules: runningOffers(offers, now, branch.timezone).map(({ id, name, dishIds, categoryId, percentOff, endMinute, endsOn }) => ({
        id,
        name,
        dishIds,
        categoryId,
        percentOff,
        endMinute,
        endsOn: endsOn ? endsOn.toISOString().slice(0, 10) : null,
      })),
      changeAt: nextScheduleChange(offers, now, branch.timezone),
    };
  }

  private async owned(id: string, authEntity: AuthEntity): Promise<DishOffer> {
    const offer = await this.offerRepository.findById(id);
    if (!offer || !isInActiveBranch(authEntity, offer)) throw new NotFoundException(NOT_FOUND);
    return offer;
  }
}
