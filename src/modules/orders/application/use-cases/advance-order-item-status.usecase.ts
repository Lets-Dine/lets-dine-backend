import { Injectable } from "@nestjs/common";
import { AuditAction, OrderItemStatus, OrderStatus, OrderType } from "@prisma/client";
import { EventEmitter2 } from "@nestjs/event-emitter";
import { BadRequestException, ConflictException, NotFoundException } from "../../../../common/exceptions";
import { AuthEntity, isInActiveBranch } from "../../../../common/interfaces";
import { AuditLogService } from "../../../audit-logs/application/audit-log.service";
import { InventoryService } from "../../../inventory/application/inventory.service";
import { ORDER_ITEM_READY } from "../../../notifications/domain/constants";
import { KITCHEN_TICKET_UPDATED } from "../kitchen-ticket.service";
import { ORDER_ERROR_MESSAGES } from "../../domain/constants";
import { OrderItemEntity } from "../../domain/entity/order-item.entity";
import { IOrderWithItems } from "../../domain/interfaces/order.interface";
import { KitchenTicketRepository } from "../../domain/repositories/kitchen-ticket.repository";
import { OrderRepository } from "../../domain/repositories/order.repository";
import { deriveOrderStatus } from "../../domain/utils/order-status.util";
import { AdvanceOrderItemStatusInput } from "../../interfaces/http/validations/advance-order-item-status.validation";

/**
 * §20 — the kitchen fires and plates one line at a time. Each advance is
 * validated against that line's own state machine, then `Order.status` is
 * re-derived from the resulting set of items — it is never written directly.
 */
@Injectable()
export class AdvanceOrderItemStatusUsecase {
  constructor(
    private readonly orderRepository: OrderRepository,
    private readonly auditLogService: AuditLogService,
    private readonly inventoryService: InventoryService,
    private readonly eventEmitter: EventEmitter2,
    private readonly ticketRepository: KitchenTicketRepository
  ) {}

  /** `announce: false` for a till handing food straight over: nobody needs a "ready to serve" push for what is already served. */
  async execute(
    orderId: string,
    itemId: string,
    dto: AdvanceOrderItemStatusInput,
    authEntity: AuthEntity,
    options?: { announce?: boolean }
  ): Promise<IOrderWithItems> {
    const result = await this.orderRepository.$transaction(async tx => {
      const order = await this.orderRepository.findById(orderId, { tx });
      if (!order || !isInActiveBranch(authEntity, order)) {
        throw new NotFoundException(ORDER_ERROR_MESSAGES.NOT_FOUND);
      }

      const item = order.items.find(candidate => candidate.id === itemId);
      if (!item) throw new NotFoundException(ORDER_ERROR_MESSAGES.ITEM_NOT_FOUND);
      // Out of the kitchen's hands: re-deriving from the dishes would quietly pull the order back to READY or PREPARING while a
      // courier still has it. Stepping the order back (`StepBackDeliveryUsecase`) comes first.
      if (order.orderType === OrderType.DELIVERY && (order.status === OrderStatus.OUT_FOR_DELIVERY || order.status === OrderStatus.SETTLE))
        throw new ConflictException(ORDER_ERROR_MESSAGES.DELIVERY_OUT);

      const entity = new OrderItemEntity(item, order.orderType);
      if (!entity.canTransitionTo(dto.status)) {
        throw new BadRequestException({
          ...ORDER_ERROR_MESSAGES.ITEM_INVALID_TRANSITION,
          detail: { from: item.status, to: dto.status, allowed: entity.nextStatuses() },
        });
      }

      const wasServed = item.status === OrderItemStatus.SERVED;
      const wasReady = item.status === OrderItemStatus.READY;
      const isUndo =
        dto.status === OrderItemStatus.PENDING ||
        (dto.status === OrderItemStatus.PREPARING && wasReady) ||
        (dto.status === OrderItemStatus.READY && wasServed);
      if (isUndo && (order.paidAt || (await this.orderRepository.hasBilledItems({ itemId }, { tx })))) {
        throw new ConflictException(ORDER_ERROR_MESSAGES.ITEM_BILLED);
      }

      const afterItemUpdate = await this.orderRepository.updateItemStatus(itemId, dto.status, { tx, from: item.status });

      // Staff calling a combo ready from the order is the final word: every station's ticket for it counts as done, so a station
      // that never tapped Ready on its own screen can't leave the line stuck.
      if (dto.status === OrderItemStatus.READY && !wasServed && item.comboSnapshot?.length) {
        for (const ticket of await this.ticketRepository.findByOrder(orderId, { tx })) {
          if (!ticket.readyAt && ticket.lines.some(line => line.orderItemId === itemId))
            await this.ticketRepository.markReady(ticket.id, new Date(), { tx });
        }
      }

      // The start was a mistake: put back exactly what it took off stock, so the line can be started again.
      if (dto.status === OrderItemStatus.PENDING) {
        await this.inventoryService.restoreForItem(item.id, order.branchId, tx);
        await this.ticketRepository.clearReady(orderId, { tx });
      }

      // Stock comes off when the kitchen starts the line (PENDING -> PREPARING), never when undoing READY -> PREPARING.
      if (dto.status === OrderItemStatus.PREPARING && item.status === OrderItemStatus.PENDING) {
        await this.inventoryService.consumeForItem(
          {
            id: item.id,
            dishId: item.dishId,
            variantId: item.variantId,
            addOnIds: item.addOns.map(addOn => addOn.addOnId),
            quantity: item.quantity,
            comboParts: item.comboSnapshot ?? undefined,
          },
          order.branchId,
          authEntity.sub,
          tx
        );
      }

      if (dto.status === OrderItemStatus.PREPARING && item.status === OrderItemStatus.READY) {
        await this.ticketRepository.clearReady(orderId, { tx });
      }
      // Every line back at PENDING derives to nothing: the order is simply waiting on the kitchen again.
      const status =
        deriveOrderStatus(afterItemUpdate.items, order.cancelledAt, order.orderType, { paidAt: order.paidAt }) ??
        (order.acceptedAt ? OrderStatus.ACCEPTED : OrderStatus.PENDING);
      const updated =
        status === afterItemUpdate.status
          ? afterItemUpdate
          : await this.orderRepository.update(
              orderId,
              { status, completedAt: status === OrderStatus.COMPLETED ? new Date() : order.completedAt },
              { tx, actorId: authEntity.sub }
            );

      await this.auditLogService.record(
        {
          action: AuditAction.order_status_changed,
          subject: `Order ${order.reference}`,
          detail: `${item.dishNameSnapshot} — ${item.status} → ${dto.status}`,
        },
        authEntity,
        tx
      );

      this.eventEmitter.emit("order.updated", updated);

      return { updated, wasServed, wasReady };
    });
    // After the commit, so nobody is told about a line that a rollback then un-readies.
    if (dto.status === OrderItemStatus.READY && !result.wasServed && options?.announce !== false) {
      await this.eventEmitter.emitAsync(ORDER_ITEM_READY, result.updated);
    }
    // The kitchen screen listens to ticket events only: tell it a line was put back.
    if (dto.status === OrderItemStatus.PENDING || (dto.status === OrderItemStatus.PREPARING && result.wasReady)) {
      for (const ticket of await this.ticketRepository.findByOrder(orderId)) this.eventEmitter.emit(KITCHEN_TICKET_UPDATED, ticket);
    }
    return result.updated;
  }
}
