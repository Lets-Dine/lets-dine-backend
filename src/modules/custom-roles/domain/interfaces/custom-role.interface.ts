import type { Permission } from "../../../../common/auth/permissions";

export interface ICustomRole {
  id: string;
  restaurantId: string;
  name: string;
  permissions: Permission[];
  /** How many members currently hold this role. */
  memberCount: number;
  createdAt: Date;
  updatedAt: Date;
}
