import { Injectable } from "@nestjs/common";
import { StaffRole } from "@prisma/client";
import { AUTH_ERROR_MESSAGES } from "../../../common/constants";
import { UnauthorizedException } from "../../../common/exceptions";
import { Permission, StaffMembershipPolicy } from "../../../common/auth";
import { RestaurantMemberRepository } from "../domain/repositories/restaurant-member.repository";

/** Users module's answer to "is this token's membership still live?". Asked by AuthGuard on every request. */
@Injectable()
export class ActiveMembershipPolicy extends StaffMembershipPolicy {
  constructor(private readonly restaurantMemberRepository: RestaurantMemberRepository) {
    super();
  }

  async assertIsActiveMember(subject: { memberId: string }): Promise<{ role: StaffRole; permissions?: Permission[] }> {
    const access = await this.restaurantMemberRepository.findActiveAccess(subject.memberId);
    if (!access) throw new UnauthorizedException(AUTH_ERROR_MESSAGES.ACCOUNT_INACTIVE);
    return access;
  }
}
