import { Injectable } from "@nestjs/common";
import { OrderItemStatus, Prisma } from "@prisma/client";
import { ConflictException } from "../../../../common/exceptions";
import { buildPaginationQuery } from "../../../../common/helpers";
import { PaginatedResponse } from "../../../../common/interfaces";
import { PrismaService, PrismaTransaction } from "../../../../common/prisma";
import { ORDER_ERROR_MESSAGES } from "../../domain/constants";
import { ComboSnapshotPart } from "../../../dishes/domain/utils/combo.util";
import { IOrderWithItems } from "../../domain/interfaces/order.interface";
import {
  IOrderCreate,
  IOrderItemSyncChanges,
  IOrdersFetchOptions,
  IOrdersFetchQuery,
  IOrderTotalsUpdate,
  IOrderUpdate,
  OrderFetchOptions,
  OrderRepository,
} from "../../domain/repositories/order.repository";
import { dispatchKey } from "../../domain/utils/delivery-bill.util";
import { OPEN_ORDER_STATUSES } from "../../domain/utils/order-status.util";

const FIRST_REFERENCE = 1000;

/**
 * `reviews` is included purely as a projection of this order's own reviews —
 * which of its dishes have been rated (§10). It is read, never written, here.
 */
const ORDER_INCLUDE = {
  items: { orderBy: { createdAt: "asc" as const }, include: { addOns: true } },
  table: { select: { name: true } },
  // Floor orders only — `floorId` is a direct column on `orders` (§16b), so the
  // floor's own display name is one join away, no longer through the session.
  floor: { select: { name: true } },
  // The linked repeat customer, if any — lets a ticket say who it is for, not just where it goes.
  customer: { select: { name: true, phone: true } },
  reviews: { select: { dishId: true } },
  // Whether the visit it belongs to has been closed — a table order left unpaid then can only be billed on its own.
  session: { select: { endedAt: true } },
} satisfies Prisma.OrderInclude;

type OrderRow = Prisma.OrderGetPayload<{ include: typeof ORDER_INCLUDE }>;

@Injectable()
class OrderRepositoryImpl implements OrderRepository {
  constructor(private prisma: PrismaService) {}

  async $transaction<T>(fn: (tx: PrismaTransaction) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(fn);
  }

  async findById(id: string, options?: OrderFetchOptions): Promise<IOrderWithItems | null> {
    const prisma = options?.tx ?? this.prisma;
    const order = await prisma.order.findUnique({ where: { id }, include: ORDER_INCLUDE });
    return order ? this.toOrder(order) : null;
  }

  async findByIdempotencyKey(key: string, options?: OrderFetchOptions): Promise<IOrderWithItems | null> {
    const prisma = options?.tx ?? this.prisma;
    const order = await prisma.order.findUnique({ where: { idempotencyKey: key }, include: ORDER_INCLUDE });
    return order ? this.toOrder(order) : null;
  }

  async nextReference(branchId: string, options?: OrderFetchOptions): Promise<string> {
    const prisma = options?.tx ?? this.prisma;
    const placed = await prisma.order.count({ where: { branchId } });
    return `#${FIRST_REFERENCE + placed + 1}`;
  }

  async create(data: IOrderCreate, options?: { tx?: PrismaTransaction }): Promise<IOrderWithItems> {
    const prisma = options?.tx ?? this.prisma;
    const { items, ...order } = data;

    const created = await prisma.order.create({
      data: {
        ...order,
        reference: await this.nextReference(order.branchId, options),
        items: {
          create: items.map(({ addOns, ...item }) => ({
            ...item,
            notes: item.notes ?? "",
            addOns: addOns?.length ? { create: addOns } : undefined,
          })),
        },
      },
      include: ORDER_INCLUDE,
    });

    return this.toOrder(created);
  }

  async update(id: string, data: IOrderUpdate, options?: { tx?: PrismaTransaction; actorId?: string }): Promise<IOrderWithItems> {
    const prisma = options?.tx ?? this.prisma;
    const order = await prisma.order.update({
      where: { id },
      data: { ...data, updatedBy: options?.actorId },
      include: ORDER_INCLUDE,
    });
    return this.toOrder(order);
  }

