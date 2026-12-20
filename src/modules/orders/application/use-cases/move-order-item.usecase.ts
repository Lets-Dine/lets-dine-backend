import { Injectable } from "@nestjs/common";
import { EventEmitter2 } from "@nestjs/event-emitter";
import { AuditAction, KitchenStation, OrderItemStatus, OrderStatus, OrderType } from "@prisma/client";
import { can } from "../../../../common/auth";
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from "../../../../common/exceptions";
import { AuthEntity, isInActiveBranch } from "../../../../common/interfaces";
import { AuditLogService } from "../../../audit-logs/application/audit-log.service";
import { DINING_SESSION_ERROR_MESSAGES } from "../../../dining-sessions/domain/constants";
import { DiningSessionRepository } from "../../../dining-sessions/domain/repositories/dining-session.repository";
import { generateSessionToken, sessionExpiryFrom } from "../../../dining-sessions/domain/utils/session-token.util";
import { DishRepository } from "../../../dishes/domain/repositories/dish.repository";
import { RESTAURANT_ERROR_MESSAGES } from "../../../restaurants/domain/constants";
import { RestaurantRepository } from "../../../restaurants/domain/repositories/restaurant.repository";
import { DINING_TABLE_ERROR_MESSAGES } from "../../../tables/domain/constants";
import { IDiningTable } from "../../../tables/domain/interfaces/dining-table.interface";
import { DiningTableRepository } from "../../../tables/domain/repositories/dining-table.repository";
import { ORDER_ERROR_MESSAGES } from "../../domain/constants";
import { IKitchenTicket } from "../../domain/interfaces/kitchen-ticket.interface";
import { IOrderWithItems } from "../../domain/interfaces/order.interface";
import { KitchenTicketRepository } from "../../domain/repositories/kitchen-ticket.repository";
import { OrderRepository } from "../../domain/repositories/order.repository";
import { comboSlices, stationReady } from "../../domain/utils/combo-ticket.util";
import { calculateOrderTotals, recalculateOrderTotals } from "../../domain/utils/money.util";
import { deriveOrderStatus, isOrderOpen } from "../../domain/utils/order-status.util";
import { MoveOrderItemInput } from "../../interfaces/http/validations/move-order-item.validation";
import { KitchenTicketService } from "../kitchen-ticket.service";

const DEFAULT_SESSION_TTL_MINUTES = 180;

export interface IMoveOrderItemResult {
  sourceOrder: IOrderWithItems;
  targetOrder: IOrderWithItems;
  targetTable: IDiningTable;
}

/**
 * Moves a single order line (or part of a still-PENDING line) from one dine-in table
 * to another inside a single atomic transaction:
 * - Sorted dual-table row locks prevent deadlocks with `MergeTableSessionUsecase` and payments.
 * - Blocks billed items and sessions that already have a whole-table payment.
 * - Whole-line moves re-parent the existing `OrderItem` row so `id`, `createdAt`, stage timestamps,
 *   `LotConsumption`, and `StockMovement` stay intact without double-deducting inventory.
 * - Already-started items (`PREPARING`/`READY`/`SERVED`) detach from source kitchen tickets without
 *   voiding and never fire a duplicate cook KOT on the target; `PREPARING` items (including combos)
 *   carry over a pre-acknowledged non-printing ticket record so multi-station readiness and future
 *   `reconcile` diffs stay accurate.
 * - Empty source orders are cleanly cancelled while keeping the source table's visit open.
 */
@Injectable()
export class MoveOrderItemUsecase {
  constructor(
    private readonly orderRepository: OrderRepository,
    private readonly diningTableRepository: DiningTableRepository,
    private readonly diningSessionRepository: DiningSessionRepository,
    private readonly restaurantRepository: RestaurantRepository,
    private readonly dishRepository: DishRepository,
    private readonly kitchenTicketRepository: KitchenTicketRepository,
    private readonly kitchenTicketService: KitchenTicketService,
    private readonly auditLogService: AuditLogService,
    private readonly eventEmitter: EventEmitter2
  ) {}

