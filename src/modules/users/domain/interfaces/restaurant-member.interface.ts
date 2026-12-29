import { StaffRole } from "@prisma/client";
import type { Permission } from "../../../../common/auth/permissions";

export interface IRestaurantMember {
  id: string;
  userId: string;
  restaurantId: string;
  role: StaffRole;
  isActive: boolean;
  /** Whether they get the day-close summary email (only ever sent to owners). */
  dayCloseEmail: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** A membership with the person behind it — what the staff list renders. */
export interface IStaffMember extends IRestaurantMember {
  name: string;
  email: string;
  phone: string | null;
  avatarUrl: string | null;
  /** Whether they have set the PIN they approve with. Never the PIN itself. */
  hasApprovalPin: boolean;
  /** Branches a MANAGER/STAFF member is pinned to. Empty for an OWNER, who reaches every branch. */
  branchIds: string[];
  customRoleId: string | null;
  customRoleName: string | null;
  grantedPermissions: Permission[];
  revokedPermissions: Permission[];
  lastSignInAt: Date | null;
  /** Distinct devices this login was signed in on lately; only set on the staff list. Several on one login means it is shared. */
  recentDeviceCount?: number;
  /** Staff list only: a non-owner login signed in on enough devices lately that a team is probably sharing it. */
  likelyShared?: boolean;
  /** Resolved list (custom role + overrides); undefined means the base role's. */
  permissions?: Permission[];
}
