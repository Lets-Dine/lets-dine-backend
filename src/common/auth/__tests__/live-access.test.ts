import { StaffRole } from "@prisma/client";
import { UnauthorizedException } from "../../exceptions";
import { buildAuthEntity } from "../../testing";
import { applyLiveAccess } from "../live-access";
import { StaffMembershipPolicy } from "../staff-access.policy";

const policy = (access: { role: StaffRole; permissions?: any[] }) =>
  ({ assertIsActiveMember: jest.fn().mockResolvedValue(access) }) as unknown as StaffMembershipPolicy;

describe("applyLiveAccess", () => {
  it("should take permissions from the database, never from the token", async () => {
    // Arrange
    const entity = buildAuthEntity({ role: StaffRole.MANAGER, permissions: ["billing:manage"] });

    // Act
    await applyLiveAccess(entity, policy({ role: StaffRole.MANAGER, permissions: ["menu:view"] }));

    // Assert
    expect(entity.permissions).toEqual(["menu:view"]);
  });

  it("should clear a token's permissions when the member has no customisation", async () => {
    // Arrange
    const entity = buildAuthEntity({ role: StaffRole.MANAGER, permissions: ["billing:manage"] });

    // Act
    await applyLiveAccess(entity, policy({ role: StaffRole.MANAGER }));

    // Assert
    expect(entity.permissions).toBeUndefined();
  });

  it("should end a token whose role no longer matches the database", async () => {
    // Arrange
    const entity = buildAuthEntity({ role: StaffRole.OWNER });

    // Act & Assert
    await expect(applyLiveAccess(entity, policy({ role: StaffRole.MANAGER }))).rejects.toThrow(UnauthorizedException);
  });
});
