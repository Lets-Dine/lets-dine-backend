import { StaffRole } from "@prisma/client";

/**
 * §50 — the same three roles and the same permission strings the dashboard's
 * `can()` uses. The UI hides a control as a courtesy; this is the rule.
 */
export type Permission =
  | "orders:view"
  | "orders:advance"
  | "orders:cancel"
  | "menu:view"
  | "menu:edit"
  | "menu:price"
  | "tables:view"
  | "tables:edit"
  | "reviews:view"
  | "analytics:view"
  | "settings:view"
  | "settings:edit"
  | "audit:view"
  | "payments:view"
  | "customers:view"
  | "customers:edit"
  | "payments:discount"
  | "payments:split"
  | "ledger:view"
  | "ledger:manage"
  | "ledger:reopen"
  | "inventory:view"
  | "inventory:manage"
  | "billing:view"
  | "billing:manage";

const STAFF: Permission[] = ["orders:view", "orders:advance", "menu:view", "payments:view", "customers:view"];

const MANAGER: Permission[] = [
  ...STAFF,
  "orders:cancel",
  "menu:edit",
  "menu:price",
  "tables:view",
  "tables:edit",
  "reviews:view",
  "analytics:view",
  "settings:view",
  "audit:view",
  "payments:discount",
  "payments:split",
  "customers:edit",
  // Expenses and cash-up: the money side of the shift. A manager keeps the books, staff only ring up bills.
  "ledger:view",
  "ledger:manage",
  // Stock is bought and counted by whoever keeps the books, so it follows the ledger: a manager.
  "inventory:view",
  "inventory:manage",
  // Status and usage, so a manager knows what the restaurant is on and when it needs attention. No money.
  "billing:view",
];

export const ROLE_GRANTS: Record<StaffRole, Permission[]> = {
  STAFF,
  MANAGER,
  // Prices, invoices and changing plan are the owner's: it is the owner who commits the restaurant to a plan.
  // Taking a close back undoes a manager's count, so it is the owner's call.
  OWNER: [...MANAGER, "settings:edit", "billing:manage", "ledger:reopen"],
};

/** A bare base role, or a role plus the member's resolved permission list (custom role + overrides). */
export type PermissionSubject = StaffRole | { role: StaffRole; permissions?: Permission[] };

/** Role list plus grants minus revokes; revoke wins. */
export function effectivePermissions(base: Permission[], granted: Permission[] = [], revoked: Permission[] = []): Permission[] {
  return [...new Set([...base, ...granted])].filter(permission => !revoked.includes(permission));
}

/** What a member holds beyond their base role, or undefined when nothing is customised (and always for an OWNER). */
export function resolveMemberPermissions(member: {
  role: StaffRole;
  customRole?: { permissions: string[] } | null;
  grantedPermissions: string[];
  revokedPermissions: string[];
}): Permission[] | undefined {
  if (member.role === "OWNER") return undefined;
  if (!member.customRole && !member.grantedPermissions.length && !member.revokedPermissions.length) return undefined;
  const base = (member.customRole?.permissions ?? ROLE_GRANTS[member.role]) as Permission[];
  return effectivePermissions(base, member.grantedPermissions as Permission[], member.revokedPermissions as Permission[]);
}

export function can(subject: PermissionSubject, permission: Permission): boolean {
  const { role, permissions } = typeof subject === "string" ? { role: subject, permissions: undefined } : subject;
  // An OWNER is never narrowed by a custom role or override, so a restaurant cannot lock its own owner out.
  if (role === "OWNER") return ROLE_GRANTS.OWNER.includes(permission);
  return (permissions ?? ROLE_GRANTS[role]).includes(permission);
}

/** Every permission string; the owner holds them all, so its list is the catalogue. */
export const ALL_PERMISSIONS: Permission[] = ROLE_GRANTS.OWNER;

/** The wanted permissions this actor does not hold themselves. Non-empty means they would be handing out what they cannot use. */
export function permissionsBeyond(actor: PermissionSubject, wanted: Permission[]): Permission[] {
  return wanted.filter(permission => !can(actor, permission));
}
