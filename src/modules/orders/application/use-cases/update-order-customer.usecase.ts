import { Injectable } from "@nestjs/common";
import { OrderStatus, OrderType } from "@prisma/client";
import { EventEmitter2 } from "@nestjs/event-emitter";
import { BadRequestException, ConflictException, NotFoundException } from "../../../../common/exceptions";
import { AuthEntity, isInActiveBranch } from "../../../../common/interfaces";
import { CustomerRepository } from "../../../customers/domain/repositories/customer.repository";
import { ORDER_ERROR_MESSAGES } from "../../domain/constants";
import { IOrderWithItems } from "../../domain/interfaces/order.interface";
import { OrderRepository } from "../../domain/repositories/order.repository";
import { UpdateOrderCustomerInput } from "../../interfaces/http/validations/update-order-customer.validation";

/** Still open and unbilled: nothing has booked points or credit to whoever is on it. */
function isOpen(order: IOrderWithItems): boolean {
  return !order.paidAt && order.status !== OrderStatus.COMPLETED && order.status !== OrderStatus.CANCELLED;
}

/**
 * Staff adding, replacing or removing who an order is for. A delivery order's customer belongs to its delivery session,
 * so it is never changed here. At a table the customer is the visit's, so every open order of that visit follows —
 * otherwise one bill could end up under two people. Once paid (or part-paid by item) the old customer already has the
 * points and credit, so it is refused.
 */
@Injectable()
export class UpdateOrderCustomerUsecase {
  constructor(
    private readonly orderRepository: OrderRepository,
    private readonly customerRepository: CustomerRepository,
    private readonly eventEmitter: EventEmitter2
  ) {}

  async execute(id: string, dto: UpdateOrderCustomerInput, authEntity: AuthEntity): Promise<IOrderWithItems> {
    const saved: IOrderWithItems[] = [];
    const updated = await this.orderRepository.$transaction(async tx => {
      const existing = await this.orderRepository.findById(id, { tx });
      if (!existing || !isInActiveBranch(authEntity, existing)) throw new NotFoundException(ORDER_ERROR_MESSAGES.NOT_FOUND);
      if (existing.orderType === OrderType.DELIVERY || !isOpen(existing))
        throw new BadRequestException(ORDER_ERROR_MESSAGES.CUSTOMER_LOCKED);

      const visit = existing.tableId && !existing.floorId;
      if (visit) await this.orderRepository.lockTable(existing.tableId!, { tx });
      const targets = visit
        ? (await this.orderRepository.findBySessionId(existing.sessionId, existing.restaurantId, existing.branchId)).filter(isOpen)
        : [existing];
      for (const order of targets) {
        if (await this.orderRepository.hasBilledItems({ orderId: order.id }, { tx }))
          throw new ConflictException(ORDER_ERROR_MESSAGES.ITEM_BILLED);
      }

      const customer = dto.customer
        ? await this.customerRepository.upsert(
            { restaurantId: authEntity.restaurantId, phone: dto.customer.phone.trim(), name: dto.customer.name.trim() },
            { tx }
          )
        : null;

      let result = existing;
      for (const order of targets) {
        const next = await this.orderRepository.update(order.id, { customerId: customer?.id ?? null }, { tx, actorId: authEntity.sub });
        saved.push(next);
        if (order.id === id) result = next;
      }
      return result;
    });
    for (const order of saved) this.eventEmitter.emit("order.updated", order);
    return updated;
  }
}
