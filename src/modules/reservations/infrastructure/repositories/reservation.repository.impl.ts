import { Injectable } from "@nestjs/common";
import { Prisma, ReservationStatus } from "@prisma/client";
import { buildPaginationQuery } from "../../../../common/helpers";
import { IPaginationOptions, PaginatedResponse } from "../../../../common/interfaces";
import { PrismaService } from "../../../../common/prisma";
import { IReservation, IReservationWithRestaurant } from "../../domain/interfaces/reservation.interface";
import { IReservationCreate, IReservationsFetchQuery, ReservationRepository } from "../../domain/repositories/reservation.repository";

@Injectable()
class ReservationRepositoryImpl implements ReservationRepository {
  constructor(private prisma: PrismaService) {}

  async create(data: IReservationCreate): Promise<IReservation> {
    return this.prisma.reservation.create({ data });
  }

  async findById(id: string, restaurantId: string): Promise<IReservation | null> {
    return this.prisma.reservation.findFirst({ where: { id, restaurantId } });
  }

  async findByToken(token: string): Promise<IReservationWithRestaurant | null> {
    return this.prisma.reservation.findUnique({
      where: { token },
      include: { restaurant: { select: { name: true, slug: true, phone: true, timezone: true } } },
    });
  }

  async updateStatusIf(id: string, from: ReservationStatus, to: ReservationStatus): Promise<IReservation | null> {
    const { count } = await this.prisma.reservation.updateMany({ where: { id, status: from }, data: { status: to } });
    if (count === 0) return null;
    return this.prisma.reservation.findUnique({ where: { id } });
  }

  async fetchAll(query: IReservationsFetchQuery, options?: IPaginationOptions): Promise<PaginatedResponse<IReservation>> {
    // Always soonest first: this is a booking queue, not a log.
    const { orderBy: _orderBy, ...paginationQuery } = buildPaginationQuery<"startsAt">(options ?? {});

    const where: Prisma.ReservationWhereInput = {
      restaurantId: query.restaurantId,
      ...(query.status && { status: query.status }),
      startsAt: { gte: query.from, lte: query.to },
    };

    const [rows, count] = await Promise.all([
      options?.returnData === false
        ? Promise.resolve([])
        : this.prisma.reservation.findMany({ where, ...paginationQuery, orderBy: { startsAt: "asc" } }),
      options?.returnCount === false ? Promise.resolve(-1) : this.prisma.reservation.count({ where }),
    ]);

    return { rows, count: count ?? 0 };
  }
}

export default ReservationRepositoryImpl;
