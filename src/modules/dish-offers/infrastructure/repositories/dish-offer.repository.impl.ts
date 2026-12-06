import { Injectable } from "@nestjs/common";
import { DishOffer } from "@prisma/client";
import { PrismaService, PrismaTransaction } from "../../../../common/prisma";
import { DishOfferRepository, IDishOfferInput } from "../../domain/repositories/dish-offer.repository";

@Injectable()
class DishOfferRepositoryImpl implements DishOfferRepository {
  constructor(private prisma: PrismaService) {}

  findByBranch(branchId: string, options?: { tx?: PrismaTransaction }): Promise<DishOffer[]> {
    return (options?.tx ?? this.prisma).dishOffer.findMany({ where: { branchId }, orderBy: { createdAt: "desc" } });
  }

  findActiveByBranch(branchId: string, options?: { tx?: PrismaTransaction }): Promise<DishOffer[]> {
    return (options?.tx ?? this.prisma).dishOffer.findMany({ where: { branchId, isActive: true } });
  }

  findById(id: string): Promise<DishOffer | null> {
    return this.prisma.dishOffer.findUnique({ where: { id } });
  }

  create(restaurantId: string, branchId: string, data: IDishOfferInput): Promise<DishOffer> {
    return this.prisma.dishOffer.create({ data: { ...data, restaurantId, branchId } });
  }

  update(id: string, data: Partial<IDishOfferInput>): Promise<DishOffer> {
    return this.prisma.dishOffer.update({ where: { id }, data });
  }

  async delete(id: string): Promise<void> {
    await this.prisma.dishOffer.delete({ where: { id } });
  }
}

export default DishOfferRepositoryImpl;
