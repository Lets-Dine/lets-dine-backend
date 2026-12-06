import { Injectable } from "@nestjs/common";
import { DishKind } from "@prisma/client";
import { AuthEntity, PaginatedResponse } from "../../../../common/interfaces";
import { comboAvailable } from "../../domain/utils/combo.util";
import { IComboComponent } from "../../domain/interfaces/dish.interface";
import { IDishWithStats } from "../../domain/interfaces/dish-with-stats.interface";
import { DishRepository } from "../../domain/repositories/dish.repository";
import { FetchDishesQuery } from "../../interfaces/http/validations/fetch-dishes.validation";
import { DishStatsService } from "../dish-stats.service";

/** The dashboard's menu board: every dish, archived ones included on request. */
@Injectable()
export class FetchAllDishesUsecase {
  constructor(
    private readonly dishRepository: DishRepository,
    private readonly dishStatsService: DishStatsService
  ) {}

  async execute(query: FetchDishesQuery, authEntity: AuthEntity): Promise<PaginatedResponse<IDishWithStats>> {
    const { keyword, categoryId, isAvailable, isArchived, isFeatured, kind, ...pagination } = query;

    const { rows, count } = await this.dishRepository.fetchAll(
      {
        restaurantId: authEntity.restaurantId,
        branchId: authEntity.branchId,
        keyword,
        categoryId,
        isAvailable,
        isArchived,
        isFeatured,
        kind,
      },
      pagination
    );

    // A combo is only as available as its parts, and the screen needs them to show why.
    const comboIds = rows.filter(row => row.kind === DishKind.COMBO).map(row => row.id);
    const parts = comboIds.length ? await this.dishRepository.findComponents(comboIds) : new Map<string, IComboComponent[]>();
    const withParts = rows.map(row => {
      const components = parts.get(row.id);
      return row.kind === DishKind.COMBO ? { ...row, components, isAvailable: row.isAvailable && comboAvailable(components) } : row;
    });
    return { rows: await this.dishStatsService.attach(withParts), count };
  }
}