  async fetchAll(query: IOrdersFetchQuery, options?: IOrdersFetchOptions): Promise<PaginatedResponse<IOrderWithItems>> {
    const prisma = options?.tx ?? this.prisma;
    const { orderBy, ...paginationQuery } = buildPaginationQuery<"createdAt" | "total" | "status">(options ?? {});

    const where: Prisma.OrderWhereInput = {
      ...(query.restaurantId && { restaurantId: query.restaurantId }),
      ...(query.branchId && { branchId: query.branchId }),
      ...(query.sessionId && { sessionId: query.sessionId }),
      ...(query.tableId && { tableId: query.tableId }),
      ...(query.customerId && { customerId: query.customerId }),
      ...(query.orderType && { orderType: query.orderType }),
      ...(query.statuses?.length && { status: { in: query.statuses } }),
      ...((query.from || query.to) && {
        createdAt: { ...(query.from && { gte: query.from }), ...(query.to && { lte: query.to }) },
      }),
    };

    const [rows, count] = await Promise.all([
      options?.returnData === false
        ? Promise.resolve([])
        : prisma.order.findMany({
            where,
            include: ORDER_INCLUDE,
            ...paginationQuery,
            orderBy: orderBy ?? { createdAt: "desc" },
          }),
      options?.returnCount === false ? Promise.resolve(-1) : prisma.order.count({ where }),
    ]);

    return { rows: rows.map(row => this.toOrder(row)), count: count ?? 0 };
  }

