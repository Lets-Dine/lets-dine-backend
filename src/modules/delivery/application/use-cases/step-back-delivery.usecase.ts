import { EventEmitter2 } from "@nestjs/event-emitter";
import { Injectable } from "@nestjs/common";
import { AuditAction, OrderStatus, OrderType } from "@prisma/client";
import { BadRequestException, ConflictException, NotFoundException } from "../../../../common/exceptions";
import { AuthEntity, isInActiveBranch } from "../../../../common/interfaces";
import { AuditLogService } from "../../../audit-logs/application/audit-log.service";
import { IOrderWithItems } from "../../../orders/domain/interfaces/order.interface";
import { OrderRepository } from "../../../orders/domain/repositories/order.repository";
import { DELIVERY_ERROR_MESSAGES } from "../../domain/constants";
import { DeliveryRepository } from "../../domain/repositories/delivery.repository";

/** One step back for each step forward that does not take money. */
const BACK: Partial<Record<OrderStatus, OrderStatus>> = {
  [OrderStatus.SETTLE]: OrderStatus.OUT_FOR_DELIVERY,
  [OrderStatus.OUT_FOR_DELIVERY]: OrderStatus.READY,
};

/**
 * Takes a delivery one step back, any time before it is settled (settling is what takes the money and completes it).
 *
 *  - Delivered → out for delivery: the dishes are READY again and the courier's run is reopened, holding no cash, so
 *    the hand-over can be recorded again.
 *  - Out for delivery → ready: the courier's run is dropped. A cash-on-delivery bill opened at dispatch stays: it is a
 *    numbered invoice and cannot be unissued. Sending the order out again picks the same bill back up, since dispatch
 *    opens one bill per order. Its dishes are fixed from here on (see `OrderRepository.hasDispatchBill`).
 *
 * Back at READY the dishes can be undone in the kitchen as usual.
 */
@Injectable()
export class StepBackDeliveryUsecase {
  constructor(
    private readonly orderRepository: OrderRepository,
    private readonly deliveryRepository: DeliveryRepository,
    private readonly auditLogService: AuditLogService,
    private readonly eventEmitter: EventEmitter2
  ) {}

  async execute(orderId: string, authEntity: AuthEntity): Promise<IOrderWithItems> {
    const scope = { restaurantId: authEntity.restaurantId, branchId: authEntity.branchId };
    const updated = await this.orderRepository.$transaction(async tx => {
      // The same row lock settling and assigning take, so a step back can't cross a settlement or a new run mid-flight.
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
      const order = await this.orderRepository.findById(orderId, { tx });
      if (!order || !isInActiveBranch(authEntity, order)) throw new NotFoundException(DELIVERY_ERROR_MESSAGES.ORDER_NOT_FOUND);
      if (order.orderType !== OrderType.DELIVERY) throw new BadRequestException(DELIVERY_ERROR_MESSAGES.NOT_A_DELIVERY_ORDER);
      const to = BACK[order.status];
      if (!to || order.paidAt) throw new ConflictException(DELIVERY_ERROR_MESSAGES.CANT_STEP_BACK);

      if (order.status === OrderStatus.SETTLE) {
        await this.orderRepository.markServedItemsReady(order.id, { tx });
        const run = await this.deliveryRepository.findDeliveredAssignment(scope, order.id, { tx });
        if (run) await this.deliveryRepository.reopenAssignment(run.id, authEntity.sub, { tx });
      } else {
        await this.deliveryRepository.deleteOpenAssignments(scope, order.id, { tx });
      }

      const saved = await this.orderRepository.update(order.id, { status: to }, { tx, actorId: authEntity.sub });
      await this.auditLogService.record(
        {
          action: AuditAction.order_status_changed,
          subject: `Order ${order.reference}`,
          detail: `${order.status} → ${to} (stepped back${order.status === OrderStatus.SETTLE ? ": not delivered yet" : ": brought back from delivery"})`,
        },
        authEntity,
        tx
      );
      return saved;
    });

    this.eventEmitter.emit("order.updated", updated);
    return updated;
  }
}
