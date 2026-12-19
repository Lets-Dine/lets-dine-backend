import { Injectable } from "@nestjs/common";
import { DishKind, Prisma } from "@prisma/client";
import { PrismaService, PrismaTransaction } from "../../../../common/prisma";
import {
  IPurchase,
  IIngredientSummary,
  IUsagePage,
  IConsumptionPage,
  IConsumptionQuery,
  ConsumptionSource,
  IIngredient,
  IRecipeLine,
  IReturnableLot,
  IExpiringLot,
  IWasteEntry,
} from "../../domain/interfaces/inventory.interface";
import {
  IDishRecipe,
  IDishStock,
  IIngredientCreate,
  IOpenLotDetail,
  ILastPurchase,
  ILotCreate,
  ILotUse,
  IReviewScores,
  ILotForReturn,
  ISupplierReturnCreate,
  IMovementCreate,
  InventoryRepository,
  IStockExpenseCreate,
} from "../../domain/repositories/inventory.repository";
import { IUsage } from "../../domain/utils/forecast.util";
import { IUnitCost, unitCostOfLot } from "../../domain/utils/margin.util";
import { ILotAllocation, IOpenLot } from "../../domain/utils/lot.util";
import { IRecipeLineRule } from "../../domain/utils/recipe.util";

@Injectable()
class InventoryRepositoryImpl implements InventoryRepository {
  constructor(private prisma: PrismaService) {}

  async $transaction<T>(fn: (tx: PrismaTransaction) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(fn);
  }

  async findIngredients(branchId: string): Promise<IIngredient[]> {
    return this.prisma.ingredient.findMany({ where: { branchId, isArchived: false }, orderBy: { name: "asc" } });
  }

  async findIngredient(id: string, options?: { tx?: PrismaTransaction }): Promise<IIngredient | null> {
    const prisma = options?.tx ?? this.prisma;
    return prisma.ingredient.findUnique({ where: { id } });
  }

  async lockIngredient(id: string, tx: PrismaTransaction): Promise<void> {
    await tx.$queryRaw`SELECT id FROM ingredients WHERE id = ${id}::uuid FOR UPDATE`;
  }

  async findIngredientsByIds(ids: string[], branchId: string): Promise<IIngredient[]> {
    return this.prisma.ingredient.findMany({ where: { id: { in: ids }, branchId, isArchived: false } });
  }

  async createIngredient(data: IIngredientCreate, options?: { tx?: PrismaTransaction }): Promise<IIngredient> {
    const prisma = options?.tx ?? this.prisma;
    return prisma.ingredient.create({ data });
  }

  async updateIngredient(
    id: string,
    data: Partial<Pick<IIngredient, "name" | "unit" | "parLevel" | "isArchived">>,
    options?: { tx?: PrismaTransaction }
  ): Promise<IIngredient> {
    const prisma = options?.tx ?? this.prisma;
    return prisma.ingredient.update({ where: { id }, data });
  }

  async findIngredientByName(branchId: string, name: string, tx: PrismaTransaction): Promise<IIngredient | null> {
    return tx.ingredient.findUnique({ where: { branchId_name: { branchId, name } } });
  }

  async findBranch(id: string): Promise<{ id: string; restaurantId: string; name: string; isActive: boolean } | null> {
    return this.prisma.branch.findUnique({ where: { id }, select: { id: true, restaurantId: true, name: true, isActive: true } });
  }

  async findWaste(branchId: string, from: Date, to: Date): Promise<IWasteEntry[]> {
    // ponytail: capped at 5000 entries, which is years of waste for one branch; page the report past that.
    const rows = await this.prisma.stockMovement.findMany({
      where: { reason: "WASTE", createdAt: { gte: from, lt: to }, ingredient: { branchId } },
      orderBy: { createdAt: "desc" },
      take: 5000,
      select: {
        id: true,
        ingredientId: true,
        delta: true,
        wasteReason: true,
        wasteCost: true,
        note: true,
        createdAt: true,
        ingredient: { select: { name: true, unit: true } },
      },
    });
    return rows.map(r => ({
      id: r.id,
      ingredientId: r.ingredientId,
      ingredientName: r.ingredient.name,
      unit: r.ingredient.unit,
      quantity: -r.delta,
      reason: r.wasteReason ?? "OTHER",
      cost: r.wasteCost,
      note: r.note,
      createdAt: r.createdAt,
    }));
  }