  /**
   * The ORM path (`fetchAll` with `include`) issues a query per relation per
   * page of orders. A session's order list is read on a hot path — the diner
   * polling their own tab, staff opening a table's bill — so this goes
   * straight to SQL instead: one query, items and reviewed-dish ids folded in
   * via lateral joins rather than fetched separately.
   */
  async findBySessionId(sessionId: string, restaurantId: string, branchId: string): Promise<IOrderWithItems[]> {
    const rows = await this.prisma.$queryRaw<IOrderWithItems[]>`
      SELECT
        o.id,
        o.reference,
        o.restaurant_id   AS "restaurantId",
        o.branch_id       AS "branchId",
        o.table_id        AS "tableId",
        o.session_id      AS "sessionId",
        o.floor_id        AS "floorId",
        o.order_type      AS "orderType",
        o.customer_id     AS "customerId",
        o.status,
        o.subtotal,
        o.service_charge  AS "serviceCharge",
        o.tax,
        o.discount,
        o.delivery_fee    AS "deliveryFee",
        o.total,
        o.currency,
        o.delivery_address       AS "deliveryAddress",
        o.delivery_latitude      AS "deliveryLatitude",
        o.delivery_longitude     AS "deliveryLongitude",
        o.delivery_phone         AS "deliveryPhone",
        o.delivery_customer_name AS "deliveryCustomerName",
        o.delivery_note          AS "deliveryNote",
        o.floor_visitor_name     AS "floorVisitorName",
        o.idempotency_key AS "idempotencyKey",
        o.cancel_reason   AS "cancelReason",
        o.accepted_at     AS "acceptedAt",
        o.cancelled_at    AS "cancelledAt",
        o.paid_at         AS "paidAt",
        o.completed_at    AS "completedAt",
        o.created_at      AS "createdAt",
        o.updated_at      AS "updatedAt",
        o.created_by_name AS "createdByName",
        t.name            AS "tableName",
        f.name            AS "floorName",
        c.name            AS "customerName",
        c.phone           AS "customerPhone",
        (s.ended_at IS NOT NULL) AS "sessionEnded",
        COALESCE(items.rows, '[]'::json)             AS items,
        COALESCE(reviews.dish_ids, ARRAY[]::uuid[])  AS "reviewedDishIds"
      FROM orders o
      LEFT JOIN customers c ON c.id = o.customer_id
      JOIN dining_sessions s ON s.id = o.session_id
      -- LEFT, not JOIN — a delivery order's table_id is null and would
      -- otherwise be dropped from the result entirely.
      LEFT JOIN dining_tables t ON t.id = o.table_id
      -- §16b — floor_id is a direct column on orders now, so the floor's
      -- own display name is one join away, no longer through the session.
      LEFT JOIN floors f ON f.id = o.floor_id
      LEFT JOIN LATERAL (
        SELECT json_agg(
                 json_build_object(
                   'id', oi.id,
                   'orderId', oi.order_id,
                   'dishId', oi.dish_id,
                   'dishNameSnapshot', oi.dish_name_snapshot,
                   'imageUrlSnapshot', oi.image_url_snapshot,
                   'variantId', oi.variant_id,
                   'variantNameSnapshot', oi.variant_name_snapshot,
                   'variantPriceSnapshot', oi.variant_price_snapshot,
                   'comboSnapshot', oi.combo_snapshot,
                   'unitPrice', oi.unit_price,
                   'quantity', oi.quantity,
                   'notes', oi.notes,
                   'status', oi.status,
                   'statusUpdatedAt', oi.status_updated_at,
                   'preparingAt', oi.preparing_at,
                   'readyAt', oi.ready_at,
                   'servedAt', oi.served_at,
                   'createdAt', oi.created_at,
                   'addOns', COALESCE(item_add_ons.rows, '[]'::json)
                 )
                 ORDER BY oi.created_at ASC
               ) AS rows
        FROM order_items oi
        LEFT JOIN LATERAL (
          SELECT json_agg(
                   json_build_object('addOnId', oia.add_on_id, 'nameSnapshot', oia.name_snapshot, 'priceSnapshot', oia.price_snapshot)
                 ) AS rows
          FROM order_item_add_ons oia
          WHERE oia.order_item_id = oi.id
        ) item_add_ons ON true
        WHERE oi.order_id = o.id
      ) items ON true
      LEFT JOIN LATERAL (
        SELECT array_agg(DISTINCT dr.dish_id) AS dish_ids
        FROM dish_reviews dr
        WHERE dr.order_id = o.id
      ) reviews ON true
      -- both sides of the WHERE are indexed (orders_sessionId_idx, orders_restaurantId_status_idx's
      -- leading column) so this is an index scan, not a sequential one.
      WHERE o.session_id = ${sessionId}::uuid
        AND o.restaurant_id = ${restaurantId}::uuid
        AND o.branch_id = ${branchId}::uuid
      ORDER BY o.created_at DESC
    `;

    // `items` comes back as a `json` column, so Postgres has no column-level type
    // metadata to hand the driver for the timestamp nested inside it — unlike every
    // top-level column above, it arrives as a plain string and needs converting by hand.
    return rows.map(row => ({
      ...row,
      items: row.items.map(item => ({
        ...item,
        statusUpdatedAt: new Date(item.statusUpdatedAt),
        preparingAt: item.preparingAt ? new Date(item.preparingAt) : null,
        readyAt: item.readyAt ? new Date(item.readyAt) : null,
        servedAt: item.servedAt ? new Date(item.servedAt) : null,
        createdAt: item.createdAt ? new Date(item.createdAt) : new Date(row.createdAt),
      })),
    }));
  }

  async findLatestByTableId(tableId: string, restaurantId: string, options?: OrderFetchOptions): Promise<IOrderWithItems | null> {
    const prisma = options?.tx ?? this.prisma;
    const order = await prisma.order.findFirst({
      where: { tableId, restaurantId },
      include: ORDER_INCLUDE,
      orderBy: { createdAt: "desc" },
    });
    return order ? this.toOrder(order) : null;
  }

  async findOpenByTableId(tableId: string, restaurantId: string, options?: OrderFetchOptions): Promise<IOrderWithItems[]> {
    const prisma = options?.tx ?? this.prisma;
    const orders = await prisma.order.findMany({
      where: { tableId, restaurantId, status: { in: OPEN_ORDER_STATUSES } },
      include: ORDER_INCLUDE,
      orderBy: { createdAt: "asc" },
    });
    return orders.map(order => this.toOrder(order));
  }

