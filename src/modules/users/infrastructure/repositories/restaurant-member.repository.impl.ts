import { Injectable } from "@nestjs/common";
import { Prisma, StaffRole } from "@prisma/client";
import { Permission, resolveMemberPermissions } from "../../../../common/auth/permissions";
import { buildPaginationQuery } from "../../../../common/helpers";
import { PaginatedResponse } from "../../../../common/interfaces";
import { PrismaService, PrismaTransaction } from "../../../../common/prisma";
import { IStaffMember } from "../../domain/interfaces/restaurant-member.interface";
import {
  IRestaurantMemberCreate,
  IRestaurantMemberUpdate,
  IStaffMembersFetchOptions,
  IStaffMembersFetchQuery,
  RestaurantMemberFetchOptions,
  RestaurantMemberRepository,
} from "../../domain/repositories/restaurant-member.repository";

const memberInclude = {
  user: true,
  customRole: { select: { id: true, name: true, permissions: true } },
  branches: { select: { branchId: true } },
} satisfies Prisma.RestaurantMemberInclude;

type MemberWithUser = Prisma.RestaurantMemberGetPayload<{ include: typeof memberInclude }>;

@Injectable()
class RestaurantMemberRepositoryImpl implements RestaurantMemberRepository {
  constructor(private prisma: PrismaService) {}

  async findById(id: string, options?: RestaurantMemberFetchOptions): Promise<IStaffMember | null> {
    const prisma = options?.tx ?? this.prisma;
    const member = await prisma.restaurantMember.findUnique({ where: { id }, include: memberInclude });
    return member ? this.toStaffMember(member) : null;
  }

  async findByUserAndRestaurant(
    userId: string,
    restaurantId: string,
    options?: RestaurantMemberFetchOptions
  ): Promise<IStaffMember | null> {
    const prisma = options?.tx ?? this.prisma;
    const member = await prisma.restaurantMember.findUnique({
      where: { restaurantId_userId: { restaurantId, userId } },
      include: memberInclude,
    });
    return member ? this.toStaffMember(member) : null;
  }

  async findActiveByUserId(userId: string, options?: RestaurantMemberFetchOptions): Promise<IStaffMember[]> {
    const prisma = options?.tx ?? this.prisma;
    const members = await prisma.restaurantMember.findMany({
      where: { userId, isActive: true },
      include: memberInclude,
      orderBy: { createdAt: "asc" },
    });
    return members.map(member => this.toStaffMember(member));
  }

  async findActiveAccess(
    id: string,
    options?: RestaurantMemberFetchOptions
  ): Promise<{ role: StaffRole; permissions?: Permission[] } | null> {
    const prisma = options?.tx ?? this.prisma;
    const member = await prisma.restaurantMember.findUnique({
      where: { id },
      select: {
        isActive: true,
        role: true,
        grantedPermissions: true,
        revokedPermissions: true,
        customRole: { select: { permissions: true } },
        user: { select: { isActive: true } },
      },
    });
    if (!member?.isActive || !member.user.isActive) return null;
    return { role: member.role, permissions: resolveMemberPermissions(member) };
  }

  async touchLastSignIn(id: string, at: Date): Promise<void> {
    await this.prisma.restaurantMember.update({ where: { id }, data: { lastSignInAt: at }, select: { id: true } });
  }

  async recordSignInDevice(memberId: string, deviceId: string, at: Date): Promise<void> {
    await this.prisma.memberSignInDevice.upsert({
      where: { memberId_deviceId: { memberId, deviceId } },
      create: { memberId, deviceId, lastSignInAt: at },
      update: { lastSignInAt: at },
      select: { id: true },
    });
  }

  async countActiveByRole(restaurantId: string, role: StaffRole, options?: RestaurantMemberFetchOptions): Promise<number> {
    const prisma = options?.tx ?? this.prisma;
    return prisma.restaurantMember.count({ where: { restaurantId, role, isActive: true } });
  }