  async execute(
    orderId: string,
    itemId: string,
    dto: MoveOrderItemInput,
    authEntity: AuthEntity
  ): Promise<IMoveOrderItemResult> {
    const initialOrder = await this.orderRepository.findById(orderId);
    if (!initialOrder || !isInActiveBranch(authEntity, initialOrder)) {
      throw new NotFoundException(ORDER_ERROR_MESSAGES.NOT_FOUND);
    }
    if (initialOrder.orderType !== OrderType.DINE_IN || !initialOrder.tableId) {
      throw new BadRequestException(ORDER_ERROR_MESSAGES.MOVE_DINE_IN_ONLY);
    }
    if (initialOrder.tableId === dto.targetTableId) {
      throw new BadRequestException(ORDER_ERROR_MESSAGES.MOVE_SAME_TABLE);
    }

    const [sourceTable, targetTable] = await Promise.all([
      this.diningTableRepository.findById(initialOrder.tableId),
      this.diningTableRepository.findById(dto.targetTableId),
    ]);
    if (
      !sourceTable ||
      !targetTable ||
      !isInActiveBranch(authEntity, sourceTable) ||
      sourceTable.branchId !== targetTable.branchId
    ) {
      throw new NotFoundException(DINING_TABLE_ERROR_MESSAGES.NOT_FOUND);
    }
    if (!targetTable.isActive) {
      throw new ConflictException(DINING_TABLE_ERROR_MESSAGES.INACTIVE);
    }

    let ticketsToAnnounce: IKitchenTicket[] = [];
    const result = await this.orderRepository.$transaction(async tx => {
      // Lock both tables in sorted UUID order — identical to `MergeTableSessionUsecase` — so
      // opposite-direction moves or concurrent merges/payments cannot deadlock.
      for (const id of [sourceTable.id, targetTable.id].sort()) {
        await this.diningTableRepository.lockById(id, { tx });
      }

      const sourceOrder = await this.orderRepository.findById(orderId, { tx });
      if (!sourceOrder || !isInActiveBranch(authEntity, sourceOrder)) {
        throw new NotFoundException(ORDER_ERROR_MESSAGES.NOT_FOUND);
      }
      if (
        sourceOrder.orderType !== OrderType.DINE_IN ||
        sourceOrder.tableId !== sourceTable.id ||
        !isOrderOpen(sourceOrder.status) ||
        sourceOrder.paidAt ||
        sourceOrder.cancelledAt
      ) {
        throw new ConflictException(ORDER_ERROR_MESSAGES.MOVE_DINE_IN_ONLY);
      }

      const item = sourceOrder.items.find(candidate => candidate.id === itemId);
      if (!item) throw new NotFoundException(ORDER_ERROR_MESSAGES.ITEM_NOT_FOUND);
      if (item.status === OrderItemStatus.CANCELLED) {
        throw new ConflictException(ORDER_ERROR_MESSAGES.MOVE_ITEM_CANCELLED);
      }

      const moveQty = dto.quantity ?? item.quantity;
      if (moveQty < 1 || moveQty > item.quantity) {
        throw new BadRequestException(ORDER_ERROR_MESSAGES.MOVE_INVALID_QUANTITY);
      }

      const isPartial = moveQty < item.quantity;
      if (item.status !== OrderItemStatus.PENDING && !can(authEntity, "orders:cancel")) {
        throw new ForbiddenException(ORDER_ERROR_MESSAGES.MOVE_NOT_ALLOWED);
      }
      if (isPartial && item.status !== OrderItemStatus.PENDING) {
        throw new ConflictException(ORDER_ERROR_MESSAGES.MOVE_PARTIAL_STARTED);
      }

      const sourceSession = await this.diningSessionRepository.findOpenByTableId(sourceTable.id, { tx });
      if (!sourceSession || sourceSession.id !== sourceOrder.sessionId) {
        throw new NotFoundException(DINING_SESSION_ERROR_MESSAGES.NO_ACTIVE_SESSION);
      }

      // Billing guard: never move an item covered by a split bill or from/to a session with a whole-table payment.
      if (await this.orderRepository.hasBilledItems({ itemId: item.id }, { tx })) {
        throw new ConflictException(ORDER_ERROR_MESSAGES.ITEM_BILLED);
      }
      if (await this.orderRepository.hasWholeTablePayment(sourceSession.id, { tx })) {
        throw new ConflictException(ORDER_ERROR_MESSAGES.MOVE_SESSION_PAID);
      }

      const restaurant = await this.restaurantRepository.findByIdForBranch(authEntity.restaurantId, sourceOrder.branchId, { tx });
      if (!restaurant) throw new NotFoundException(RESTAURANT_ERROR_MESSAGES.NOT_FOUND);

      // Resolve or auto-seat the target table's open session.
      let targetSession = await this.diningSessionRepository.findOpenByTableId(targetTable.id, { tx });
      let updatedTargetTable: IDiningTable = targetTable;
      if (targetSession) {
        if (await this.orderRepository.hasWholeTablePayment(targetSession.id, { tx })) {
          throw new ConflictException(ORDER_ERROR_MESSAGES.MOVE_SESSION_PAID);
        }
      } else {
        const startedAt = new Date();
        targetSession = await this.diningSessionRepository.create(
          {
            restaurantId: targetTable.restaurantId,
            branchId: targetTable.branchId,
            tableId: targetTable.id,
            anonymousSessionToken: generateSessionToken(),
            expiresAt: sessionExpiryFrom(startedAt, this.ttlMinutes()),
          },
          { tx }
        );
        updatedTargetTable = await this.diningTableRepository.update(
          targetTable.id,
          { currentSessionId: targetSession.id },
          { tx, actorId: authEntity.sub }
        );
      }

      // Snapshot source kitchen tickets before detaching (needed for combo per-station readiness on PREPARING items).
      const sourceTickets =
        item.status === OrderItemStatus.PREPARING
          ? await this.kitchenTicketRepository.findByOrder(sourceOrder.id, { tx })
          : [];

      // Find an open, unpaid order on the target session, or create one.
      const latestTarget = await this.orderRepository.findLatestByTableId(targetTable.id, authEntity.restaurantId, { tx });
      let targetOrder =
        latestTarget &&
        latestTarget.sessionId === targetSession.id &&
        isOrderOpen(latestTarget.status) &&
        !latestTarget.paidAt &&
        !latestTarget.cancelledAt
          ? latestTarget
          : null;

      if (!targetOrder) {
        const inheritedCustomerId = latestTarget?.sessionId === targetSession.id ? latestTarget.customerId : null;
        targetOrder = await this.orderRepository.create(
          {
            restaurantId: authEntity.restaurantId,
            branchId: targetTable.branchId,
            tableId: targetTable.id,
            sessionId: targetSession.id,
            customerId: inheritedCustomerId,
            currency: restaurant.currency,
            subtotal: 0,
            serviceCharge: 0,
            tax: 0,
            discount: 0,
            deliveryFee: 0,
            total: 0,
            items: [],
          },
          { tx }
        );
        // If the moved item is already past PENDING or came from an accepted order, accept the new target order too.
        if (item.status !== OrderItemStatus.PENDING || sourceOrder.acceptedAt) {
          targetOrder = await this.orderRepository.update(
            targetOrder.id,
            { status: OrderStatus.ACCEPTED, acceptedAt: sourceOrder.acceptedAt ?? new Date() },
            { tx, actorId: authEntity.sub }
          );
        }
      }

      // Move the item: whole-line re-parents the same row (preserving id, timestamps, and stock links);
      // partial split only runs for PENDING items.
      if (isPartial) {
        await this.orderRepository.splitPendingItem(item.id, targetOrder.id, moveQty, { tx });
      } else {
        await this.orderRepository.reparentItem(item.id, targetOrder.id, { tx });
      }

      // Re-read both orders with their updated item lists, recompute totals, and re-derive statuses.
      const [freshSource, freshTarget] = await Promise.all([
        this.orderRepository.findById(sourceOrder.id, { tx }),
        this.orderRepository.findById(targetOrder.id, { tx }),
      ]);
      if (!freshSource || !freshTarget) throw new NotFoundException(ORDER_ERROR_MESSAGES.NOT_FOUND);

      const sourceLive = freshSource.items.filter(i => i.status !== OrderItemStatus.CANCELLED);
      const sourceDiscount = Math.min(freshSource.discount, sourceLive.reduce((s, i) => s + i.unitPrice * i.quantity, 0));
      const sourceTotals = recalculateOrderTotals(sourceLive, restaurant, sourceDiscount, freshSource.deliveryFee ?? 0);
      const now = new Date();

      let nextSourceStatus =
        deriveOrderStatus(freshSource.items, freshSource.cancelledAt, freshSource.orderType, { paidAt: freshSource.paidAt }) ??
        (freshSource.acceptedAt ? OrderStatus.ACCEPTED : OrderStatus.PENDING);
      let sourceCancelledAt = freshSource.cancelledAt;
      let sourceCancelReason = freshSource.cancelReason;

      // Empty source order: close it cleanly so no ghost open order is left, while keeping the session open.
      if (sourceLive.length === 0) {
        nextSourceStatus = OrderStatus.CANCELLED;
        sourceCancelledAt = now;
        sourceCancelReason = `All items moved to ${targetTable.name}`;
      }

      const updatedSourceOrder = await this.orderRepository.update(
        freshSource.id,
        {
          ...sourceTotals,
          status: nextSourceStatus,
          cancelledAt: sourceCancelledAt,
          cancelReason: sourceCancelReason,
          completedAt: nextSourceStatus === OrderStatus.COMPLETED ? now : freshSource.completedAt,
        },
        { tx, actorId: authEntity.sub }
      );

      const targetLive = freshTarget.items.filter(i => i.status !== OrderItemStatus.CANCELLED);
      const targetTotals = recalculateOrderTotals(targetLive, restaurant, freshTarget.discount, freshTarget.deliveryFee ?? 0);
      const nextTargetStatus =
        deriveOrderStatus(freshTarget.items, freshTarget.cancelledAt, freshTarget.orderType, { paidAt: freshTarget.paidAt }) ??
        (freshTarget.acceptedAt ? OrderStatus.ACCEPTED : OrderStatus.PENDING);

      const updatedTargetOrder = await this.orderRepository.update(
        freshTarget.id,
        {
          ...targetTotals,
          status: nextTargetStatus,
          completedAt: nextTargetStatus === OrderStatus.COMPLETED ? now : freshTarget.completedAt,
        },
        { tx, actorId: authEntity.sub }
      );

      // Kitchen ticket handling:
      // - PENDING: reconcile both orders (voids on source if accepted, sends to target if accepted).
      // - PREPARING / READY / SERVED: detach from source without voiding, and NEVER fire a new cook KOT.
      //   For PREPARING items, write a pre-acknowledged non-printing tracking ticket on target so
      //   combo multi-station readiness and future `reconcile` calls stay accurate without re-cooking.
      if (item.status === OrderItemStatus.PENDING) {
        const [sourceTicketsOut, targetTicketsOut] = await Promise.all([
          this.kitchenTicketService.reconcile(updatedSourceOrder.id, tx),
          this.kitchenTicketService.reconcile(updatedTargetOrder.id, tx),
        ]);
        ticketsToAnnounce = [...sourceTicketsOut, ...targetTicketsOut];
      } else {
        await this.kitchenTicketService.detachItem(item.id, tx);
        if (item.status === OrderItemStatus.PREPARING) {
          const movedItem = updatedTargetOrder.items.find(i => i.id === item.id);
          if (movedItem) {
            if (movedItem.comboSnapshot?.length) {
              const slices = comboSlices(movedItem, sourceTickets);
              for (const slice of slices) {
                const done = stationReady(sourceTickets, movedItem.id, slice.station);
                await this.kitchenTicketRepository.create(
                  {
                    branchId: updatedTargetOrder.branchId,
                    orderId: updatedTargetOrder.id,
                    station: slice.station,
                    acknowledgedAt: now,
                    readyAt: done ? now : null,
                    lines: [
                      {
                        orderItemId: movedItem.id,
                        qtyDelta: movedItem.quantity,
                        dishNameSnapshot: slice.dishNameSnapshot,
                        variantNameSnapshot: slice.variantNameSnapshot,
                        addOnNames: slice.addOnNames,
                        notes: slice.notes,
                      },
                    ],
                  },
                  { tx }
                );
              }
            } else {
              const [dish] = await this.dishRepository.findManyByIds([movedItem.dishId], { tx });
              const station = dish?.station ?? KitchenStation.KITCHEN;
              await this.kitchenTicketRepository.create(
                {
                  branchId: updatedTargetOrder.branchId,
                  orderId: updatedTargetOrder.id,
                  station,
                  acknowledgedAt: now,
                  lines: [
                    {
                      orderItemId: movedItem.id,
                      qtyDelta: movedItem.quantity,
                      dishNameSnapshot: movedItem.dishNameSnapshot,
                      variantNameSnapshot: movedItem.variantNameSnapshot,
                      addOnNames: movedItem.addOns.map(a => a.nameSnapshot),
                      notes: movedItem.notes,
                    },
                  ],
                },
                { tx }
              );
            }
          }
        }
      }

      await this.auditLogService.record(
        {
          action: AuditAction.table_merged,
          subject: `Order ${sourceOrder.reference}`,
          detail: `Moved ${moveQty}× ${item.dishNameSnapshot} from ${sourceTable.name} to ${targetTable.name}`,
        },
        authEntity,
        tx
      );

      return {
        sourceOrder: updatedSourceOrder,
        targetOrder: updatedTargetOrder,
        targetTable: updatedTargetTable,
      };
    });

    // Post-commit announcements so rollbacks never notify KDS, printers, or live clients.
    if (ticketsToAnnounce.length) this.kitchenTicketService.announce(ticketsToAnnounce);
    this.eventEmitter.emit("order.updated", result.sourceOrder);
    this.eventEmitter.emit("order.updated", result.targetOrder);

    return result;
  }

  private ttlMinutes(): number {
    const configured = Number(process.env.DINING_SESSION_TTL_MINUTES);
    return Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_SESSION_TTL_MINUTES;
  }
}
