import { StaffRole } from "@prisma/client";
import { Permission } from "../../../../common/auth/permissions";
import { IPaginationOptions, PaginatedResponse } from "../../../../common/interfaces";
import { PrismaTransaction } from "../../../../common/prisma";
import { IStaffMember } from "../interfaces/restaurant-member.interface";

export interface IRestaurantMemberCreate {
  userId: string;
  restaurantId: string;
  role: StaffRole;
  isActive?: boolean;
  branchIds?: string[];
}

export type IRestaurantMemberUpdate = Partial<Pick<IRestaurantMemberCreate, "role" | "isActive" | "branchIds">> & {
  dayCloseEmail?: boolean;
  customRoleId?: string | null;
  grantedPermissions?: Permission[];
  revokedPermissions?: Permission[];
};

export interface IStaffMembersFetchQuery {
  restaurantId: string;
  role?: StaffRole;
  isActive?: boolean;
  dayCloseEmail?: boolean;
  keyword?: string;
}

export interface IStaffMembersFetchOptions extends IPaginationOptions {
  /** Counts each member's devices signed in since this moment into `recentDeviceCount`. */
  devicesSince?: Date;
  tx?: PrismaTransaction;
}

export interface RestaurantMemberFetchOptions {
  tx?: PrismaTransaction;
}

export abstract class RestaurantMemberRepository {
  abstract findById(id: string, options?: RestaurantMemberFetchOptions): Promise<IStaffMember | null>;
  abstract findByUserAndRestaurant(
    userId: string,
    restaurantId: string,
    options?: RestaurantMemberFetchOptions
  ): Promise<IStaffMember | null>;
  abstract findActiveByUserId(userId: string, options?: RestaurantMemberFetchOptions): Promise<IStaffMember[]>;
  /** True only when the membership AND the user behind it are both active. Runs on every authenticated request, so it reads one flag. */
  /** Null when the membership or its user is inactive; otherwise the member's resolved permission list, undefined meaning "just the base role's". */
  abstract findActiveAccess(
    id: string,
    options?: RestaurantMemberFetchOptions
  ): Promise<{ role: StaffRole; permissions?: Permission[] } | null>;
  /** Records a sign-in. Deliberately not part of `update`, which is for staff management and bumps who edited the row. */
  abstract touchLastSignIn(id: string, at: Date): Promise<void>;
  /** Upserts the (member, device) row and bumps its time, so each device is counted once however often it signs in. */
  abstract recordSignInDevice(memberId: string, deviceId: string, at: Date): Promise<void>;
  abstract countActiveByRole(restaurantId: string, role: StaffRole, options?: RestaurantMemberFetchOptions): Promise<number>;
  abstract create(data: IRestaurantMemberCreate, options?: { tx?: PrismaTransaction }): Promise<IStaffMember>;
  abstract update(id: string, data: IRestaurantMemberUpdate, transaction?: PrismaTransaction): Promise<IStaffMember>;
  abstract fetchAll(query: IStaffMembersFetchQuery, options?: IStaffMembersFetchOptions): Promise<PaginatedResponse<IStaffMember>>;
}
