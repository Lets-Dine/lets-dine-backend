import { Injectable } from "@nestjs/common";
import { AuditAction, OrderItemStatus, OrderStatus, OrderType } from "@prisma/client";
import { can } from "../../../../common/auth";
import { ConflictException, ForbiddenException, NotFoundException } from "../../../../common/exceptions";
import { AuthEntity, isInActiveBranch } from "../../../../common/interfaces";
import { AuditLogService } from "../../../audit-logs/application/audit-log.service";
import { RESTAURANT_ERROR_MESSAGES } from "../../../restaurants/domain/constants";
import { RestaurantRepository } from "../../../restaurants/domain/repositories/restaurant.repository";
import { ORDER_ERROR_MESSAGES } from "../../domain/constants";
import { IOrderWithItems } from "../../domain/interfaces/order.interface";
import { OrderRepository } from "../../domain/repositories/order.repository";
import { calculateOrderTotals, recalculateOrderTotals } from "../../domain/utils/money.util";
import { IKitchenTicket } from "../../domain/interfaces/kitchen-ticket.interface";
import { KitchenTicketService } from "../kitchen-ticket.service";

/**
 * Drops a line entirely, or takes one off — whichever the quantity allows.
 * Works on any order, settled or not, so a mis-charge can still be corrected.
 * Targets the one row named by `itemId` directly rather than rebuilding the
 * order's whole item list — every other line (and its kitchen status) is
 * left untouched.
 */
@Injectable()
export class RemoveOrderItemUsecase {
  constructor(
    private readonly orderRepository: OrderRepository,
    private readonly restaurantRepository: RestaurantRepository,
    private readonly auditLogService: AuditLogService,
    private readonly kitchenTicketService: KitchenTicketService
  ) {}

  async execute(orderId: string, itemId: string, authEntity: AuthEntity): Promise<IOrderWithItems> {
    let tickets: IKitchenTicket[] = [];
    const result = await this.orderRepository.$transaction(async tx => {
      const order = await this.orderRepository.findById(orderId, { tx });
      if (!order || !isInActiveBranch(authEntity, order)) {
        throw new NotFoundException(ORDER_ERROR_MESSAGES.NOT_FOUND);
      }

      const item = order.items.find(candidate => candidate.id === itemId);
      if (!item) throw new NotFoundException(ORDER_ERROR_MESSAGES.ITEM_NOT_FOUND);

      // Taking food off an order once the kitchen has started it, or off a finished one, is a bill correction, and a manager's:
      // anyone else removing it would also be shrinking what the till later checks a payment against.
      if ((item.status !== OrderItemStatus.PENDING || order.status === OrderStatus.COMPLETED) && !can(authEntity, "orders:cancel")) {
        throw new ForbiddenException(ORDER_ERROR_MESSAGES.REMOVE_NOT_ALLOWED);
      }

      if (order.tableId) await this.orderRepository.lockTable(order.tableId, { tx });
      if (await this.orderRepository.hasBilledItems({ itemId: item.id }, { tx }))
        throw new ConflictException(ORDER_ERROR_MESSAGES.ITEM_BILLED);
      // A delivery brought back after it went out keeps the bill raised then (an invoice), so its lines stay as billed.
      if (order.orderType === OrderType.DELIVERY && (await this.orderRepository.hasDispatchBill(order.id, { tx })))
        throw new ConflictException(ORDER_ERROR_MESSAGES.DELIVERY_BILLED);

      const resultingLines = order.items
        .filter(candidate => candidate.id !== itemId || candidate.quantity > 1)
        .map(candidate => ({
          unitPrice: candidate.unitPrice,
          quantity: candidate.id === itemId ? candidate.quantity - 1 : candidate.quantity,
        }));

      const restaurant = await this.restaurantRepository.findByIdForBranch(authEntity.restaurantId, order.branchId, { tx });
      if (!restaurant) throw new NotFoundException(RESTAURANT_ERROR_MESSAGES.NOT_FOUND);

      const totals = recalculateOrderTotals(resultingLines, restaurant, order.discount, order.deliveryFee ?? 0);
      const updated = await this.orderRepository.syncItems(
        order.id,
        {
          create: [],
          updateQuantity: item.quantity > 1 ? [{ id: item.id, quantity: item.quantity - 1 }] : [],
          deleteIds: item.quantity > 1 ? [] : [item.id],
        },
        totals,
        { tx }
      );

      await this.auditLogService.record(
        {
          action: AuditAction.order_item_removed,
          subject: `Order ${order.reference}`,
          detail: `-1 ${item.dishNameSnapshot}`,
        },
        authEntity,
        tx
      );

      // Fixing a charge on a settled order, or removing food already cooked, is a bill
      // correction — the kitchen is never told about it.
      const cooked = item.status === OrderItemStatus.READY || item.status === OrderItemStatus.SERVED;
      if (item.quantity <= 1 && (cooked || order.status === OrderStatus.COMPLETED)) {
        await this.kitchenTicketService.detachItem(item.id, tx);
      }
      if (order.status !== OrderStatus.COMPLETED) tickets = await this.kitchenTicketService.reconcile(order.id, tx);

      return updated;
    });
    this.kitchenTicketService.announce(tickets);
    return result;
  }
}
