import { Test, TestingModule } from "@nestjs/testing";
import { AuditAction, StaffRole } from "@prisma/client";
import { EntitlementService } from "../../../../billing/application/entitlement.service";
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from "../../../../../common/exceptions";
import { buildAuthEntity } from "../../../../../common/testing";
import { AuditLogService } from "../../../../audit-logs/application/audit-log.service";
import { STAFF_MEMBER_ERROR_MESSAGES } from "../../../domain/constants";
import { IStaffMember } from "../../../domain/interfaces/restaurant-member.interface";
import { BranchRepository } from "../../../../branches/domain/repositories/branch.repository";
import { RestaurantMemberRepository } from "../../../domain/repositories/restaurant-member.repository";
import { CustomRoleRepository } from "../../../../custom-roles/domain/repositories/custom-role.repository";
import { UserRepository } from "../../../domain/repositories/user.repository";
import { PrismaTransaction } from "../../../../../common/prisma";
import { UpdateStaffMemberUsecase } from "../update-staff-member.usecase";

const authUser = buildAuthEntity();

function buildMember(overrides: Partial<IStaffMember> = {}): IStaffMember {
  return {
    id: "member-1",
    userId: "user-1",
    restaurantId: authUser.restaurantId,
    role: StaffRole.STAFF,
    isActive: true,
    dayCloseEmail: true,
    name: "Bikash Rai",
    email: "bikash@lets-dine.test",
    phone: null,
    avatarUrl: null,
    hasApprovalPin: false,
    lastSignInAt: null,
    branchIds: ["branch-a"],
    customRoleId: null,
    customRoleName: null,
    grantedPermissions: [],
    revokedPermissions: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe("UpdateStaffMemberUsecase", () => {
  let usecase: UpdateStaffMemberUsecase;
  let restaurantMemberRepository: jest.Mocked<RestaurantMemberRepository>;
  let userRepository: jest.Mocked<UserRepository>;
  let auditLogService: jest.Mocked<AuditLogService>;
  let branchRepository: jest.Mocked<BranchRepository>;
  let entitlementService: jest.Mocked<EntitlementService>;
  let customRoleRepository: jest.Mocked<CustomRoleRepository>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UpdateStaffMemberUsecase,
        {
          provide: RestaurantMemberRepository,
          useValue: { findById: jest.fn(), update: jest.fn(), countActiveByRole: jest.fn(), findActiveByUserId: jest.fn() },
        },
        {
          provide: UserRepository,
          useValue: {
            $transaction: jest.fn((fn: (tx: PrismaTransaction) => Promise<unknown>) => fn({} as PrismaTransaction)),
            update: jest.fn(),
            findByPhone: jest.fn().mockResolvedValue(null),
          },
        },
        { provide: AuditLogService, useValue: { record: jest.fn() } },
        { provide: EntitlementService, useValue: { assertCanCreate: jest.fn().mockResolvedValue(undefined) } },
        { provide: BranchRepository, useValue: { findActiveByIds: jest.fn() } },
        { provide: CustomRoleRepository, useValue: { findById: jest.fn() } },
      ],
    }).compile();

    usecase = module.get(UpdateStaffMemberUsecase);
    restaurantMemberRepository = module.get(RestaurantMemberRepository);
    userRepository = module.get(UserRepository);
    auditLogService = module.get(AuditLogService);
    branchRepository = module.get(BranchRepository);
    entitlementService = module.get(EntitlementService);
    customRoleRepository = module.get(CustomRoleRepository);
  });

  describe("execute", () => {
    it("should hold reactivating a deactivated member to the plan's seat limit", async () => {
      // Arrange
      const member = buildMember({ isActive: false });
      restaurantMemberRepository.findById.mockResolvedValue(member);
      entitlementService.assertCanCreate.mockRejectedValue(new ForbiddenException({ key: "PLAN_LIMIT_REACHED", message: "full" }));

      // Act & Assert
      await expect(usecase.execute(member.id, { isActive: true }, authUser)).rejects.toBeInstanceOf(ForbiddenException);
      expect(entitlementService.assertCanCreate).toHaveBeenCalledWith("seat", authUser.restaurantId);
      expect(restaurantMemberRepository.update).not.toHaveBeenCalled();
    });

    it("should not count an edit to an already-active member against the seat limit", async () => {
      // Arrange
      const member = buildMember();
      restaurantMemberRepository.findById.mockResolvedValue(member);
      restaurantMemberRepository.update.mockResolvedValue(member);

      // Act
      await usecase.execute(member.id, { isActive: true }, authUser);

      // Assert
      expect(entitlementService.assertCanCreate).not.toHaveBeenCalled();
    });

    it("should always let somebody be deactivated, even when the plan is restricted", async () => {
      // Arrange
      const member = buildMember();
      restaurantMemberRepository.findById.mockResolvedValue(member);
      restaurantMemberRepository.update.mockResolvedValue(buildMember({ isActive: false }));

      // Act
      await usecase.execute(member.id, { isActive: false }, authUser);

      // Assert
      expect(entitlementService.assertCanCreate).not.toHaveBeenCalled();
    });

    it("should replace branch assignments after validating them against the restaurant", async () => {
      // Arrange
      const member = buildMember();
      restaurantMemberRepository.findById.mockResolvedValue(member);
      restaurantMemberRepository.update.mockResolvedValue(member);
      branchRepository.findActiveByIds.mockResolvedValue([{ id: "branch-b" }, { id: "branch-c" }] as any);

      // Act
      await usecase.execute(member.id, { branchIds: ["branch-b", "branch-c"] }, authUser);

      // Assert
      expect(branchRepository.findActiveByIds).toHaveBeenCalledWith(authUser.restaurantId, ["branch-b", "branch-c"]);
      expect(restaurantMemberRepository.update).toHaveBeenCalledWith(member.id, { branchIds: ["branch-b", "branch-c"] });
      expect(auditLogService.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: AuditAction.staff_branches_changed, detail: "1 → 2 branches" }),
        authUser
      );
    });

    it("should reject a branch from another restaurant or an inactive one", async () => {
      // Arrange
      const member = buildMember();
      restaurantMemberRepository.findById.mockResolvedValue(member);
      branchRepository.findActiveByIds.mockResolvedValue([]);

      // Act & Assert
      await expect(usecase.execute(member.id, { branchIds: ["foreign"] }, authUser)).rejects.toThrow(
        new BadRequestException(STAFF_MEMBER_ERROR_MESSAGES.INVALID_BRANCHES)
      );
      expect(restaurantMemberRepository.update).not.toHaveBeenCalled();
    });

    it("should put a demoted owner in the editor's branch so they can still sign in", async () => {
      // Arrange
      const owner = buildMember({ role: StaffRole.OWNER, branchIds: [] });
      restaurantMemberRepository.findById.mockResolvedValue(owner);
      restaurantMemberRepository.countActiveByRole.mockResolvedValue(2);
      restaurantMemberRepository.update.mockResolvedValue(owner);
      branchRepository.findActiveByIds.mockResolvedValue([{ id: authUser.branchId }] as any);

      // Act
      await usecase.execute(owner.id, { role: StaffRole.MANAGER }, authUser);

      // Assert
      expect(restaurantMemberRepository.update).toHaveBeenCalledWith(owner.id, { role: StaffRole.MANAGER, branchIds: [authUser.branchId] });
    });

    it("should update the role and record the change", async () => {
      // Arrange
      const member = buildMember();
      const updated = buildMember({ role: StaffRole.MANAGER });
      restaurantMemberRepository.findById.mockResolvedValue(member);
      restaurantMemberRepository.update.mockResolvedValue(updated);

      // Act
      const result = await usecase.execute(member.id, { role: StaffRole.MANAGER }, authUser);

      // Assert
      expect(result).toBe(updated);
      expect(auditLogService.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: AuditAction.staff_role_changed, detail: "STAFF → MANAGER" }),
        authUser
      );
    });

    it("should record a deactivation", async () => {
      // Arrange
      const member = buildMember();
      restaurantMemberRepository.findById.mockResolvedValue(member);
      restaurantMemberRepository.update.mockResolvedValue(buildMember({ isActive: false }));

      // Act
      await usecase.execute(member.id, { isActive: false }, authUser);

      // Assert
      expect(auditLogService.record).toHaveBeenCalledWith(expect.objectContaining({ action: AuditAction.staff_deactivated }), authUser);
    });

    it("should throw NotFoundException when the member belongs to another restaurant", async () => {
      // Arrange
      restaurantMemberRepository.findById.mockResolvedValue(buildMember({ restaurantId: "another-restaurant" }));

      // Act & Assert
      await expect(usecase.execute("member-1", { isActive: false }, authUser)).rejects.toThrow(
        new NotFoundException(STAFF_MEMBER_ERROR_MESSAGES.NOT_FOUND)
      );
      expect(restaurantMemberRepository.update).not.toHaveBeenCalled();
    });

    it("should throw NotFoundException when the member does not exist", async () => {
      // Arrange
      restaurantMemberRepository.findById.mockResolvedValue(null);

      // Act & Assert
      await expect(usecase.execute("missing", { isActive: false }, authUser)).rejects.toThrow(
        new NotFoundException(STAFF_MEMBER_ERROR_MESSAGES.NOT_FOUND)
      );
    });

    it("should throw ForbiddenException when editing yourself", async () => {
      // Arrange
      restaurantMemberRepository.findById.mockResolvedValue(buildMember({ id: authUser.memberId }));

      // Act & Assert
      await expect(usecase.execute(authUser.memberId, { role: StaffRole.STAFF }, authUser)).rejects.toThrow(
        new ForbiddenException(STAFF_MEMBER_ERROR_MESSAGES.CANNOT_EDIT_SELF)
      );
    });

    it("should throw BadRequestException when removing the last active owner", async () => {
      // Arrange
      restaurantMemberRepository.findById.mockResolvedValue(buildMember({ role: StaffRole.OWNER }));
      restaurantMemberRepository.countActiveByRole.mockResolvedValue(1);

      // Act & Assert
      await expect(usecase.execute("member-1", { isActive: false }, authUser)).rejects.toThrow(
        new BadRequestException(STAFF_MEMBER_ERROR_MESSAGES.LAST_OWNER)
      );
      expect(restaurantMemberRepository.update).not.toHaveBeenCalled();
    });

    describe("details", () => {
      it("should change the name, phone and photo on the person's account in one go", async () => {
        const member = buildMember();
        restaurantMemberRepository.findById.mockResolvedValue(member);
        restaurantMemberRepository.findActiveByUserId.mockResolvedValue([member]);

        await usecase.execute(member.id, { name: "Bikash R.", phone: "9812345678", avatarUrl: "https://img.test/b.jpg" }, authUser);

        expect(userRepository.update).toHaveBeenCalledWith(
          member.userId,
          { name: "Bikash R.", phone: "9812345678", avatarUrl: "https://img.test/b.jpg" },
          expect.anything()
        );
        expect(restaurantMemberRepository.update).not.toHaveBeenCalled();
      });

      it("should refuse to rewrite the account of somebody who also works at another restaurant", async () => {
        const member = buildMember();
        restaurantMemberRepository.findById.mockResolvedValue(member);
        restaurantMemberRepository.findActiveByUserId.mockResolvedValue([member, buildMember({ restaurantId: "elsewhere" })]);

        await expect(usecase.execute(member.id, { name: "New Name" }, authUser)).rejects.toThrow(ForbiddenException);
        expect(userRepository.update).not.toHaveBeenCalled();
      });

      it("should refuse a phone number that belongs to another account", async () => {
        const member = buildMember();
        restaurantMemberRepository.findById.mockResolvedValue(member);
        restaurantMemberRepository.findActiveByUserId.mockResolvedValue([member]);
        userRepository.findByPhone.mockResolvedValue({ id: "someone-else" } as never);

        await expect(usecase.execute(member.id, { phone: "9812345678" }, authUser)).rejects.toThrow(ConflictException);
      });
    });
  });

  describe("custom roles and overrides", () => {
    const manager = buildAuthEntity({ role: StaffRole.MANAGER, permissions: ["settings:edit", "menu:edit"] });

    beforeEach(() => {
      restaurantMemberRepository.findById.mockResolvedValue(buildMember());
      restaurantMemberRepository.update.mockResolvedValue(buildMember());
    });

    it("should let a non-owner not make anyone an owner", async () => {
      // Act & Assert
      await expect(usecase.execute("member-1", { role: StaffRole.OWNER }, manager)).rejects.toThrow(
        new ForbiddenException(STAFF_MEMBER_ERROR_MESSAGES.OWNER_ONLY)
      );
    });

    it("should refuse to grant a permission the editor does not hold", async () => {
      // Act & Assert
      await expect(usecase.execute("member-1", { grantedPermissions: ["ledger:reopen"] }, manager)).rejects.toThrow(
        new ForbiddenException(STAFF_MEMBER_ERROR_MESSAGES.BEYOND_ACTOR)
      );
    });

    it("should refuse a role from another restaurant", async () => {
      // Arrange
      customRoleRepository.findById.mockResolvedValue({
        id: "r1",
        restaurantId: "other",
        name: "X",
        permissions: [],
        memberCount: 0,
      } as any);

      // Act & Assert
      await expect(usecase.execute("member-1", { customRoleId: "r1" }, authUser)).rejects.toThrow(
        new NotFoundException(STAFF_MEMBER_ERROR_MESSAGES.ROLE_NOT_FOUND)
      );
    });

    it("should refuse overrides on an owner", async () => {
      // Arrange
      restaurantMemberRepository.findById.mockResolvedValue(buildMember({ role: StaffRole.OWNER }));

      // Act & Assert
      await expect(usecase.execute("member-1", { revokedPermissions: ["menu:edit"] }, authUser)).rejects.toThrow(
        new BadRequestException(STAFF_MEMBER_ERROR_MESSAGES.OWNER_NOT_CUSTOMISABLE)
      );
    });

    it("should save a grant the editor holds", async () => {
      // Act
      await usecase.execute("member-1", { grantedPermissions: ["menu:edit"] }, manager);

      // Assert
      expect(restaurantMemberRepository.update).toHaveBeenCalledWith(
        "member-1",
        expect.objectContaining({ grantedPermissions: ["menu:edit"] })
      );
    });

    describe("escalation by delegated settings:edit", () => {
      const delegate = buildAuthEntity({ role: StaffRole.STAFF, permissions: ["settings:edit", "orders:view"] });
      const forbidden = new ForbiddenException(STAFF_MEMBER_ERROR_MESSAGES.BEYOND_ACTOR);

      it("should refuse promoting someone to a wider base role", async () => {
        // Act & Assert
        await expect(usecase.execute("member-1", { role: StaffRole.MANAGER }, delegate)).rejects.toThrow(forbidden);
      });

      it("should refuse removing a narrowing custom role", async () => {
        // Arrange
        restaurantMemberRepository.findById.mockResolvedValue(
          buildMember({ role: StaffRole.MANAGER, customRoleId: "r1", permissions: ["orders:view"] })
        );
        customRoleRepository.findById.mockResolvedValue({
          id: "r1",
          restaurantId: authUser.restaurantId,
          name: "N",
          permissions: ["orders:view"],
          memberCount: 1,
        } as any);

        // Act & Assert
        await expect(usecase.execute("member-1", { customRoleId: null }, delegate)).rejects.toThrow(forbidden);
      });

      it("should refuse clearing revokes that were holding access back", async () => {
        // Arrange
        restaurantMemberRepository.findById.mockResolvedValue(
          buildMember({ role: StaffRole.MANAGER, revokedPermissions: ["ledger:manage"], permissions: ["orders:view"] })
        );

        // Act & Assert
        await expect(usecase.execute("member-1", { revokedPermissions: [] }, delegate)).rejects.toThrow(forbidden);
      });

      it("should refuse reactivating someone whose old access exceeds the editor's", async () => {
        // Arrange
        restaurantMemberRepository.findById.mockResolvedValue(buildMember({ role: StaffRole.MANAGER, isActive: false }));

        // Act & Assert
        await expect(usecase.execute("member-1", { isActive: true }, delegate)).rejects.toThrow(forbidden);
      });
    });

    it("should clear overrides when someone is promoted to owner", async () => {
      // Arrange
      restaurantMemberRepository.findById.mockResolvedValue(buildMember({ grantedPermissions: ["menu:edit"], customRoleId: "r1" }));

      // Act
      await usecase.execute("member-1", { role: StaffRole.OWNER }, authUser);

      // Assert
      expect(restaurantMemberRepository.update).toHaveBeenCalledWith(
        "member-1",
        expect.objectContaining({ role: StaffRole.OWNER, customRoleId: null, grantedPermissions: [], revokedPermissions: [] })
      );
    });
  });
});
