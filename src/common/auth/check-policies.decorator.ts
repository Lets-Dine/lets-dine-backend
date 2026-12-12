import { SetMetadata } from "@nestjs/common";
import { can, Permission, PermissionSubject } from "./permissions";

export const CHECK_POLICIES_KEY = "check_policies";

export type PolicyHandler = (subject: PermissionSubject) => boolean;

/**
 * Outer array is OR, inner array is AND — `[["menu:edit"], ["settings:edit"]]`
 * passes for a role holding either, `[["menu:edit", "menu:price"]]` needs both.
 */
export function checkPermissionRules(rules: Permission[][]): PolicyHandler {
  return (subject: PermissionSubject) => rules.some(rule => rule.every(permission => can(subject, permission)));
}

export const CheckPolicies = (...handlers: PolicyHandler[]) => SetMetadata(CHECK_POLICIES_KEY, handlers);
