import { Test } from "@nestjs/testing";
import { StaffRole } from "@prisma/client";
import { ConflictException, ForbiddenException, NotFoundException } from "../../../../../common/exceptions";
import { buildAuthEntity } from "../../../../../common/testing";
import { AuditLogService } from "../../../../audit-logs/application/audit-log.service";
import { CUSTOM_ROLE_ERROR_MESSAGES } from "../../../domain/constants";
import { ICustomRole } from "../../../domain/interfaces/custom-role.interface";
import { CustomRoleRepository } from "../../../domain/repositories/custom-role.repository";
import CreateCustomRoleUsecase from "../create-custom-role.usecase";
import DeleteCustomRoleUsecase from "../delete-custom-role.usecase";
import UpdateCustomRoleUsecase from "../update-custom-role.usecase";

const owner = buildAuthEntity();
const manager = buildAuthEntity({ role: StaffRole.MANAGER, permissions: ["settings:edit", "menu:edit"] });
const role = (over: Partial<ICustomRole> = {}): ICustomRole => ({
  id: "r1",
  restaurantId: owner.restaurantId,
  name: "Cashier",
  permissions: ["menu:edit"],
  memberCount: 0,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...over,
});

describe("custom role use cases", () => {
  let create: CreateCustomRoleUsecase;
  let update: UpdateCustomRoleUsecase;
  let remove: DeleteCustomRoleUsecase;
  let repo: jest.Mocked<CustomRoleRepository>;

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      providers: [
        CreateCustomRoleUsecase,
        UpdateCustomRoleUsecase,
        DeleteCustomRoleUsecase,
        {
          provide: CustomRoleRepository,
          useValue: { findById: jest.fn(), findByName: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
        },
        { provide: AuditLogService, useValue: { record: jest.fn() } },
      ],
    }).compile();
    create = module.get(CreateCustomRoleUsecase);
    update = module.get(UpdateCustomRoleUsecase);
    remove = module.get(DeleteCustomRoleUsecase);
    repo = module.get(CustomRoleRepository);
  });

  it("should create a role scoped to the restaurant", async () => {
    // Arrange
    repo.findByName.mockResolvedValue(null);
    repo.create.mockResolvedValue(role());

    // Act
    await create.execute({ name: "Cashier", permissions: ["menu:edit"] }, owner);

    // Assert
    expect(repo.create).toHaveBeenCalledWith({ restaurantId: owner.restaurantId, name: "Cashier", permissions: ["menu:edit"] });
  });

  it("should refuse a role that grants more than the creator holds", async () => {
    // Act & Assert
    await expect(create.execute({ name: "Boss", permissions: ["billing:manage"] }, manager)).rejects.toThrow(
      new ForbiddenException(CUSTOM_ROLE_ERROR_MESSAGES.BEYOND_ACTOR)
    );
  });

  it("should refuse a duplicate name", async () => {
    // Arrange
    repo.findByName.mockResolvedValue(role());

    // Act & Assert
    await expect(create.execute({ name: "cashier", permissions: [] }, owner)).rejects.toThrow(
      new ConflictException(CUSTOM_ROLE_ERROR_MESSAGES.NAME_TAKEN)
    );
  });

  it("should not find another restaurant's role", async () => {
    // Arrange
    repo.findById.mockResolvedValue(role({ restaurantId: "other" }));

    // Act & Assert
    await expect(update.execute("r1", { name: "New" }, owner)).rejects.toThrow(new NotFoundException(CUSTOM_ROLE_ERROR_MESSAGES.NOT_FOUND));
  });

  it("should not let an editor rewrite a role that holds more than they do", async () => {
    // Arrange
    repo.findById.mockResolvedValue(role({ permissions: ["billing:manage"] }));

    // Act & Assert
    await expect(update.execute("r1", { permissions: [] }, manager)).rejects.toThrow(
      new ForbiddenException(CUSTOM_ROLE_ERROR_MESSAGES.BEYOND_ACTOR)
    );
  });

  it("should let only an owner delete a role that still has members", async () => {
    // Arrange
    repo.findById.mockResolvedValue(role({ memberCount: 2 }));

    // Act & Assert
    await expect(remove.execute("r1", manager)).rejects.toThrow(new ForbiddenException(CUSTOM_ROLE_ERROR_MESSAGES.IN_USE));
    await expect(remove.execute("r1", owner)).resolves.toBeUndefined();
  });
});
