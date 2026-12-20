import { Injectable } from "@nestjs/common";
import { OrderItemStatus, OrderStatus, OrderType } from "@prisma/client";
import { EventEmitter2 } from "@nestjs/event-emitter";
import { BadRequestException, ConflictException, NotFoundException } from "../../../../common/exceptions";
import { type IDiningSession } from "../../../dining-sessions/domain/interfaces/dining-session.interface";
import { RESTAURANT_ERROR_MESSAGES } from "../../../restaurants/domain/constants";
import { RestaurantRepository } from "../../../restaurants/domain/repositories/restaurant.repository";
import { ORDER_ERROR_MESSAGES } from "../../domain/constants";
import { Order } from "../../domain/entity/order.entity";
import { OrderItemEntity } from "../../domain/entity/order-item.entity";
import { IOrderWithItems } from "../../domain/interfaces/order.interface";
import { OrderRepository } from "../../domain/repositories/order.repository";
import { calculateOrderTotals, recalculateOrderTotals } from "../../domain/utils/money.util";
import { deriveOrderStatus } from "../../domain/utils/order-status.util";
import { IKitchenTicket } from "../../domain/interfaces/kitchen-ticket.interface";
import { KitchenTicketService } from "../kitchen-ticket.service";

@Injectable()
export class CancelOrderItemUsecase {
  constructor(
    private readonly orderRepository: OrderRepository,
    private readonly restaurantRepository: RestaurantRepository,
    private readonly eventEmitter: EventEmitter2,
    private readonly kitchenTicketService: KitchenTicketService
  ) {}

  async execute(orderId: string, itemId: string, session: IDiningSession): Promise<IOrderWithItems> {
    let tickets: IKitchenTicket[] = [];
    const result = await this.orderRepository.$transaction(async tx => {
      const order = await this.orderRepository.findById(orderId, { tx });
      if (!order || !new Order(order).belongsToSession(session.id)) {
        throw new NotFoundException(ORDER_ERROR_MESSAGES.NOT_FOUND);
      }

      const item = order.items.find(candidate => candidate.id === itemId);
      if (!item) throw new NotFoundException(ORDER_ERROR_MESSAGES.ITEM_NOT_FOUND);

      if (order.tableId) await this.orderRepository.lockTable(order.tableId, { tx });
      if (await this.orderRepository.hasBilledItems({ itemId: item.id }, { tx }))
        throw new ConflictException(ORDER_ERROR_MESSAGES.ITEM_BILLED);
      // A delivery brought back after it went out keeps the bill raised then (an invoice), so its lines stay as billed.
      if (order.orderType === OrderType.DELIVERY && (await this.orderRepository.hasDispatchBill(order.id, { tx })))
        throw new ConflictException(ORDER_ERROR_MESSAGES.DELIVERY_BILLED);
      if (!new OrderItemEntity(item).isCancellable()) {
        throw new BadRequestException({ ...ORDER_ERROR_MESSAGES.ITEM_NOT_CANCELLABLE, detail: { status: item.status } });
      }

      const restaurant = await this.restaurantRepository.findByIdForBranch(order.restaurantId, order.branchId, { tx });
      if (!restaurant) throw new NotFoundException(RESTAURANT_ERROR_MESSAGES.NOT_FOUND);

      const afterItemUpdate = await this.orderRepository.updateItemStatus(item.id, OrderItemStatus.CANCELLED, { tx });

      const billableLines = afterItemUpdate.items
        .filter(line => line.status !== OrderItemStatus.CANCELLED)
        .map(line => ({ unitPrice: line.unitPrice, quantity: line.quantity }));
      const totals = recalculateOrderTotals(billableLines, restaurant, order.discount, order.deliveryFee ?? 0);
      const status = deriveOrderStatus(afterItemUpdate.items, order.cancelledAt, order.orderType, {
        paidAt: order.paidAt,
      });
      const orderNewStatus = status ?? order.status;
      const updated = await this.orderRepository.update(
        orderId,
        { status: orderNewStatus, completedAt: orderNewStatus === OrderStatus.COMPLETED ? new Date() : order.completedAt, ...totals },
        { tx }
      );

      this.eventEmitter.emit("order.updated", updated);
      tickets = await this.kitchenTicketService.reconcile(orderId, tx);

      return updated;
    });
    this.kitchenTicketService.announce(tickets);
    return result;
  }
}
