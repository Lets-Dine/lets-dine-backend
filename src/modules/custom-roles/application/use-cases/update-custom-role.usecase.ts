import { Injectable } from "@nestjs/common";
import { AuditAction } from "@prisma/client";
import { permissionsBeyond } from "../../../../common/auth/permissions";
import { ConflictException, ForbiddenException, NotFoundException } from "../../../../common/exceptions";
import { AuthEntity } from "../../../../common/interfaces";
import { AuditLogService } from "../../../audit-logs/application/audit-log.service";
import { CUSTOM_ROLE_ERROR_MESSAGES } from "../../domain/constants";
import { ICustomRole } from "../../domain/interfaces/custom-role.interface";
import { CustomRoleRepository } from "../../domain/repositories/custom-role.repository";
import { UpdateCustomRoleInput } from "../../interfaces/http/validations/custom-role.validation";

@Injectable()
class UpdateCustomRoleUsecase {
  constructor(
    private readonly customRoleRepository: CustomRoleRepository,
    private readonly auditLogService: AuditLogService
  ) {}

  async execute(id: string, dto: UpdateCustomRoleInput, authEntity: AuthEntity): Promise<ICustomRole> {
    const role = await this.customRoleRepository.findById(id);
    if (!role || role.restaurantId !== authEntity.restaurantId) throw new NotFoundException(CUSTOM_ROLE_ERROR_MESSAGES.NOT_FOUND);

    // Both the old and the new list: someone must not rewrite a role that holds more than they do, in either direction.
    if (permissionsBeyond(authEntity, [...role.permissions, ...(dto.permissions ?? [])]).length) {
      throw new ForbiddenException(CUSTOM_ROLE_ERROR_MESSAGES.BEYOND_ACTOR);
    }
    if (dto.name && dto.name.toLowerCase() !== role.name.toLowerCase()) {
      if (await this.customRoleRepository.findByName(authEntity.restaurantId, dto.name)) {
        throw new ConflictException(CUSTOM_ROLE_ERROR_MESSAGES.NAME_TAKEN);
      }
    }

    const updated = await this.customRoleRepository.update(id, dto);
    await this.auditLogService.record(
      { action: AuditAction.staff_role_changed, subject: updated.name, detail: "Role permissions or name changed" },
      authEntity
    );
    return updated;
  }
}

export default UpdateCustomRoleUsecase;
