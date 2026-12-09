import { Injectable } from "@nestjs/common";
import { EventEmitter2 } from "@nestjs/event-emitter";
import { NotFoundException, UnauthorizedException } from "../../../common/exceptions";
import { PrismaTransaction } from "../../../common/prisma";
import { DiningTableRepository } from "../../tables/domain/repositories/dining-table.repository";
import { FloorRepository } from "../../floors/domain/repositories/floor.repository";
import { DINING_SESSION_ERROR_MESSAGES } from "../domain/constants";
import { IDiningSession } from "../domain/interfaces/dining-session.interface";
import { DiningSessionRepository } from "../domain/repositories/dining-session.repository";
import { AuthEntity } from "../../../common/interfaces";
import { IDiningTable } from "../../tables/domain/interfaces/dining-table.interface";
import { IOrderWithItems } from "../../orders/domain/interfaces/order.interface";
import { OrderRepository } from "../../orders/domain/repositories/order.repository";
import { calculateOrderTotals } from "../../orders/domain/utils/money.util";
import { IKitchenTicket } from "../../orders/domain/interfaces/kitchen-ticket.interface";
import { KitchenTicketService } from "../../orders/application/kitchen-ticket.service";
import { deriveOrderStatus } from "../../orders/domain/utils/order-status.util";
import { RESTAURANT_ERROR_MESSAGES } from "../../restaurants/domain/constants";
import { RestaurantRepository } from "../../restaurants/domain/repositories/restaurant.repository";
import { AuditLogService } from "../../audit-logs/application/audit-log.service";
import { InventoryService } from "../../inventory/application/inventory.service";
import { AuditAction, OrderItemStatus, OrderStatus } from "@prisma/client";

/**
 * The one place a diner's token becomes a session. Everything the diner can do —
 * ordering, reviewing — hangs off this check, so it lives in a service rather
 * than being re-implemented per use case.
 */
@Injectable()
export class DiningSessionService {
  constructor(
    private readonly diningSessionRepository: DiningSessionRepository,
    private readonly diningTableRepository: DiningTableRepository,
    private readonly floorRepository: FloorRepository,
    private readonly orderRepository: OrderRepository,
    private readonly restaurantRepository: RestaurantRepository,
    private readonly auditLogService: AuditLogService,
    private readonly eventEmitter: EventEmitter2,
    private readonly kitchenTicketService: KitchenTicketService,
    private readonly inventoryService: InventoryService
  ) {}

  async resolveActive(token: string, options?: { tx?: PrismaTransaction }): Promise<IDiningSession> {
    const session = await this.diningSessionRepository.findByToken(token, options);
    if (!session) throw new UnauthorizedException(DINING_SESSION_ERROR_MESSAGES.NOT_FOUND);

    if (session.endedAt || session.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException(DINING_SESSION_ERROR_MESSAGES.EXPIRED);
    }

    // A delivery session has no table to reconcile against — its expiry above is the only gate.
    if (session.tableId) {
      const table = await this.diningTableRepository.findById(session.tableId, options);
      if (!table || table.currentSessionId !== session.id) {
        throw new UnauthorizedException(DINING_SESSION_ERROR_MESSAGES.EXPIRED);
      }
    }

    return session;
  }

  /**
   * §10 — a diner rating a dish, or checking an order, is asking about the
   * past, not the table's current state — so unlike `resolveActive`, ending
   * or expiring the visit is not a reason to reject the token. Only a token
   * that never resolved to a real session is. Ownership of any particular
   * order/review still comes from that session's id, checked by the caller.
   */
  async resolveAny(token: string, options?: { tx?: PrismaTransaction }): Promise<IDiningSession> {
    const session = await this.diningSessionRepository.findByToken(token, options);
    if (!session) throw new UnauthorizedException(DINING_SESSION_ERROR_MESSAGES.NOT_FOUND);

    return session;
  }

  /** `paid`: the visit ends because its bill was taken, so lines nobody started are food the guest paid for — served, not dropped. */
  async endSession(
    session: IDiningSession,
    authEntity: AuthEntity,
    tx: PrismaTransaction,
    { paid = false } = {}
  ): Promise<IDiningTable | null> {
    const { closed, tickets } = await this.closeOpenOrders(session, authEntity, tx, paid);
    const ended = await this.diningSessionRepository.update(
      session.id,
      { endedAt: new Date(), waiterCalledAt: null, billRequestedAt: null },
      tx
    );
    // A delivery or floor session has no table to free up.
    const table = session.tableId ? await this.diningTableRepository.update(session.tableId, { currentSessionId: null }, { tx }) : null;
    // A floor has no singleton to clear — the session ending is the whole story for it.
    const floor = session.floorId ? await this.floorRepository.findById(session.floorId, { tx }) : null;
    const subject = table?.name ?? floor?.name ?? "Delivery session";

    await this.auditLogService.record(
      {
        action: AuditAction.table_session_ended,
        subject,
        detail:
          closed.length > 0
            ? `${table ? "Table cleared" : "Session ended"} — ${closingSummary(closed)}`
            : `${table ? "Table cleared" : "Session ended"} for the next visit`,
      },
      authEntity,
      tx
    );

    // §22/§38 — every caller uses `endSession` as the last write in its own
    // transaction, so nothing left in-flight there could still roll this
    // back. `OrdersGateway` relays `session.ended` to the diner's own
    // `session:{id}` room — the one signal that reaches them whether or not
    // they have an order open to be watching already — and each closed
    // order's own `order.updated`, so the pass and any open status screen
    // see the same final tickets rather than the ones they last polled.
    this.eventEmitter.emit("session.ended", ended);
    // The visit is over, so whatever it was waiting on is moot — drop it from every open pass.
    if (session.waiterCalledAt || session.billRequestedAt) {
      this.eventEmitter.emit("service.requested", {
        sessionId: ended.id,
        restaurantId: ended.restaurantId,
        branchId: ended.branchId,
        label: subject,
        waiterCalledAt: null,
        billRequestedAt: null,
      });
    }
    for (const order of closed) this.eventEmitter.emit("order.updated", order);
    this.kitchenTicketService.announce(tickets);

    return table;
  }

