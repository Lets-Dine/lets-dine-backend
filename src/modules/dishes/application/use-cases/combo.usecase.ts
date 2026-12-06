import { Injectable } from "@nestjs/common";
import { AuditAction, DishKind } from "@prisma/client";
import { AuditLogService } from "../../../audit-logs/application/audit-log.service";
import { BadRequestException, NotFoundException } from "../../../../common/exceptions";
import { AuthEntity, isInActiveBranch } from "../../../../common/interfaces";
import { DISH_ERROR_MESSAGES } from "../../domain/constants";
import { IDishWithStats } from "../../domain/interfaces/dish-with-stats.interface";
import { DishRepository } from "../../domain/repositories/dish.repository";
import { validComponents, validOptions } from "../../domain/utils/combo.util";
import { CreateComboInput, UpdateComboInput } from "../../interfaces/http/validations/combo.validation";
import { CreateDishUsecase } from "./create-dish.usecase";
import { UpdateDishUsecase } from "./update-dish.usecase";

/** The combo screen's reads and writes. A combo is a `Dish` of kind COMBO, so slug, category, price permission and audit all come from the dish use cases. */
@Injectable()
export class ComboUsecase {
  constructor(
    private readonly dishRepository: DishRepository,
    private readonly createDish: CreateDishUsecase,
    private readonly updateDish: UpdateDishUsecase,
    private readonly auditLogService: AuditLogService
  ) {}

  fetchAll(authEntity: AuthEntity, isArchived?: boolean): Promise<IDishWithStats[]> {
    return this.dishRepository.findAllWithStats({
      restaurantId: authEntity.restaurantId,
      branchId: authEntity.branchId,
      kind: DishKind.COMBO,
      isArchived,
    });
  }

  async fetchById(id: string, authEntity: AuthEntity): Promise<IDishWithStats> {
    const [combo] = await this.dishRepository.findAllWithStats({ ids: [id], branchId: authEntity.branchId, kind: DishKind.COMBO });
    if (!combo) throw new NotFoundException(DISH_ERROR_MESSAGES.NOT_A_COMBO);
    return combo;
  }

  // ponytail: the dish and its parts are written in two steps (parts are validated first); a crash between leaves a part-less combo
  // that the owner can finish editing. Wrap both in one transaction if that ever shows up.
  async create({ components, ...dish }: CreateComboInput, authEntity: AuthEntity): Promise<IDishWithStats> {
    await this.assertComponents(components, authEntity);
    const created = await this.createDish.execute(dish, authEntity, DishKind.COMBO);
    await this.dishRepository.setComponents(created.id, components);
    return this.fetchById(created.id, authEntity);
  }

  async update(id: string, { components, ...dish }: UpdateComboInput, authEntity: AuthEntity): Promise<IDishWithStats> {
    const existing = await this.dishRepository.findById(id);
    if (!existing || !isInActiveBranch(authEntity, existing)) throw new NotFoundException(DISH_ERROR_MESSAGES.NOT_FOUND);
    if (existing.kind !== DishKind.COMBO) throw new BadRequestException(DISH_ERROR_MESSAGES.NOT_A_COMBO);
    if (components) await this.assertComponents(components, authEntity);
    if (Object.keys(dish).length) await this.updateDish.execute(id, dish, authEntity);
    if (components) {
      await this.dishRepository.setComponents(id, components);
      const names = new Map(
        (await this.dishRepository.findManyByIds(components.map(part => part.dishId))).map(dish => [dish.id, dish.name])
      );
      await this.auditLogService.record(
        {
          action: AuditAction.dish_updated,
          subject: existing.name,
          detail: `Contents: ${components.map(part => `${part.quantity}× ${names.get(part.dishId)}`).join(", ")}`,
        },
        authEntity
      );
    }
    return this.fetchById(id, authEntity);
  }

  private async assertComponents(
    parts: { dishId: string; variantId?: string | null; addOnIds?: string[] }[],
    authEntity: AuthEntity
  ): Promise<void> {
    const ids = parts.map(part => part.dishId);
    const found = await this.dishRepository.findManyByIds(ids);
    if (!validComponents(authEntity.branchId, parts, found)) throw new BadRequestException(DISH_ERROR_MESSAGES.COMBO_COMPONENT_INVALID);
    if (!validOptions(parts, await this.dishRepository.findOptionsByDish(ids)))
      throw new BadRequestException(DISH_ERROR_MESSAGES.COMBO_OPTIONS_INVALID);
  }
}