  async create(data: IRestaurantMemberCreate, options?: { tx?: PrismaTransaction }): Promise<IStaffMember> {
    const prisma = options?.tx ?? this.prisma;
    const { branchIds, ...rest } = data;
    const member = await prisma.restaurantMember.create({
      data: { ...rest, ...(branchIds && { branches: { create: branchIds.map(branchId => ({ branchId })) } }) },
      include: memberInclude,
    });
    return this.toStaffMember(member);
  }

  async update(id: string, data: IRestaurantMemberUpdate, transaction?: PrismaTransaction): Promise<IStaffMember> {
    const prisma = transaction ?? this.prisma;
    const { branchIds, ...rest } = data;
    // One nested write, so the replaced assignments land atomically with the rest of the update.
    const member = await prisma.restaurantMember.update({
      where: { id },
      data: { ...rest, ...(branchIds && { branches: { deleteMany: {}, create: branchIds.map(branchId => ({ branchId })) } }) },
      include: memberInclude,
    });
    return this.toStaffMember(member);
  }

  async fetchAll(query: IStaffMembersFetchQuery, options?: IStaffMembersFetchOptions): Promise<PaginatedResponse<IStaffMember>> {
    const prisma = options?.tx ?? this.prisma;
    const { orderBy, ...paginationQuery } = buildPaginationQuery<"createdAt" | "role">(options ?? {});

    const where: Prisma.RestaurantMemberWhereInput = {
      restaurantId: query.restaurantId,
      ...(query.role && { role: query.role }),
      ...(query.isActive !== undefined && { isActive: query.isActive }),
      ...(query.dayCloseEmail !== undefined && { dayCloseEmail: query.dayCloseEmail }),
      ...(query.keyword && {
        user: {
          OR: [
            { name: { contains: query.keyword, mode: "insensitive" as const } },
            { email: { contains: query.keyword, mode: "insensitive" as const } },
          ],
        },
      }),
    };

    const [rows, count] = await Promise.all([
      options?.returnData === false
        ? Promise.resolve([])
        : prisma.restaurantMember.findMany({
            where,
            include: memberInclude,
            ...paginationQuery,
            orderBy: orderBy ?? { createdAt: "asc" },
          }),
      options?.returnCount === false ? Promise.resolve(-1) : prisma.restaurantMember.count({ where }),
    ]);

    const deviceCounts = new Map<string, number>();
    if (options?.devicesSince && rows.length > 0) {
      const grouped = await prisma.memberSignInDevice.groupBy({
        by: ["memberId"],
        where: { memberId: { in: rows.map(member => member.id) }, lastSignInAt: { gte: options.devicesSince } },
        _count: { _all: true },
      });
      for (const group of grouped) deviceCounts.set(group.memberId, group._count._all);
    }

    return {
      rows: rows.map(member => ({
        ...this.toStaffMember(member),
        ...(options?.devicesSince && { recentDeviceCount: deviceCounts.get(member.id) ?? 0 }),
      })),
      count: count ?? 0,
    };
  }

  private toStaffMember(member: MemberWithUser): IStaffMember {
    return {
      id: member.id,
      userId: member.userId,
      restaurantId: member.restaurantId,
      role: member.role,
      isActive: member.isActive,
      dayCloseEmail: member.dayCloseEmail,
      name: member.user.name,
      email: member.user.email,
      phone: member.user.phone,
      avatarUrl: member.user.avatarUrl,
      hasApprovalPin: Boolean(member.user.approvalPinHash),
      branchIds: member.branches.map(branch => branch.branchId),
      customRoleId: member.customRoleId,
      customRoleName: member.customRole?.name ?? null,
      grantedPermissions: member.grantedPermissions as Permission[],
      revokedPermissions: member.revokedPermissions as Permission[],
      permissions: resolveMemberPermissions(member),
      lastSignInAt: member.lastSignInAt,
      createdAt: member.createdAt,
      updatedAt: member.updatedAt,
    };
  }
}

export default RestaurantMemberRepositoryImpl;
