import { Injectable } from "@nestjs/common";
import { AuditAction, DishKind } from "@prisma/client";
import { ConflictException, NotFoundException } from "../../../../common/exceptions";
import { AuthEntity, isInActiveBranch } from "../../../../common/interfaces";
import { AuditLogService } from "../../../audit-logs/application/audit-log.service";
import { DISH_ERROR_MESSAGES } from "../../domain/constants";
import { IDish } from "../../domain/interfaces/dish.interface";
import { DishRepository } from "../../domain/repositories/dish.repository";

@Injectable()
export class RestoreDishUsecase {
  constructor(
    private readonly dishRepository: DishRepository,
    private readonly auditLogService: AuditLogService
  ) {}

  async execute(id: string, authEntity: AuthEntity): Promise<IDish> {
    const existing = await this.dishRepository.findById(id);
    if (!existing || !isInActiveBranch(authEntity, existing)) {
      throw new NotFoundException(DISH_ERROR_MESSAGES.NOT_FOUND);
    }
    if (!existing.isArchived) throw new ConflictException(DISH_ERROR_MESSAGES.NOT_ARCHIVED);

    if (existing.kind === DishKind.COMBO) {
      const parts = (await this.dishRepository.findComponents([id])).get(id) ?? [];
      if (parts.some(part => part.isArchived)) throw new ConflictException(DISH_ERROR_MESSAGES.COMBO_PART_ARCHIVED);
    }

    const restored = await this.dishRepository.update(id, { isArchived: false }, { actorId: authEntity.sub });

    await this.auditLogService.record(
      { action: AuditAction.dish_restored, subject: existing.name, detail: "Restored, still unavailable" },
      authEntity
    );

    return restored;
  }
}
