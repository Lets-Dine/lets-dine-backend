import { Injectable } from "@nestjs/common";
import { AuditAction } from "@prisma/client";
import { permissionsBeyond } from "../../../../common/auth/permissions";
import { ConflictException, ForbiddenException } from "../../../../common/exceptions";
import { AuthEntity } from "../../../../common/interfaces";
import { AuditLogService } from "../../../audit-logs/application/audit-log.service";
import { CUSTOM_ROLE_ERROR_MESSAGES } from "../../domain/constants";
import { ICustomRole } from "../../domain/interfaces/custom-role.interface";
import { CustomRoleRepository } from "../../domain/repositories/custom-role.repository";
import { CreateCustomRoleInput } from "../../interfaces/http/validations/custom-role.validation";

@Injectable()
class CreateCustomRoleUsecase {
  constructor(
    private readonly customRoleRepository: CustomRoleRepository,
    private readonly auditLogService: AuditLogService
  ) {}

  async execute(dto: CreateCustomRoleInput, authEntity: AuthEntity): Promise<ICustomRole> {
    if (permissionsBeyond(authEntity, dto.permissions).length) throw new ForbiddenException(CUSTOM_ROLE_ERROR_MESSAGES.BEYOND_ACTOR);
    if (await this.customRoleRepository.findByName(authEntity.restaurantId, dto.name)) {
      throw new ConflictException(CUSTOM_ROLE_ERROR_MESSAGES.NAME_TAKEN);
    }

    const role = await this.customRoleRepository.create({ restaurantId: authEntity.restaurantId, ...dto });
    await this.auditLogService.record(
      { action: AuditAction.staff_role_changed, subject: role.name, detail: `Role created with ${role.permissions.length} permissions` },
      authEntity
    );
    return role;
  }
}

export default CreateCustomRoleUsecase;