  async moveToSession(
    fromSessionId: string,
    to: { sessionId: string; tableId: string },
    options: { tx: PrismaTransaction }
  ): Promise<void> {
    await options.tx.order.updateMany({ where: { sessionId: fromSessionId }, data: { sessionId: to.sessionId, tableId: to.tableId } });
  }

  async lockTable(tableId: string, options: { tx: PrismaTransaction }): Promise<void> {
    await options.tx.$queryRaw`SELECT id FROM dining_tables WHERE id = ${tableId}::uuid FOR UPDATE`;
  }

  async hasBilledItems(where: { orderId?: string; itemId?: string }, options?: { tx?: PrismaTransaction }): Promise<boolean> {
    const prisma = options?.tx ?? this.prisma;
    const ids = where.itemId
      ? [where.itemId]
      : (await prisma.orderItem.findMany({ where: { orderId: where.orderId }, select: { id: true } })).map(item => item.id);
    return (await prisma.paymentItem.count({ where: { orderItemId: { in: ids } } })) > 0;
  }

  async hasWholeTablePayment(sessionId: string, options?: { tx?: PrismaTransaction }): Promise<boolean> {
    const prisma = options?.tx ?? this.prisma;
    return (await prisma.paymentItem.count({ where: { orderItemId: null, payment: { sessionId } } })) > 0;
  }

  async reparentItem(itemId: string, targetOrderId: string, options: { tx: PrismaTransaction }): Promise<void> {
    await options.tx.orderItem.update({ where: { id: itemId }, data: { orderId: targetOrderId } });
  }

  async splitPendingItem(itemId: string, targetOrderId: string, moveQty: number, options: { tx: PrismaTransaction }): Promise<void> {
    const source = await options.tx.orderItem.findUniqueOrThrow({ where: { id: itemId }, include: { addOns: true } });
    await options.tx.orderItem.update({ where: { id: itemId }, data: { quantity: source.quantity - moveQty } });
    await options.tx.orderItem.create({
      data: {
        orderId: targetOrderId,
        dishId: source.dishId,
        dishNameSnapshot: source.dishNameSnapshot,
        imageUrlSnapshot: source.imageUrlSnapshot,
        variantId: source.variantId,
        variantNameSnapshot: source.variantNameSnapshot,
        variantPriceSnapshot: source.variantPriceSnapshot,
        unitPrice: source.unitPrice,
        comboSnapshot: source.comboSnapshot === null ? undefined : (source.comboSnapshot as Prisma.InputJsonValue),
        quantity: moveQty,
        notes: source.notes,
        status: source.status,
        createdAt: source.createdAt,
        addOns: source.addOns.length
          ? {
              create: source.addOns.map(a => ({
                addOnId: a.addOnId,
                nameSnapshot: a.nameSnapshot,
                priceSnapshot: a.priceSnapshot,
              })),
            }
          : undefined,
      },
    });
  }

  async findOpenBySessionId(sessionId: string, restaurantId: string, options?: OrderFetchOptions): Promise<IOrderWithItems[]> {
    const prisma = options?.tx ?? this.prisma;
    const orders = await prisma.order.findMany({
      where: { sessionId, restaurantId, status: { in: OPEN_ORDER_STATUSES } },
      include: ORDER_INCLUDE,
      orderBy: { createdAt: "asc" },
    });
    return orders.map(order => this.toOrder(order));
  }

  async syncItems(
    orderId: string,
    changes: IOrderItemSyncChanges,
    totals: IOrderTotalsUpdate,
    options?: { tx?: PrismaTransaction }
  ): Promise<IOrderWithItems> {
    const prisma = options?.tx ?? this.prisma;

    if (changes.deleteIds.length > 0) {
      await prisma.orderItem.deleteMany({ where: { id: { in: changes.deleteIds }, orderId } });
    }
    for (const line of changes.updateQuantity) {
      await prisma.orderItem.update({ where: { id: line.id }, data: { quantity: line.quantity } });
    }
    // One `create` per line, not `createMany` — `createMany` can't create the nested
    // `OrderItemAddOn` rows in the same call.
    for (const { addOns, ...item } of changes.create) {
      await prisma.orderItem.create({
        data: { ...item, notes: item.notes ?? "", orderId, addOns: addOns?.length ? { create: addOns } : undefined },
      });
    }

    const order = await prisma.order.update({ where: { id: orderId }, data: totals, include: ORDER_INCLUDE });
    return this.toOrder(order);
  }

