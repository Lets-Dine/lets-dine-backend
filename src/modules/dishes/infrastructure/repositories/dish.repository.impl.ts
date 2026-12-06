import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { buildPaginationQuery } from "../../../../common/helpers";
import { PaginatedResponse } from "../../../../common/interfaces";
import { PrismaService, PrismaTransaction } from "../../../../common/prisma";
import { TOP_TAGS_LIMIT } from "../../domain/constants/merchandising";
import { IComboComponent, IDish } from "../../domain/interfaces/dish.interface";
import { IDishStats } from "../../domain/interfaces/dish-stats.interface";
import { IDishWithStats } from "../../domain/interfaces/dish-with-stats.interface";
import {
  DishFetchOptions,
  DishRepository,
  IDishCreate,
  IDishesFetchOptions,
  IDishesFetchQuery,
  IDishesWithStatsOptions,
  IDishUpdate,
} from "../../domain/repositories/dish.repository";
import { DishOptions } from "../../domain/utils/combo.util";
import { dishBadges } from "../../domain/utils/dish-ranking.util";

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_WINDOW_DAYS = 30;

type DishWithStatsRow = IDish & { stats: IDishStats };

@Injectable()
class DishRepositoryImpl implements DishRepository {
  constructor(private prisma: PrismaService) {}

  async $transaction<T>(fn: (tx: PrismaTransaction) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(fn);
  }

  async findById(id: string, options?: DishFetchOptions): Promise<IDish | null> {
    const prisma = options?.tx ?? this.prisma;
    return prisma.dish.findUnique({ where: { id } });
  }

  async findBySlug(branchId: string, slug: string, options?: DishFetchOptions): Promise<IDish | null> {
    const prisma = options?.tx ?? this.prisma;
    return prisma.dish.findUnique({ where: { branchId_slug: { branchId, slug } } });
  }

  async findManyByIds(ids: string[], options?: DishFetchOptions): Promise<IDish[]> {
    if (ids.length === 0) return [];
    const prisma = options?.tx ?? this.prisma;
    return prisma.dish.findMany({ where: { id: { in: ids } } });
  }

  async create(data: IDishCreate, options?: { tx?: PrismaTransaction; actorId?: string }): Promise<IDish> {
    const prisma = options?.tx ?? this.prisma;
    return prisma.dish.create({ data: { ...data, createdBy: options?.actorId, updatedBy: options?.actorId } });
  }

  async update(id: string, data: IDishUpdate, options?: { tx?: PrismaTransaction; actorId?: string }): Promise<IDish> {
    const prisma = options?.tx ?? this.prisma;
    return prisma.dish.update({ where: { id }, data: { ...data, updatedBy: options?.actorId } });
  }

  async findComponents(comboIds: string[], options?: DishFetchOptions): Promise<Map<string, IComboComponent[]>> {
    const parts = new Map<string, IComboComponent[]>();
    if (comboIds.length === 0) return parts;
    const prisma = options?.tx ?? this.prisma;
    const rows = await prisma.comboItem.findMany({
      where: { comboId: { in: comboIds } },
      include: { component: true },
      orderBy: [{ slot: "asc" }, { createdAt: "asc" }],
    });
    const [variants, addOns] = await Promise.all([
      prisma.dishVariant.findMany({ where: { id: { in: rows.flatMap(row => (row.variantId ? [row.variantId] : [])) } } }),
      prisma.addOn.findMany({ where: { id: { in: rows.flatMap(row => row.addOnIds) } } }),
    ]);
    const variantById = new Map(variants.map(variant => [variant.id, variant]));
    const addOnById = new Map(addOns.map(addOn => [addOn.id, addOn]));
    for (const { comboId, slot, quantity, variantId, addOnIds, component } of rows) {
      const variant = variantId ? variantById.get(variantId) : undefined;
      const chosen = addOnIds.map(id => addOnById.get(id));
      const list = parts.get(comboId) ?? [];
      list.push({
        slot,
        dishId: component.id,
        name: component.name,
        quantity,
        station: component.station,
        variantId,
        variantName: variant?.name ?? null,
        addOnIds,
        addOnNames: chosen.flatMap(addOn => (addOn ? [addOn.name] : [])),
        price: (variant ? variant.price : component.price) + chosen.reduce((sum, addOn) => sum + (addOn?.price ?? 0), 0),
        // A variant or add-on that is gone, archived or off sells nothing, so it holds the whole combo back like an unavailable dish.
        isAvailable:
          component.isAvailable &&
          !component.isArchived &&
          (!variantId || (!!variant && variant.isAvailable && !variant.isArchived)) &&
          chosen.every(addOn => !!addOn && addOn.isAvailable && !addOn.isArchived),
        isArchived: component.isArchived,
      });
      parts.set(comboId, list);
    }
    return parts;
  }

