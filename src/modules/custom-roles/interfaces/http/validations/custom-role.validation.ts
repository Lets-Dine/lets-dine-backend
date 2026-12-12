import { z } from "zod";
import { ALL_PERMISSIONS, type Permission } from "../../../../../common/auth/permissions";

export const permissionSchema = z.custom<Permission>(value => ALL_PERMISSIONS.includes(value as Permission), {
  message: "Unknown permission",
});

const permissionsSchema = z
  .array(permissionSchema)
  .max(ALL_PERMISSIONS.length)
  .transform(list => [...new Set(list)]);

export const createCustomRoleSchema = z.object({
  name: z.string().trim().min(2).max(40),
  permissions: permissionsSchema,
});

export const updateCustomRoleSchema = z
  .object({ name: z.string().trim().min(2).max(40).optional(), permissions: permissionsSchema.optional() })
  .refine(value => value.name !== undefined || value.permissions !== undefined, { message: "Provide a name or permissions" });

export type CreateCustomRoleInput = z.infer<typeof createCustomRoleSchema>;
export type UpdateCustomRoleInput = z.infer<typeof updateCustomRoleSchema>;
