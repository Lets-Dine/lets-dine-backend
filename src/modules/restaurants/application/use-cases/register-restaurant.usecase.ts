import { Injectable } from "@nestjs/common";
import { StaffRole } from "@prisma/client";
import { ConflictException } from "../../../../common/exceptions";
import { SubscriptionService } from "../../../billing/application/subscription.service";
import { BranchRepository } from "../../../branches/domain/repositories/branch.repository";
import { DefaultMoneyAccountsService } from "../../../money-accounts/application/default-money-accounts.service";
import { IStaffMember } from "../../../users/domain/interfaces/restaurant-member.interface";
import { RestaurantMemberRepository } from "../../../users/domain/repositories/restaurant-member.repository";
import { UserRepository } from "../../../users/domain/repositories/user.repository";
import { emailKey } from "../../../users/domain/utils/email.util";
import { hashPin } from "../../../users/domain/utils/pin.util";
import { RESTAURANT_ERROR_MESSAGES } from "../../domain/constants";
import { IRestaurant } from "../../domain/interfaces/restaurant.interface";
import { RestaurantRepository } from "../../domain/repositories/restaurant.repository";
import { RegisterRestaurantInput } from "../../interfaces/http/validations/register-restaurant.validation";

export interface IRegisteredRestaurant {
  restaurant: IRestaurant;
  owner: IStaffMember;
}

/**
 * Platform and self sign-up onboarding. The restaurant, its first OWNER account and the
 * membership joining them are created together — a restaurant nobody can sign
 * in to is not a useful half-result. Its default branch is created in the same
 * transaction, since tables, orders and payments all belong to a branch.
 */
@Injectable()
export class RegisterRestaurantUsecase {
  constructor(
    private readonly restaurantRepository: RestaurantRepository,
    private readonly userRepository: UserRepository,
    private readonly restaurantMemberRepository: RestaurantMemberRepository,
    private readonly branchRepository: BranchRepository,
    private readonly subscriptionService: SubscriptionService,
    private readonly defaultMoneyAccounts: DefaultMoneyAccountsService
  ) {}

  async execute(dto: RegisterRestaurantInput): Promise<IRegisteredRestaurant> {
    const existingRestaurant = await this.restaurantRepository.findBySlug(dto.slug);
    if (existingRestaurant) throw new ConflictException(RESTAURANT_ERROR_MESSAGES.SLUG_ALREADY_EXISTS);

    const existingUser = await this.userRepository.findByEmail(dto.owner.email);
    if (existingUser) throw new ConflictException(RESTAURANT_ERROR_MESSAGES.OWNER_EMAIL_ALREADY_EXISTS);

    const key = emailKey(dto.owner.email);
    const { phone } = dto.owner;
    const sameOwner = (await this.userRepository.findByEmailKey(key)) ?? (phone ? await this.userRepository.findByPhone(phone) : null);
    if (sameOwner) throw new ConflictException(RESTAURANT_ERROR_MESSAGES.OWNER_ALREADY_REGISTERED);

    const { owner, referralCode, claimed, ...restaurantData } = dto;
    const pinHash = await hashPin(owner.pin);
    const referredByRestaurantId = await this.resolveInviter(referralCode, dto.slug);

    return this.restaurantRepository.$transaction(async tx => {
      const restaurant = await this.restaurantRepository.create(
        { ...restaurantData, ...(claimed === false && { claimedAt: null }), ...(referredByRestaurantId && { referredByRestaurantId }) },
        { tx }
      );
      const user = await this.userRepository.create({ email: owner.email, name: owner.name, pinHash, emailKey: key, phone }, { tx });
      const member = await this.restaurantMemberRepository.create(
        { userId: user.id, restaurantId: restaurant.id, role: StaffRole.OWNER },
        { tx }
      );

      await this.branchRepository.create(
        { restaurantId: restaurant.id, name: "Main", slug: "main", timezone: restaurant.timezone, isDefault: true },
        { tx, actorId: user.id }
      );

      await this.defaultMoneyAccounts.ensureDefaults(restaurant.id, { tx });
      await this.subscriptionService.startTrial(restaurant.id, { tx });

      return { restaurant, owner: member };
    });
  }

  /** An invite code is another restaurant's slug. A missing or malformed code does not block sign-up. */
  private async resolveInviter(referralCode: string | undefined, slug: string): Promise<string | undefined> {
    const code = referralCode?.trim().toLowerCase();
    if (!code || code === slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(code)) return undefined;

    const inviter = await this.restaurantRepository.findBySlug(code);
    return inviter?.id;
  }
}
