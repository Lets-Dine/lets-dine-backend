import { StaffRole } from "@prisma/client";
import { can, effectivePermissions } from "../permissions";

describe("billing permissions", () => {
  it.each([
    ["OWNER", true, true],
    ["MANAGER", true, false],
    ["STAFF", false, false],
  ] as [StaffRole, boolean, boolean][])("should give a %s billing:view=%s and billing:manage=%s", (role, view, manage) => {
    // Act & Assert
    expect(can(role, "billing:view")).toBe(view);
    expect(can(role, "billing:manage")).toBe(manage);
  });
});

describe("per-member permissions", () => {
  it("should let a revoke beat a grant and a grant add to the base", () => {
    // Act
    const result = effectivePermissions(["orders:view"], ["menu:edit", "orders:cancel"], ["orders:cancel"]);

    // Assert
    expect(result).toEqual(["orders:view", "menu:edit"]);
  });

  it("should use the resolved list over the base role, but never narrow an OWNER", () => {
    // Act & Assert
    expect(can({ role: "STAFF", permissions: ["ledger:manage"] }, "ledger:manage")).toBe(true);
    expect(can({ role: "STAFF", permissions: ["ledger:manage"] }, "orders:view")).toBe(false);
    expect(can({ role: "OWNER", permissions: [] }, "billing:manage")).toBe(true);
  });
});