  async setComponents(
    comboId: string,
    parts: { slot?: number; dishId: string; quantity: number; variantId?: string | null; addOnIds?: string[] }[],
    options?: { tx?: PrismaTransaction }
  ): Promise<void> {
    const prisma = options?.tx ?? this.prisma;
    await prisma.comboItem.deleteMany({ where: { comboId } });
    await prisma.comboItem.createMany({
      data: parts.map((part, index) => ({
        comboId,
        componentDishId: part.dishId,
        slot: part.slot ?? index,
        quantity: part.quantity,
        variantId: part.variantId ?? null,
        addOnIds: part.addOnIds ?? [],
      })),
    });
  }

  async findOptionsByDish(dishIds: string[], options?: DishFetchOptions): Promise<Map<string, DishOptions>> {
    const prisma = options?.tx ?? this.prisma;
    const [variants, links] = await Promise.all([
      prisma.dishVariant.findMany({
        where: { dishId: { in: dishIds }, isArchived: false },
        select: { id: true, dishId: true, isAvailable: true },
      }),
      prisma.dishAddOn.findMany({ where: { dishId: { in: dishIds } }, select: { dishId: true, addOnId: true } }),
    ]);
    const byDish = new Map<string, DishOptions>(dishIds.map(id => [id, { variants: [], addOnIds: [] }]));
    for (const variant of variants) byDish.get(variant.dishId)?.variants.push({ id: variant.id, isAvailable: variant.isAvailable });
    for (const link of links) byDish.get(link.dishId)?.addOnIds.push(link.addOnId);
    return byDish;
  }

  async findCombosUsing(dishId: string, options?: DishFetchOptions): Promise<IDish[]> {
    const prisma = options?.tx ?? this.prisma;
    return prisma.dish.findMany({ where: { isArchived: false, comboItems: { some: { componentDishId: dishId } } } });
  }

  async fetchAll(query: IDishesFetchQuery, options?: IDishesFetchOptions): Promise<PaginatedResponse<IDish>> {
    const prisma = options?.tx ?? this.prisma;
    const { orderBy, ...paginationQuery } = buildPaginationQuery<"name" | "price" | "sortOrder" | "createdAt">(options ?? {});

    const where: Prisma.DishWhereInput = {
      ...(query.restaurantId && { restaurantId: query.restaurantId }),
      ...(query.branchId && { branchId: query.branchId }),
      ...(query.categoryId && { categoryId: query.categoryId }),
      ...(query.ids && { id: { in: query.ids } }),
      ...(query.isAvailable !== undefined && { isAvailable: query.isAvailable }),
      ...(query.isArchived !== undefined && { isArchived: query.isArchived }),
      ...(query.isFeatured !== undefined && { isFeatured: query.isFeatured }),
      ...(query.kind && { kind: query.kind }),
      ...(query.keyword && {
        OR: [
          { name: { contains: query.keyword, mode: "insensitive" as const } },
          { description: { contains: query.keyword, mode: "insensitive" as const } },
        ],
      }),
    };

    const [rows, count] = await Promise.all([
      options?.returnData === false
        ? Promise.resolve([])
        : prisma.dish.findMany({
            where,
            ...paginationQuery,
            orderBy: orderBy ?? [{ sortOrder: "asc" }, { name: "asc" }],
          }),
      options?.returnCount === false ? Promise.resolve(-1) : prisma.dish.count({ where }),
    ]);

    return { rows, count: count ?? 0 };
  }

