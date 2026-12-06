import { Injectable } from "@nestjs/common";
import { Prisma, Restaurant as PrismaRestaurant } from "@prisma/client";
import { buildPaginationQuery } from "../../../../common/helpers";
import { PaginatedResponse } from "../../../../common/interfaces";
import { PrismaService, PrismaTransaction } from "../../../../common/prisma";
import { IRestaurant } from "../../domain/interfaces/restaurant.interface";
import {
  IRestaurantCreate,
  IRestaurantsFetchOptions,
  IRestaurantsFetchQuery,
  IRestaurantUpdate,
  ISetupSignals,
  RestaurantFetchOptions,
  RestaurantRepository,
} from "../../domain/repositories/restaurant.repository";
import { WeeklyHours } from "../../domain/utils/opening-hours.util";

/** Opening hours are only ever written through the validated update schema, so reading them back as WeeklyHours is safe. */
function toRestaurant(row: PrismaRestaurant): IRestaurant {
  return { ...row, openingHours: row.openingHours as WeeklyHours | null };
}

/** Prisma needs DbNull, not null, to clear a Json column. */
function toJsonInput<T extends { openingHours?: WeeklyHours | null }>(
  data: T
): T & { openingHours?: WeeklyHours | Prisma.NullTypes.DbNull } {
  return data.openingHours === null ? { ...data, openingHours: Prisma.DbNull } : (data as T & { openingHours?: WeeklyHours });
}

@Injectable()
class RestaurantRepositoryImpl implements RestaurantRepository {
  constructor(private prisma: PrismaService) {}

  async $transaction<T>(fn: (tx: PrismaTransaction) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(fn);
  }

  async findById(id: string, options?: RestaurantFetchOptions): Promise<IRestaurant | null> {
    const prisma = options?.tx ?? this.prisma;
    const row = await prisma.restaurant.findUnique({ where: { id } });
    return row ? toRestaurant(row) : null;
  }

  async findByIdForBranch(id: string, branchId: string, options?: RestaurantFetchOptions): Promise<IRestaurant | null> {
    const prisma = options?.tx ?? this.prisma;
    const found = await prisma.restaurant.findUnique({
      where: { id },
      include: { branches: { where: { id: branchId }, select: { serviceChargeRate: true, taxRate: true, deliveryFeeAmount: true } } },
    });
    if (!found) return null;

    const { branches, ...restaurant } = found;
    const [branch] = branches;
    return toRestaurant({
      ...restaurant,
      serviceChargeRate: branch?.serviceChargeRate ?? restaurant.serviceChargeRate,
      taxRate: branch?.taxRate ?? restaurant.taxRate,
      deliveryFeeAmount: branch?.deliveryFeeAmount ?? restaurant.deliveryFeeAmount,
    });
  }

  async findBySlug(slug: string, options?: RestaurantFetchOptions): Promise<IRestaurant | null> {
    const prisma = options?.tx ?? this.prisma;
    const row = await prisma.restaurant.findUnique({ where: { slug } });
    return row ? toRestaurant(row) : null;
  }

  async create(data: IRestaurantCreate, options?: { tx?: PrismaTransaction; actorId?: string }): Promise<IRestaurant> {
    const prisma = options?.tx ?? this.prisma;
    const row = await prisma.restaurant.create({
      data: { ...toJsonInput(data), createdBy: options?.actorId, updatedBy: options?.actorId },
    });
    return toRestaurant(row);
  }

  async update(id: string, data: IRestaurantUpdate, options?: { tx?: PrismaTransaction; actorId?: string }): Promise<IRestaurant> {
    const prisma = options?.tx ?? this.prisma;
    const row = await prisma.restaurant.update({ where: { id }, data: { ...toJsonInput(data), updatedBy: options?.actorId } });
    return toRestaurant(row);
  }

  async createClaimRequest(data: { restaurantId: string; name: string; phone: string }): Promise<void> {
    await this.prisma.restaurantClaimRequest.create({ data });
  }

  async countSetupSignals(restaurantId: string, branchId: string): Promise<ISetupSignals> {
    const inBranch = { restaurantId, branchId };
    const [categories, dishes, tables, activeMembers, orders] = await Promise.all([
      this.prisma.menuCategory.count({ where: inBranch }),
      this.prisma.dish.count({ where: { ...inBranch, isArchived: false } }),
      this.prisma.diningTable.count({ where: { ...inBranch, isActive: true } }),
      this.prisma.restaurantMember.count({ where: { restaurantId, isActive: true } }),
      this.prisma.order.findFirst({ where: inBranch, select: { id: true } }).then(o => (o ? 1 : 0)),
    ]);
    return { categories, dishes, tables, activeMembers, orders };
  }

  async fetchAll(query: IRestaurantsFetchQuery, options?: IRestaurantsFetchOptions): Promise<PaginatedResponse<IRestaurant>> {
    const prisma = options?.tx ?? this.prisma;
    const { orderBy, ...paginationQuery } = buildPaginationQuery<"name" | "createdAt">(options ?? {});

    const where: Prisma.RestaurantWhereInput = {
      ...(query.keyword && { name: { contains: query.keyword, mode: "insensitive" } }),
      ...(query.isActive !== undefined && { isActive: query.isActive }),
    };

    const [rows, count] = await Promise.all([
      options?.returnData === false
        ? Promise.resolve([])
        : prisma.restaurant.findMany({ where, ...paginationQuery, orderBy: orderBy ?? { name: "asc" } }),
      options?.returnCount === false ? Promise.resolve(-1) : prisma.restaurant.count({ where }),
    ]);

    return { rows: rows.map(toRestaurant), count: count ?? 0 };
  }
}

export default RestaurantRepositoryImpl;
