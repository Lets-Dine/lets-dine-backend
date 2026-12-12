import { Injectable } from "@nestjs/common";
import { AuditAction, StaffRole } from "@prisma/client";
import { permissionsBeyond } from "../../../../common/auth/permissions";
import { ForbiddenException, NotFoundException } from "../../../../common/exceptions";
import { AuthEntity } from "../../../../common/interfaces";
import { AuditLogService } from "../../../audit-logs/application/audit-log.service";
import { CUSTOM_ROLE_ERROR_MESSAGES } from "../../domain/constants";
import { CustomRoleRepository } from "../../domain/repositories/custom-role.repository";

@Injectable()
class DeleteCustomRoleUsecase {
  constructor(
    private readonly customRoleRepository: CustomRoleRepository,
    private readonly auditLogService: AuditLogService
  ) {}

  async execute(id: string, authEntity: AuthEntity): Promise<void> {
    const role = await this.customRoleRepository.findById(id);
    if (!role || role.restaurantId !== authEntity.restaurantId) throw new NotFoundException(CUSTOM_ROLE_ERROR_MESSAGES.NOT_FOUND);
    if (permissionsBeyond(authEntity, role.permissions).length) throw new ForbiddenException(CUSTOM_ROLE_ERROR_MESSAGES.BEYOND_ACTOR);

    // Deleting drops every holder back to their base role, which can be wider than this role: only an owner may do that to people.
    if (role.memberCount > 0 && authEntity.role !== StaffRole.OWNER) throw new ForbiddenException(CUSTOM_ROLE_ERROR_MESSAGES.IN_USE);

    await this.customRoleRepository.delete(id);
    await this.auditLogService.record(
      {
        action: AuditAction.staff_role_changed,
        subject: role.name,
        detail: `Role deleted; ${role.memberCount} members back to their base role`,
      },
      authEntity
    );
  }
}

export default DeleteCustomRoleUsecase;
