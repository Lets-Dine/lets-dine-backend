import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { Permission } from "../../../../common/auth/permissions";
import { PrismaService } from "../../../../common/prisma";
import { ICustomRole } from "../../domain/interfaces/custom-role.interface";
import { CustomRoleRepository } from "../../domain/repositories/custom-role.repository";

const roleInclude = { _count: { select: { members: true } } } satisfies Prisma.CustomRoleInclude;
type RoleRow = Prisma.CustomRoleGetPayload<{ include: typeof roleInclude }>;

@Injectable()
class CustomRoleRepositoryImpl implements CustomRoleRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByRestaurant(restaurantId: string): Promise<ICustomRole[]> {
    const rows = await this.prisma.customRole.findMany({ where: { restaurantId }, include: roleInclude, orderBy: { name: "asc" } });
    return rows.map(toRole);
  }

  async findById(id: string): Promise<ICustomRole | null> {
    const row = await this.prisma.customRole.findUnique({ where: { id }, include: roleInclude });
    return row ? toRole(row) : null;
  }

  async findByName(restaurantId: string, name: string): Promise<ICustomRole | null> {
    const row = await this.prisma.customRole.findFirst({
      where: { restaurantId, name: { equals: name, mode: "insensitive" } },
      include: roleInclude,
    });
    return row ? toRole(row) : null;
  }

  async create(data: { restaurantId: string; name: string; permissions: Permission[] }): Promise<ICustomRole> {
    return toRole(await this.prisma.customRole.create({ data, include: roleInclude }));
  }

  async update(id: string, data: { name?: string; permissions?: Permission[] }): Promise<ICustomRole> {
    return toRole(await this.prisma.customRole.update({ where: { id }, data, include: roleInclude }));
  }

  async delete(id: string): Promise<void> {
    await this.prisma.customRole.delete({ where: { id }, select: { id: true } });
  }
}

function toRole(row: RoleRow): ICustomRole {
  return {
    id: row.id,
    restaurantId: row.restaurantId,
    name: row.name,
    permissions: row.permissions as Permission[],
    memberCount: row._count.members,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export default CustomRoleRepositoryImpl;
