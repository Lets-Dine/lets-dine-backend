import { AUTH_ERROR_MESSAGES } from "../constants/auth-error-message";
import { UnauthorizedException } from "../exceptions";
import { AuthEntity } from "../interfaces/auth-entity.interface";
import { StaffMembershipPolicy } from "./staff-access.policy";

/**
 * Replaces what a token claims about a member's access with what the database says right now. A token is good for days, so
 * its `permissions` is dropped and re-read. A changed role cannot be patched in place (the token's branch scope was minted for
 * the old one, e.g. an owner's `"all"`), so it ends the token: the member signs in again.
 */
export async function applyLiveAccess(authEntity: AuthEntity, policy?: StaffMembershipPolicy): Promise<void> {
  authEntity.permissions = undefined;
  if (!policy) return;
  const access = await policy.assertIsActiveMember(authEntity);
  if (access?.role && access.role !== authEntity.role) throw new UnauthorizedException(AUTH_ERROR_MESSAGES.INVALID_TOKEN);
  authEntity.permissions = access?.permissions;
}
