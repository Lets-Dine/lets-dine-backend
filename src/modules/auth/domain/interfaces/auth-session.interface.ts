import { StaffRole } from "@prisma/client";
import type { Permission } from "../../../../common/auth/permissions";

export interface IAuthMembership {
  memberId: string;
  restaurantId: string;
  role: StaffRole;
}

export interface IAuthBranch {
  id: string;
  name: string;
  slug: string;
  isDefault: boolean;
}

export interface IAuthProfile {
  id: string;
  name: string;
  email: string;
  /** Only the profile read (`GET /auth/me`) fills this; sign-in leaves it off. */
  phone?: string | null;
  avatarUrl?: string | null;
  /** Only the profile read fills this: whether a manager or owner has set the PIN they approve with. */
  hasApprovalPin?: boolean;
  /** Only the profile read fills this: whether this member gets the day-close summary email. */
  dayCloseEmail?: boolean;
  memberId: string;
  restaurantId: string;
  role: StaffRole;
  /** Resolved permissions (custom role + overrides); absent means the base role's list. */
  permissions?: Permission[];
  /** The branch this session is working in. */
  branchId: string;
  /** Branches this person may switch to, so the dashboard can render a branch picker. */
  branches: IAuthBranch[];
  /** Every restaurant this person works at, so the dashboard can offer a switch. */
  memberships: IAuthMembership[];
}

export interface IAuthSwitch {
  accessToken: string;
  branchId: string;
  branches: IAuthBranch[];
}

export interface IAuthSession {
  accessToken: string;
  profile: IAuthProfile;
}
