import { SetMetadata } from "@nestjs/common";
import { StaffRole } from "@prisma/client";
import type { Permission } from "./permissions";

export const ALLOW_WHEN_SUSPENDED_KEY = "allow_when_suspended";

/**
 * Marks a route an owner can still reach after the restaurant's subscription has
 * been suspended — billing, and the profile call a dashboard needs to render at all.
 * Everything else is closed to everyone until the account is paid up.
 */
export const AllowWhenSuspended = () => SetMetadata(ALLOW_WHEN_SUSPENDED_KEY, true);

export interface IStaffAccessSubject {
  restaurantId: string;
  role: StaffRole;
}

/**
 * Whether a signed-in staff member may use the app right now, beyond what their
 * role allows. A contract rather than a billing import so `common/auth` stays free
 * of feature modules: the billing module provides the implementation, and a build
 * without it simply has no such restriction.
 */
export abstract class StaffAccessPolicy {
  /** Throws ForbiddenException when this member is locked out. `allowedWhenSuspended` is true for sign-in and for @AllowWhenSuspended routes. */
  abstract assertCanAccess(subject: IStaffAccessSubject, options?: { allowedWhenSuspended?: boolean }): Promise<void>;
}

/**
 * Whether a token's membership is still live. A token outlives the decision that ended the membership (a deactivated
 * staff member, a deleted account), so AuthGuard asks this on every request. Like StaffAccessPolicy, the users module
 * provides the implementation so `common/auth` stays free of feature imports.
 */
export abstract class StaffMembershipPolicy {
  /** Throws UnauthorizedException when the membership or the user behind it is no longer active. Returns the member's resolved permissions (undefined = the base role's), read fresh so a change applies at once. */
  abstract assertIsActiveMember(subject: { memberId: string }): Promise<{ role: StaffRole; permissions?: Permission[] }>;
}