  /**
   * §20/§27 — ending a visit does not un-cook food, so this is not a blanket
   * "mark everything COMPLETED": each open order's own items are reconciled
   * first, exactly as any other item mutation would, and `Order.status` is
   * re-derived from the result rather than forced. A line the kitchen never
   * started is dropped — and never billed, per the same rule a diner's own
   * item cancel already follows. A line already cooking or plated is treated
   * as delivered: the kitchen made it, and the visit is over. This is the
   * one place that skips the item state machine's normal one-step-at-a-time
   * pace (`OrderItemEntity.canTransitionTo`) — it is not simulating the
   * kitchen, it is closing the books on a visit that has already ended.
   */
  private async closeOpenOrders(
    session: IDiningSession,
    authEntity: AuthEntity,
    tx: PrismaTransaction,
    paid: boolean
  ): Promise<{ closed: IOrderWithItems[]; tickets: IKitchenTicket[] }> {
    const open = await this.orderRepository.findOpenBySessionId(session.id, authEntity.restaurantId, { tx });
    if (open.length === 0) return { closed: [], tickets: [] };

    const restaurant = await this.restaurantRepository.findByIdForBranch(authEntity.restaurantId, session.branchId, { tx });
    if (!restaurant) throw new NotFoundException(RESTAURANT_ERROR_MESSAGES.NOT_FOUND);

    const closed: IOrderWithItems[] = [];
    const tickets: IKitchenTicket[] = [];
    for (const order of open) {
      let items = order.items;
      for (const item of items) {
        // A line a share already paid for is food the guest has bought: it is delivered, never dropped.
        if (item.status === OrderItemStatus.PENDING && !paid && !(await this.orderRepository.hasBilledItems({ itemId: item.id }, { tx }))) {
          items = (await this.orderRepository.updateItemStatus(item.id, OrderItemStatus.CANCELLED, { tx })).items;
        } else if (
          item.status === OrderItemStatus.PENDING ||
          item.status === OrderItemStatus.PREPARING ||
          item.status === OrderItemStatus.READY
        ) {
          if (item.status === OrderItemStatus.PENDING) {
            await this.inventoryService.consumeForItem(
              {
                id: item.id,
                dishId: item.dishId,
                variantId: item.variantId,
                addOnIds: (item.addOns ?? []).map(addOn => addOn.addOnId),
                quantity: item.quantity,
                comboParts: item.comboSnapshot ?? undefined,
              },
              order.branchId,
              authEntity.sub,
              tx
            );
          }
          items = (await this.orderRepository.updateItemStatus(item.id, OrderItemStatus.SERVED, { tx })).items;
        }
      }

      // A ticket staff never even accepted has no `acceptedAt` for
      // `deriveOrderStatus` to key off — without a `cancelledAt` of its own
      // it would read as still PENDING forever, so this is the one place
      // that sets it by hand (mirroring what accepting it never got to).
      // A line a share already paid for stayed (now SERVED), so an order holding one is a paid order, not a cancelled one.
      const keepsLines = items.some(item => item.status !== OrderItemStatus.CANCELLED);
      const cancelledAt = order.acceptedAt || keepsLines ? order.cancelledAt : new Date();
      // Ending the visit is not the same as paying it — an order whose bill was never taken
      // lands on UNPAID here, not COMPLETED, same as any other item-driven transition (§16b).
      const paidAt = paid ? (order.paidAt ?? new Date()) : order.paidAt;
      const status = deriveOrderStatus(items, cancelledAt, order.orderType, { paidAt });
      const billable = items.filter(item => item.status !== OrderItemStatus.CANCELLED);
      const totals = calculateOrderTotals(billable, restaurant, order.discount, order.deliveryFee ?? 0);

      closed.push(
        await this.orderRepository.update(
          order.id,
          {
            status: status ?? order.status,
            cancelledAt,
            paidAt,
            completedAt: status === OrderStatus.COMPLETED ? new Date() : null,
            ...totals,
          },
          { tx, actorId: authEntity.sub }
        )
      );
      // Lines dropped above were already sent to the pass if the order had been accepted — void them.
      tickets.push(...(await this.kitchenTicketService.reconcile(order.id, tx)));
    }

    return { closed, tickets };
  }
}

/** Ending a visit can close a ticket three ways — never just a count of "completed". */
function closingSummary(closed: IOrderWithItems[]): string {
  const completed = closed.filter(order => order.status === OrderStatus.COMPLETED).length;
  const unpaid = closed.filter(order => order.status === OrderStatus.UNPAID).length;
  const cancelled = closed.length - completed - unpaid;
  const parts = [
    completed > 0 && `${completed} order${completed === 1 ? "" : "s"} completed`,
    unpaid > 0 && `${unpaid} left unpaid`,
    cancelled > 0 && `${cancelled} cancelled — the kitchen never started ${cancelled === 1 ? "it" : "them"}`,
  ].filter((part): part is string => Boolean(part));
  return parts.join(", ");
}
