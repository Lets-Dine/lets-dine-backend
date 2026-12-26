import { Injectable } from "@nestjs/common";
import { AUTH_ERROR_MESSAGES } from "../../../../common/constants";
import { ConflictException, UnauthorizedException } from "../../../../common/exceptions";
import { AuthEntity } from "../../../../common/interfaces";
import { RestaurantMemberRepository } from "../../../users/domain/repositories/restaurant-member.repository";
import { UserRepository } from "../../../users/domain/repositories/user.repository";
import { UpdateOwnProfileInput } from "../../interfaces/http/validations/update-own-profile.validation";

/** Name, phone, photo and the day-close email preference only: the email is the sign-in identity, and role/branches are the owner's to change. */
@Injectable()
export class UpdateOwnProfileUsecase {
  constructor(
    private readonly userRepository: UserRepository,
    private readonly memberRepository: RestaurantMemberRepository
  ) {}

  async execute(
    dto: UpdateOwnProfileInput,
    authEntity: AuthEntity
  ): Promise<{ name: string; phone: string | null; avatarUrl: string | null; dayCloseEmail?: boolean }> {
    if (dto.phone) {
      const owner = await this.userRepository.findByPhone(dto.phone);
      if (owner && owner.id !== authEntity.sub) throw new ConflictException(AUTH_ERROR_MESSAGES.PHONE_TAKEN);
    }

    const existing = await this.userRepository.findById(authEntity.sub);
    if (!existing?.isActive) throw new UnauthorizedException(AUTH_ERROR_MESSAGES.ACCOUNT_INACTIVE);

    const updated = await this.userRepository.update(authEntity.sub, {
      ...(dto.name !== undefined && { name: dto.name }),
      ...(dto.phone !== undefined && { phone: dto.phone }),
      ...(dto.avatarUrl !== undefined && { avatarUrl: dto.avatarUrl }),
    });
    // The preference belongs to this membership, so it is per restaurant for someone who works at several.
    const member =
      dto.dayCloseEmail === undefined
        ? null
        : await this.memberRepository.update(authEntity.memberId, { dayCloseEmail: dto.dayCloseEmail });
    return {
      name: updated.name,
      phone: updated.phone,
      avatarUrl: updated.avatarUrl,
      ...(member && { dayCloseEmail: member.dayCloseEmail }),
    };
  }
}