  async updateItemStatus(
    itemId: string,
    status: OrderItemStatus,
    options?: { tx?: PrismaTransaction; from?: OrderItemStatus }
  ): Promise<IOrderWithItems> {
    const prisma = options?.tx ?? this.prisma;
    const now = new Date();
    const data = {
      status,
      statusUpdatedAt: now,
      ...(status === "PREPARING" && options?.from !== "READY" ? { preparingAt: now } : {}),
      ...(status === "PREPARING" && options?.from === "READY" ? { readyAt: null } : {}),
      ...(status === "READY" && options?.from !== "SERVED" ? { readyAt: now } : {}),
      ...(status === "READY" && options?.from === "SERVED" ? { servedAt: null } : {}),
      ...(status === "SERVED" ? { servedAt: now } : {}),
    };
    if (options?.from) {
      const { count } = await prisma.orderItem.updateMany({ where: { id: itemId, status: options.from }, data });
      if (count === 0) throw new ConflictException(ORDER_ERROR_MESSAGES.ITEM_INVALID_TRANSITION);
    }
    const item = options?.from
      ? await prisma.orderItem.findUniqueOrThrow({ where: { id: itemId }, select: { orderId: true } })
      : await prisma.orderItem.update({ where: { id: itemId }, data, select: { orderId: true } });
    const order = await prisma.order.findUniqueOrThrow({ where: { id: item.orderId }, include: ORDER_INCLUDE });
    return this.toOrder(order);
  }

  async markReadyItemsServed(orderId: string, options?: { tx?: PrismaTransaction }): Promise<void> {
    const prisma = options?.tx ?? this.prisma;
    const now = new Date();
    await prisma.orderItem.updateMany({
      where: { orderId, status: "READY" },
      data: { status: "SERVED", statusUpdatedAt: now, servedAt: now },
    });
  }

  async markServedItemsReady(orderId: string, options?: { tx?: PrismaTransaction }): Promise<void> {
    await (options?.tx ?? this.prisma).orderItem.updateMany({
      where: { orderId, status: "SERVED" },
      data: { status: "READY", statusUpdatedAt: new Date(), servedAt: null },
    });
  }

  async hasDispatchBill(orderId: string, options?: { tx?: PrismaTransaction }): Promise<boolean> {
    return (await (options?.tx ?? this.prisma).payment.count({ where: { idempotencyKey: dispatchKey(orderId) } })) > 0;
  }

  async settleOpenByTableId(tableId: string, restaurantId: string, options?: { tx?: PrismaTransaction }): Promise<IOrderWithItems[]> {
    const prisma = options?.tx ?? this.prisma;
    const open = await prisma.order.findMany({
      where: { tableId, restaurantId, status: { in: OPEN_ORDER_STATUSES } },
      select: { id: true },
    });
    if (open.length === 0) return [];

    const ids = open.map(order => order.id);
    await prisma.order.updateMany({ where: { id: { in: ids } }, data: { status: "COMPLETED", completedAt: new Date() } });

    const orders = await prisma.order.findMany({ where: { id: { in: ids } }, include: ORDER_INCLUDE, orderBy: { createdAt: "asc" } });
    return orders.map(order => this.toOrder(order));
  }

  private toOrder(order: OrderRow): IOrderWithItems {
    const { table, floor, customer, reviews, session, items, ...rest } = order;

    return {
      ...rest,
      // The only JSON column on a line is the combo snapshot this repository wrote itself.
      items: items.map(item => ({ ...item, comboSnapshot: item.comboSnapshot as ComboSnapshotPart[] | null })),
      tableName: table?.name ?? null,
      floorName: floor?.name ?? null,
      customerName: customer?.name ?? null,
      customerPhone: customer?.phone ?? null,
      reviewedDishIds: [...new Set(reviews.map(review => review.dishId))],
      sessionEnded: session.endedAt !== null,
    };
  }
}

export default OrderRepositoryImpl;