  /**
   * The ORM path (`fetchAll` + `DishStatsService.attach`) is a dish query
   * followed by six review/order aggregate queries fanned out across every
   * dish on the menu. This is the diner-facing menu's hottest read, so it
   * goes straight to SQL instead: one query per restaurant, with each dish's
   * review stats, order velocity and top tags folded in via lateral joins
   * rather than fetched separately and stitched together in JS.
   */
  async findAllWithStats(query: IDishesFetchQuery, options?: IDishesWithStatsOptions): Promise<IDishWithStats[]> {
    const prisma = options?.tx ?? this.prisma;
    const windowDays = options?.windowDays ?? DEFAULT_WINDOW_DAYS;
    const now = new Date();
    const windowStart = new Date(now.getTime() - windowDays * DAY_MS);
    const previousWindowStart = new Date(now.getTime() - 2 * windowDays * DAY_MS);

    const conditions = [Prisma.sql`1 = 1`];
    if (query.restaurantId) conditions.push(Prisma.sql`d.restaurant_id = ${query.restaurantId}::uuid`);
    if (query.branchId) conditions.push(Prisma.sql`d.branch_id = ${query.branchId}::uuid`);
    if (query.categoryId) conditions.push(Prisma.sql`d.category_id = ${query.categoryId}::uuid`);
    if (query.ids?.length) conditions.push(Prisma.sql`d.id IN (${Prisma.join(query.ids.map(id => Prisma.sql`${id}::uuid`))})`);
    if (query.isAvailable !== undefined) conditions.push(Prisma.sql`d.is_available = ${query.isAvailable}`);
    if (query.isArchived !== undefined) conditions.push(Prisma.sql`d.is_archived = ${query.isArchived}`);
    if (query.isFeatured !== undefined) conditions.push(Prisma.sql`d.is_featured = ${query.isFeatured}`);
    if (query.kind) conditions.push(Prisma.sql`d.kind = ${query.kind}::"DishKind"`);
    if (query.keyword) {
      const like = `%${query.keyword}%`;
      conditions.push(Prisma.sql`(d.name ILIKE ${like} OR d.description ILIKE ${like})`);
    }

    const rows = await prisma.$queryRaw<DishWithStatsRow[]>`
      SELECT
        d.id,
        d.restaurant_id  AS "restaurantId",
        d.branch_id      AS "branchId",
        d.category_id    AS "categoryId",
        d.name,
        d.slug,
        d.description,
        d.image_url      AS "imageUrl",
        d.price,
        d.kind           AS "kind",
        -- A combo can only be sold while it has parts and every part can be.
        (d.is_available
          AND (d.kind = 'SINGLE'::"DishKind" OR EXISTS (SELECT 1 FROM combo_items ci WHERE ci.combo_id = d.id))
          -- every slot needs at least one option that can be made
          AND NOT EXISTS (
            SELECT 1 FROM combo_items ci JOIN dishes cd ON cd.id = ci.component_dish_id
            WHERE ci.combo_id = d.id
            GROUP BY ci.slot
            HAVING NOT BOOL_OR(cd.is_available AND NOT cd.is_archived)
          )) AS "isAvailable",
        d.auto_consume_stock AS "autoConsumeStock",
        d.is_archived    AS "isArchived",
        d.is_featured    AS "isFeatured",
        d.sort_order     AS "sortOrder",
        d.spice_level    AS "spiceLevel",
        d.dietary_type   AS "dietaryType",
        d.station        AS "station",
        d.created_at     AS "createdAt",
        d.updated_at     AS "updatedAt",
        json_build_object(
          'ratingCount',   reviews.rating_count,
          'avgRating',     reviews.avg_rating,
          'taste',         reviews.avg_taste,
          'portion',       reviews.avg_portion,
          'value',         reviews.avg_value,
          'recommendRate', CASE WHEN reviews.rating_count > 0
                                 THEN reviews.recommend_count::float / reviews.rating_count
                                 ELSE NULL END,
          'distribution',  reviews.distribution,
          'orders30d',     COALESCE(orders_current.units, 0),
          'ordersPrev30d', COALESCE(orders_previous.units, 0),
          'topTags',       COALESCE(tags.top_tags, '[]'::json)
        ) AS stats
      FROM dishes d
      -- dish_reviews has an index on (dishId); the aggregate always returns exactly
      -- one row per dish (COUNT/ARRAY default to 0, only AVG is NULL on no reviews).
      LEFT JOIN LATERAL (
        SELECT
          COUNT(*)::int                                  AS rating_count,
          ROUND(AVG(r.overall)::numeric, 2)::float        AS avg_rating,
          ROUND(AVG(r.taste)::numeric, 2)::float          AS avg_taste,
          ROUND(AVG(r.portion)::numeric, 2)::float        AS avg_portion,
          ROUND(AVG(r.value)::numeric, 2)::float          AS avg_value,
          COUNT(*) FILTER (WHERE r.would_order_again)::int AS recommend_count,
          ARRAY[
            COUNT(*) FILTER (WHERE r.overall = 1),
            COUNT(*) FILTER (WHERE r.overall = 2),
            COUNT(*) FILTER (WHERE r.overall = 3),
            COUNT(*) FILTER (WHERE r.overall = 4),
            COUNT(*) FILTER (WHERE r.overall = 5)
          ]::int[]                                        AS distribution
        FROM dish_reviews r
        WHERE r.dish_id = d.id AND r.is_hidden = false
      ) reviews ON true
      -- order_items has an index on (dishId); joining to orders by its primary key
      -- keeps this an index scan on the dish side, not a sequential scan on orders.
      LEFT JOIN LATERAL (
        SELECT SUM(oi.quantity)::int AS units
        FROM order_items oi
        JOIN orders o ON o.id = oi.order_id
        WHERE oi.dish_id = d.id
          AND o.status <> 'CANCELLED'::"OrderStatus"
          AND o.created_at >= ${windowStart}
      ) orders_current ON true
      LEFT JOIN LATERAL (
        SELECT SUM(oi.quantity)::int AS units
        FROM order_items oi
        JOIN orders o ON o.id = oi.order_id
        WHERE oi.dish_id = d.id
          AND o.status <> 'CANCELLED'::"OrderStatus"
          AND o.created_at >= ${previousWindowStart}
          AND o.created_at < ${windowStart}
      ) orders_previous ON true
      LEFT JOIN LATERAL (
        SELECT json_agg(ranked) AS top_tags
        FROM (
          SELECT json_build_object('tag', t.label, 'count', COUNT(*)) AS ranked
          FROM dish_review_tags rt
          JOIN dish_reviews r2 ON r2.id = rt.review_id
          JOIN dish_tags t ON t.id = rt.tag_id
          WHERE r2.dish_id = d.id AND r2.is_hidden = false
          GROUP BY t.label
          ORDER BY COUNT(*) DESC, t.label ASC
          LIMIT ${TOP_TAGS_LIMIT}
        ) ranked
      ) tags ON true
      WHERE ${Prisma.join(conditions, " AND ")}
      ORDER BY d.sort_order ASC, d.name ASC
    `;

    // addOnIds/variants are resolved and filled in by the calling use-case (each needs a
    // separate lookup this raw query doesn't do); left empty here just to satisfy the row shape.
    const parts = await this.findComponents(
      rows.filter(row => row.kind === "COMBO").map(row => row.id),
      { tx: options?.tx }
    );
    return rows.map(row => ({ ...row, components: parts.get(row.id), badges: dishBadges(row, row.stats), addOnIds: [], variants: [] }));
  }
}

export default DishRepositoryImpl;
