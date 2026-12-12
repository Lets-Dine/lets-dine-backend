import type { Permission } from "../../../../common/auth/permissions";
import { ICustomRole } from "../interfaces/custom-role.interface";

export abstract class CustomRoleRepository {
  abstract findByRestaurant(restaurantId: string): Promise<ICustomRole[]>;
  abstract findById(id: string): Promise<ICustomRole | null>;
  abstract findByName(restaurantId: string, name: string): Promise<ICustomRole | null>;
  abstract create(data: { restaurantId: string; name: string; permissions: Permission[] }): Promise<ICustomRole>;
  abstract update(id: string, data: { name?: string; permissions?: Permission[] }): Promise<ICustomRole>;
  /** Members holding it fall back to their base role (the FK is SET NULL). */
  abstract delete(id: string): Promise<void>;
}