  async findOpenLotDetails(ingredientId: string, tx: PrismaTransaction): Promise<IOpenLotDetail[]> {
    return tx.stockLot.findMany({
      where: { ingredientId, remaining: { gt: 0 } },
      orderBy: { receivedAt: "asc" },
      select: { id: true, remaining: true, supplier: true, cost: true, quantity: true, receivedAt: true, expiresAt: true },
    });
  }

  async applyMovement(ingredientId: string, delta: number, data: IMovementCreate, tx: PrismaTransaction): Promise<IIngredient> {
    await tx.stockMovement.create({ data: { ingredientId, delta, ...data } });
    return tx.ingredient.update({ where: { id: ingredientId }, data: { quantity: { increment: delta } } });
  }

  async createStockExpense(data: IStockExpenseCreate, tx: PrismaTransaction): Promise<void> {
    await tx.expense.create({ data });
  }

  async findSupplierName(restaurantId: string, name: string): Promise<string | null> {
    const supplier = await this.prisma.supplier.findFirst({
      where: { restaurantId, name: { equals: name.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" } },
      select: { name: true },
    });
    return supplier?.name ?? null;
  }

  async findLot(id: string, tx: PrismaTransaction): Promise<ILotForReturn | null> {
    return tx.stockLot.findUnique({
      where: { id },
      select: {
        id: true,
        ingredientId: true,
        supplier: true,
        cost: true,
        quantity: true,
        remaining: true,
        onCredit: true,
        fromTransfer: true,
      },
    });
  }

  async reduceLot(id: string, quantity: number, tx: PrismaTransaction): Promise<boolean> {
    // Conditional, so two returns at once can't both take the same stock.
    const taken = await tx.stockLot.updateMany({
      where: { id, remaining: { gte: quantity } },
      data: { remaining: { decrement: quantity } },
    });
    return taken.count === 1;
  }

  async findLotRefunded(lotId: string, tx: PrismaTransaction): Promise<number> {
    const sum = await tx.supplierReturn.aggregate({ where: { lotId }, _sum: { amount: true } });
    return sum._sum.amount ?? 0;
  }

  async findSupplierOwed(branchId: string, supplier: string, tx: PrismaTransaction): Promise<number> {
    // Same ILIKE escaping as the suppliers module: `%`, `_` and `\` in a name match literally.
    const same = { equals: supplier.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" as const };
    const [credit, offset, paid] = await Promise.all([
      tx.stockLot.aggregate({
        where: { onCredit: true, fromTransfer: false, supplier: same, ingredient: { branchId } },
        _sum: { cost: true },
      }),
      tx.supplierReturn.aggregate({ where: { branchId, supplier: same }, _sum: { owedOffset: true } }),
      tx.supplierPayment.aggregate({ where: { branchId, supplier: same }, _sum: { amount: true } }),
    ]);
    return Math.max(0, (credit._sum.cost ?? 0) - (offset._sum.owedOffset ?? 0) - (paid._sum.amount ?? 0));
  }

  async createSupplierReturn(data: ISupplierReturnCreate, tx: PrismaTransaction): Promise<string> {
    return (await tx.supplierReturn.create({ data, select: { id: true } })).id;
  }

  async findReturnableLots(ingredientId: string): Promise<IReturnableLot[]> {
    const lots = await this.prisma.stockLot.findMany({
      where: { ingredientId, remaining: { gt: 0 }, supplier: { not: null }, fromTransfer: false },
      orderBy: [{ receivedAt: "desc" }, { id: "desc" }],
      take: 20,
      select: { id: true, supplier: true, receivedAt: true, quantity: true, remaining: true, cost: true, onCredit: true },
    });
    const refunds = await this.prisma.supplierReturn.groupBy({
      by: ["lotId"],
      where: { lotId: { in: lots.map(l => l.id) } },
      _sum: { amount: true },
    });
    const refunded = new Map(refunds.map(r => [r.lotId, r._sum.amount ?? 0]));
    return lots.map(l => ({
      lotId: l.id,
      supplier: l.supplier as string,
      receivedAt: l.receivedAt,
      quantity: l.quantity,
      remaining: l.remaining,
      cost: l.cost,
      onCredit: l.onCredit,
      refunded: refunded.get(l.id) ?? 0,
    }));
  }

  async findExpiringLots(branchId: string, before: Date): Promise<IExpiringLot[]> {
    const lots = await this.prisma.stockLot.findMany({
      where: { remaining: { gt: 0 }, expiresAt: { lt: before }, ingredient: { branchId, isArchived: false } },
      orderBy: [{ expiresAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        remaining: true,
        quantity: true,
        cost: true,
        expiresAt: true,
        ingredient: { select: { id: true, name: true, unit: true } },
      },
    });
    return lots.map(l => ({
      lotId: l.id,
      ingredientId: l.ingredient.id,
      name: l.ingredient.name,
      unit: l.ingredient.unit,
      remaining: l.remaining,
      expiresOn: (l.expiresAt as Date).toISOString().slice(0, 10),
      value: l.cost && l.quantity ? Math.round((l.cost * l.remaining) / l.quantity) : null,
    }));
  }

  async createLot(data: ILotCreate, tx: PrismaTransaction): Promise<string> {
    return (await tx.stockLot.create({ data: { ...data, remaining: data.quantity }, select: { id: true } })).id;
  }

  async findOpenLots(ingredientId: string, tx: PrismaTransaction): Promise<IOpenLot[]> {
    return tx.stockLot.findMany({
      where: { ingredientId, remaining: { gt: 0 } },
      orderBy: { receivedAt: "asc" },
      select: { id: true, remaining: true },
    });
  }

  async closeOpenLots(ingredientId: string, tx: PrismaTransaction): Promise<void> {
    await tx.stockLot.updateMany({ where: { ingredientId, remaining: { gt: 0 } }, data: { remaining: 0 } });
  }

  async clearRecipeLines(ingredientId: string, tx: PrismaTransaction): Promise<void> {
    await tx.recipeLine.deleteMany({ where: { ingredientId } });
  }

  async applyLotUse(allocations: ILotAllocation[], orderItemId: string | undefined, tx: PrismaTransaction): Promise<void> {
    for (const { lotId, quantity } of allocations) {
      await tx.stockLot.update({ where: { id: lotId }, data: { remaining: { decrement: quantity } } });
      if (orderItemId) await tx.lotConsumption.create({ data: { lotId, orderItemId, quantity } });
    }
  }

  async releaseOrderItemUse(orderItemId: string, tx: PrismaTransaction): Promise<string[]> {
    const movements = await tx.stockMovement.findMany({
      where: { reason: "ORDER", orderItemId },
      select: { ingredientId: true, delta: true },
    });
    for (const { ingredientId, delta } of movements) {
      await tx.ingredient.update({ where: { id: ingredientId }, data: { quantity: { decrement: delta } } });
    }
    const uses = await tx.lotConsumption.findMany({ where: { orderItemId }, select: { lotId: true, quantity: true } });
    for (const { lotId, quantity } of uses) {
      await tx.stockLot.update({ where: { id: lotId }, data: { remaining: { increment: quantity } } });
    }
    await tx.lotConsumption.deleteMany({ where: { orderItemId } });
    await tx.stockMovement.deleteMany({ where: { reason: "ORDER", orderItemId } });
    return [...new Set(movements.map(m => m.ingredientId))];
  }

  async findLotUses(branchId: string, since: Date): Promise<ILotUse[]> {
    const rows = await this.prisma.lotConsumption.findMany({
      where: { createdAt: { gte: since }, lot: { ingredient: { branchId } } },
      select: {
        lotId: true,
        lot: {
          select: {
            supplier: true,
            receivedAt: true,
            remaining: true,
            fromTransfer: true,
            ingredient: { select: { id: true, name: true } },
          },
        },
        orderItemId: true,
      },
    });
    const items = await this.prisma.orderItem.findMany({
      where: { id: { in: [...new Set(rows.map(r => r.orderItemId))] } },
      select: { id: true, orderId: true, dishId: true },
    });
    const itemById = new Map(items.map(item => [item.id, item]));
    return rows.flatMap(row => {
      const item = itemById.get(row.orderItemId);
      if (!item) return [];
      return [
        {
          lotId: row.lotId,
          ingredientId: row.lot.ingredient.id,
          ingredientName: row.lot.ingredient.name,
          supplier: row.lot.supplier,
          receivedAt: row.lot.receivedAt,
          canReturn: Boolean(row.lot.supplier) && !row.lot.fromTransfer && row.lot.remaining > 0,
          orderId: item.orderId,
          dishId: item.dishId,
        },
      ];
    });
  }

  async findReviewScores(restaurantId: string, orderIds: string[], dishIds: string[]): Promise<IReviewScores[]> {
    if (orderIds.length === 0) return [];
    return this.prisma.dishReview.findMany({
      where: { restaurantId, isHidden: false, orderId: { in: orderIds }, dishId: { in: dishIds } },
      select: { orderId: true, dishId: true, taste: true, overall: true },
    });
  }

  async findUsage(branchId: string, since: Date): Promise<Map<string, IUsage[]>> {
    const rows = await this.prisma.stockMovement.findMany({
      // Manual use counts as demand only when it was for a dish; waste and staff meals are not.
      where: {
        OR: [{ reason: "ORDER" }, { reason: "MANUAL_USE", dishId: { not: null } }],
        createdAt: { gte: since },
        ingredient: { branchId, isArchived: false },
      },
      select: { ingredientId: true, delta: true, createdAt: true },
    });
    const byIngredient = new Map<string, IUsage[]>();
    for (const row of rows) {
      const list = byIngredient.get(row.ingredientId) ?? [];
      list.push({ at: row.createdAt, quantity: -row.delta });
      byIngredient.set(row.ingredientId, list);
    }
    return byIngredient;
  }

  async findIngredientSummary(ingredientId: string, since: Date): Promise<Omit<IIngredientSummary, "days">> {
    const recent = { ingredientId, createdAt: { gte: since } };
    const [moreIn, lessOut, last, lot] = await Promise.all([
      this.prisma.stockMovement.aggregate({ where: { ...recent, delta: { gt: 0 } }, _sum: { delta: true } }),
      this.prisma.stockMovement.aggregate({ where: { ...recent, delta: { lt: 0 } }, _sum: { delta: true } }),
      this.prisma.stockMovement.findFirst({
        where: { ingredientId },
        orderBy: { createdAt: "desc" },
        select: { reason: true, delta: true, note: true, createdAt: true },
      }),
      this.prisma.stockLot.findFirst({
        where: { ingredientId, OR: [{ supplier: { not: null } }, { cost: { not: null } }] },
        orderBy: { receivedAt: "desc" },
        select: { supplier: true, cost: true, quantity: true, receivedAt: true },
      }),
    ]);
    return {
      stockIn: moreIn._sum.delta ?? 0,
      stockOut: -(lessOut._sum.delta ?? 0),
      lastMovement: last ? { reason: last.reason, delta: last.delta, note: last.note, at: last.createdAt } : null,
      lastPurchase: lot ? { supplier: lot.supplier, cost: lot.cost, quantity: lot.quantity, at: lot.receivedAt } : null,
    };
  }

  async findPurchases(ingredientId: string, limit: number): Promise<IPurchase[]> {
    const rows = await this.prisma.stockMovement.findMany({
      where: { ingredientId, reason: { in: ["DELIVERY", "RETURN"] } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit,
      select: { id: true, createdAt: true, reason: true, supplier: true, delta: true, cost: true },
    });
    return rows.map(r => ({
      id: r.id,
      at: r.createdAt,
      kind: r.reason === "RETURN" ? ("return" as const) : ("delivery" as const),
      supplier: r.supplier,
      quantity: r.delta,
      cost: r.cost,
    }));
  }

  async findConsumption(branchId: string, query: IConsumptionQuery): Promise<IConsumptionPage> {
    const matches: Record<ConsumptionSource, Prisma.StockMovementWhereInput> = {
      order: { reason: "ORDER", orderItemId: { not: null } },
      manual: { reason: "MANUAL_USE" },
      waste: { reason: "WASTE" },
    };
    const shared: Prisma.StockMovementWhereInput = {
      ingredient: { branchId },
      ...(query.ingredientId && { ingredientId: query.ingredientId }),
      ...((query.from || query.to) && { createdAt: { ...(query.from && { gte: query.from }), ...(query.to && { lt: query.to }) } }),
    };
    const where: Prisma.StockMovementWhereInput = { ...shared, OR: query.source ? [matches[query.source]] : Object.values(matches) };

    const [total, grouped, movements] = await Promise.all([
      this.prisma.stockMovement.count({ where }),
      // Counted without the source filter, so each tab can say what it would show.
      this.prisma.stockMovement.groupBy({ by: ["reason"], where: { ...shared, OR: Object.values(matches) }, _count: { _all: true } }),
      this.prisma.stockMovement.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: {
          id: true,
          ingredientId: true,
          delta: true,
          createdAt: true,
          reason: true,
          orderItemId: true,
          dishId: true,
          note: true,
          wasteReason: true,
          wasteCost: true,
          createdBy: true,
          ingredient: { select: { name: true, unit: true } },
        },
      }),
    ]);

    const [orderItems, dishNames, users] = await Promise.all([
      this.prisma.orderItem.findMany({
        where: { id: { in: movements.flatMap(m => (m.orderItemId ? [m.orderItemId] : [])) } },
        select: { id: true, dishNameSnapshot: true, quantity: true },
      }),
      this.findDishNames(movements.flatMap(m => (m.dishId ? [m.dishId] : []))),
      this.prisma.user.findMany({
        where: { id: { in: [...new Set(movements.flatMap(m => (m.createdBy ? [m.createdBy] : [])))] } },
        select: { id: true, name: true },
      }),
    ]);
    const itemById = new Map(orderItems.map(item => [item.id, item]));
    const userName = new Map(users.map(user => [user.id, user.name]));
    const count = (reason: "ORDER" | "MANUAL_USE" | "WASTE") => grouped.find(g => g.reason === reason)?._count._all ?? 0;

    return {
      total,
      page: query.page,
      pageSize: query.pageSize,
      counts: { order: count("ORDER"), manual: count("MANUAL_USE"), waste: count("WASTE") },
      items: movements.map(m => {
        const item = m.orderItemId ? itemById.get(m.orderItemId) : undefined;
        const source: ConsumptionSource = m.reason === "WASTE" ? "waste" : m.reason === "MANUAL_USE" ? "manual" : "order";
        return {
          id: m.id,
          at: m.createdAt,
          ingredientId: m.ingredientId,
          ingredientName: m.ingredient.name,
          unit: m.ingredient.unit,
          quantity: -m.delta,
          source,
          dishName:
            source === "order"
              ? (item?.dishNameSnapshot ?? "Removed dish")
              : source === "manual" && m.dishId
                ? (dishNames.get(m.dishId) ?? "Removed dish")
                : null,
          portions: source === "order" ? (item?.quantity ?? null) : null,
          note: m.note,
          wasteReason: m.wasteReason,
          wasteCost: m.wasteCost,
          byName: m.createdBy ? (userName.get(m.createdBy) ?? null) : null,
        };
      }),
    };
  }

  async findIngredientUsage(ingredientId: string, page: number, pageSize: number): Promise<IUsagePage> {
    const where = {
      ingredientId,
      OR: [{ reason: "ORDER" as const, orderItemId: { not: null } }, { reason: "MANUAL_USE" as const }, { reason: "WASTE" as const }],
    };
    const [total, movements] = await Promise.all([
      this.prisma.stockMovement.count({ where }),
      this.prisma.stockMovement.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: { id: true, delta: true, createdAt: true, reason: true, orderItemId: true, dishId: true, note: true, wasteReason: true },
      }),
    ]);
    const [orderItems, dishNames] = await Promise.all([
      this.prisma.orderItem.findMany({
        where: { id: { in: movements.flatMap(m => (m.orderItemId ? [m.orderItemId] : [])) } },
        select: { id: true, dishNameSnapshot: true, quantity: true },
      }),
      this.findDishNames(movements.flatMap(m => (m.dishId ? [m.dishId] : []))),
    ]);
    const itemById = new Map(orderItems.map(item => [item.id, item]));
    return {
      total,
      page,
      pageSize,
      items: movements.map(m => {
        if (m.reason === "WASTE") {
          return {
            id: m.id,
            at: m.createdAt,
            dishName: null,
            source: "manual" as const,
            note: `Thrown away (${(m.wasteReason ?? "OTHER").toLowerCase()})${m.note ? `: ${m.note}` : ""}`,
            portions: null,
            quantity: -m.delta,
          };
        }
        if (m.reason === "MANUAL_USE") {
          return {
            id: m.id,
            at: m.createdAt,
            dishName: m.dishId ? (dishNames.get(m.dishId) ?? "Removed dish") : null,
            source: "manual" as const,
            note: m.note,
            portions: null,
            quantity: -m.delta,
          };
        }
        const item = m.orderItemId ? itemById.get(m.orderItemId) : undefined;
        return {
          id: m.id,
          at: m.createdAt,
          dishName: item?.dishNameSnapshot ?? "Removed dish",
          source: "order" as const,
          note: "",
          portions: item?.quantity ?? 0,
          quantity: -m.delta,
        };
      }),
    };
  }

  async findDishNames(ids: string[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const dishes = await this.prisma.dish.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true } });
    return new Map(dishes.map(dish => [dish.id, dish.name]));
  }

  async findLastPurchases(branchId: string): Promise<Map<string, ILastPurchase>> {
    const lots = await this.prisma.stockLot.findMany({
      where: { supplier: { not: null }, ingredient: { branchId } },
      orderBy: { receivedAt: "desc" },
      distinct: ["ingredientId"],
      select: { ingredientId: true, supplier: true, cost: true, quantity: true },
    });
    return new Map(lots.map(lot => [lot.ingredientId, { ...lot, supplier: lot.supplier as string }]));
  }

  async findBranchTimezone(branchId: string): Promise<string> {
    const branch = await this.prisma.branch.findUnique({ where: { id: branchId }, select: { timezone: true } });
    return branch?.timezone ?? "Asia/Kathmandu";
  }

  async findUnitCosts(branchId: string): Promise<Map<string, IUnitCost>> {
    // ponytail: reads every priced lot to keep the newest two per ingredient; fine until lots pile up, then window it.
    const lots = await this.prisma.stockLot.findMany({
      where: { cost: { not: null }, quantity: { gt: 0 }, ingredient: { branchId } },
      orderBy: { receivedAt: "desc" },
      select: { ingredientId: true, cost: true, quantity: true },
    });
    const costs = new Map<string, IUnitCost>();
    for (const lot of lots) {
      const unit = unitCostOfLot(lot.cost as number, lot.quantity);
      const seen = costs.get(lot.ingredientId);
      if (!seen) costs.set(lot.ingredientId, { unit, previous: null });
      else if (seen.previous === null) seen.previous = unit;
    }
    return costs;
  }

  async findDishRecipes(branchId: string): Promise<IDishRecipe[]> {
    const dishes = await this.prisma.dish.findMany({
      where: { branchId, isArchived: false, recipeLines: { some: {} } },
      select: {
        id: true,
        name: true,
        price: true,
        variants: { where: { isArchived: false }, select: { id: true, name: true, price: true } },
        recipeLines: {
          select: { ingredientId: true, variantId: true, addOnId: true, quantity: true, ingredient: { select: { name: true } } },
        },
      },
    });
    return dishes.map(dish => {
      const line = (l: (typeof dish.recipeLines)[number]) => ({
        ingredientId: l.ingredientId,
        ingredientName: l.ingredient.name,
        quantity: l.quantity,
      });
      return {
        id: dish.id,
        name: dish.name,
        price: dish.price,
        variants: dish.variants,
        baseLines: dish.recipeLines.filter(l => !l.variantId && !l.addOnId).map(line),
        variantLines: dish.recipeLines.filter(l => l.variantId).map(l => ({ ...line(l), variantId: l.variantId as string })),
      };
    });
  }

  async findDishInBranch(dishId: string, branchId: string): Promise<{ id: string; kind: DishKind } | null> {
    return this.prisma.dish.findFirst({ where: { id: dishId, branchId }, select: { id: true, kind: true } });
  }

  async findRecipeLines(dishId: string, options?: { tx?: PrismaTransaction }): Promise<IRecipeLine[]> {
    const prisma = options?.tx ?? this.prisma;
    return prisma.recipeLine.findMany({ where: { dishId } });
  }

  async findAutoConsumeSettings(
    dishId: string,
    tx: PrismaTransaction
  ): Promise<{ restaurantId: string; dish: boolean | null; branch: boolean | null; restaurant: boolean } | null> {
    const dish = await tx.dish.findUnique({
      where: { id: dishId },
      select: {
        restaurantId: true,
        autoConsumeStock: true,
        branch: { select: { autoConsumeStock: true } },
        restaurant: { select: { autoConsumeStock: true } },
      },
    });
    return (
      dish && {
        restaurantId: dish.restaurantId,
        dish: dish.autoConsumeStock,
        branch: dish.branch.autoConsumeStock,
        restaurant: dish.restaurant.autoConsumeStock,
      }
    );
  }

  async findRecipeRules(dishId: string, tx: PrismaTransaction): Promise<IRecipeLineRule[]> {
    return tx.recipeLine.findMany({ where: { dishId }, select: { ingredientId: true, variantId: true, addOnId: true, quantity: true } });
  }

  async replaceRecipe(dishId: string, lines: IRecipeLineRule[]): Promise<IRecipeLine[]> {
    await this.prisma.$transaction([
      this.prisma.recipeLine.deleteMany({ where: { dishId } }),
      this.prisma.recipeLine.createMany({ data: lines.map(line => ({ ...line, dishId })) }),
    ]);
    return this.findRecipeLines(dishId);
  }

  async findDishesUsingBase(branchId: string, ingredientIds: string[], tx: PrismaTransaction): Promise<IDishStock[]> {
    const dishes = await tx.dish.findMany({
      where: {
        branchId,
        isArchived: false,
        recipeLines: { some: { ingredientId: { in: ingredientIds }, variantId: null, addOnId: null } },
      },
      select: {
        id: true,
        isAvailable: true,
        autoSoldOut: true,
        recipeLines: {
          where: { variantId: null, addOnId: null },
          select: { quantity: true, ingredient: { select: { quantity: true } } },
        },
      },
    });
    return dishes.map(({ recipeLines, ...dish }) => ({ ...dish, baseLines: recipeLines }));
  }

  async setDishAvailability(dishId: string, data: { isAvailable: boolean; autoSoldOut: boolean }, tx: PrismaTransaction): Promise<void> {
    await tx.dish.update({ where: { id: dishId }, data });
  }
}

export default InventoryRepositoryImpl;
