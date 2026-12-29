import { Injectable } from "@nestjs/common";
import { StaffRole } from "@prisma/client";
import { AuthEntity, PaginatedResponse } from "../../../../common/interfaces";
import { IStaffMember } from "../../domain/interfaces/restaurant-member.interface";
import { RestaurantMemberRepository } from "../../domain/repositories/restaurant-member.repository";
import { FetchStaffMembersQuery } from "../../interfaces/http/validations/fetch-staff-members.validation";

/** A sign-in token lives 7 days, so a week of sign-ins is roughly the devices a login can be open on right now. */
const SHARED_LOGIN_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
/** One person has a phone and maybe a till; three or more devices on one login is a team sharing it. */
export const SHARED_LOGIN_DEVICE_THRESHOLD = 3;
/** An owner also has a laptop and a tablet, so they get more room — but the owner's login is the one a team most often shares. */
export const OWNER_SHARED_LOGIN_DEVICE_THRESHOLD = 5;

@Injectable()
export class FetchAllStaffMembersUsecase {
  constructor(private readonly restaurantMemberRepository: RestaurantMemberRepository) {}

  async execute(query: FetchStaffMembersQuery, authEntity: AuthEntity): Promise<PaginatedResponse<IStaffMember>> {
    const { keyword, role, isActive, ...pagination } = query;

    // ponytail: counts devices signed in during the week, not devices in use at once; a throttled per-request
    // last-seen on the session is the upgrade if "right now" ever matters.
    const page = await this.restaurantMemberRepository.fetchAll(
      { restaurantId: authEntity.restaurantId, keyword, role, isActive },
      { ...pagination, devicesSince: new Date(Date.now() - SHARED_LOGIN_WINDOW_MS) }
    );

    return {
      ...page,
      rows: page.rows.map(member => ({
        ...member,
        likelyShared:
          member.isActive &&
          (member.recentDeviceCount ?? 0) >=
            (member.role === StaffRole.OWNER ? OWNER_SHARED_LOGIN_DEVICE_THRESHOLD : SHARED_LOGIN_DEVICE_THRESHOLD),
      })),
    };
  }
}
