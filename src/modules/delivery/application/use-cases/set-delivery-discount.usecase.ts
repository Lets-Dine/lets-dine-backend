import { EventEmitter2 } from "@nestjs/event-emitter";
import { Injectable } from "@nestjs/common";
import { AuditAction, OrderItemStatus, OrderStatus, OrderType } from "@prisma/client";
import { can } from "../../../../common/auth/permissions";
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from "../../../../common/exceptions";
import { AuthEntity, isInActiveBranch } from "../../../../common/interfaces";
import { formatMinor } from "../../../../common/utils";
import { AuditLogService } from "../../../audit-logs/application/audit-log.service";
import { IOrderWithItems } from "../../../orders/domain/interfaces/order.interface";
import { OrderRepository } from "../../../orders/domain/repositories/order.repository";
import { calculateOrderTotals } from "../../../orders/domain/utils/money.util";
import { PaymentApprovalService } from "../../../payments/application/payment-approval.service";
import { PaymentRepository } from "../../../payments/domain/repositories/payment.repository";
import { PAYMENT_ERROR_MESSAGES } from "../../../payments/domain/constants";
import { RESTAURANT_ERROR_MESSAGES } from "../../../restaurants/domain/constants";
import { RestaurantRepository } from "../../../restaurants/domain/repositories/restaurant.repository";
import { DELIVERY_ERROR_MESSAGES } from "../../domain/constants";
import { DeliveryRepository } from "../../domain/repositories/delivery.repository";
import { dispatchKey } from "../delivery-payment.service";
import { SetDeliveryDiscountInput } from "../../interfaces/http/validations/set-delivery-discount.validation";

/** Statuses a delivery can still be discounted in: before it is handed to a courier, so the bill opened at dispatch and the cash to collect both carry it. */
const OPEN = new Set<OrderStatus>([OrderStatus.PENDING, OrderStatus.ACCEPTED, OrderStatus.PREPARING, OrderStatus.READY]);

/**
 * Sets a flat discount on a delivery order before it goes out. Everything downstream reads the order's own total, so the
 * courier's cash to collect, the bill opened at dispatch and the points earned on it all follow. Giving or raising a
 * discount is `payments:discount`, or a manager's PIN for anyone else, the same rule the till applies; lowering one needs neither.
 */
@Injectable()
export class SetDeliveryDiscountUsecase {
  constructor(
    private readonly orderRepository: OrderRepository,
    private readonly deliveryRepository: DeliveryRepository,
    private readonly paymentRepository: PaymentRepository,
    private readonly restaurantRepository: RestaurantRepository,
    private readonly approvalService: PaymentApprovalService,
    private readonly auditLogService: AuditLogService,
    private readonly eventEmitter: EventEmitter2
  ) {}

  async execute(orderId: string, dto: SetDeliveryDiscountInput, authEntity: AuthEntity): Promise<IOrderWithItems> {
    const scope = { restaurantId: authEntity.restaurantId, branchId: authEntity.branchId };
    const before = await this.orderRepository.findById(orderId);
    if (!before || !isInActiveBranch(authEntity, before)) throw new NotFoundException(DELIVERY_ERROR_MESSAGES.ORDER_NOT_FOUND);
    if (before.orderType !== OrderType.DELIVERY) throw new BadRequestException(DELIVERY_ERROR_MESSAGES.NOT_A_DELIVERY_ORDER);

    // Checked outside the transaction so that a refused PIN is recorded even though the change is refused. Whether it is needed
    // at all is decided inside, on the order as locked.
    const approver =
      !can(authEntity, "payments:discount") && dto.approval ? await this.approvalService.verify(dto.approval, authEntity) : null;

    const updated = await this.orderRepository.$transaction(async tx => {
      // Assigning a courier takes the same lock, so the cash they are told to collect is never agreed against a total this is changing.
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
      const order = await this.orderRepository.findById(orderId, { tx });
      if (!order) throw new NotFoundException(DELIVERY_ERROR_MESSAGES.ORDER_NOT_FOUND);
      // The status alone is not proof it never went out (an item moved back re-derives it), so a run or a dispatch bill also closes it.
      const wentOut =
        (await this.deliveryRepository.findDeliveredAssignment(scope, order.id, { tx })) !== null ||
        (await this.paymentRepository.findByIdempotencyKey(scope.restaurantId, dispatchKey(order.id), { tx })) !== null;
      // A settlement a manager has reopened has no live bill left (the old one was refunded in full), so the total can still be corrected.
      const latest = order.status === OrderStatus.SETTLE ? await this.paymentRepository.findBySessionId(order.sessionId) : null;
      const reopened = latest !== null && latest.paidAmount > 0 && latest.refundedAmount >= latest.paidAmount;
      if (!reopened) {
        if (!OPEN.has(order.status) || wentOut) throw new ConflictException(DELIVERY_ERROR_MESSAGES.DISCOUNT_TOO_LATE);
        // The courier's cash to collect was agreed against the old total when they were assigned.
        if (await this.deliveryRepository.findOpenAssignment(scope, order.id, { tx }))
          throw new ConflictException(DELIVERY_ERROR_MESSAGES.DISCOUNT_AFTER_ASSIGN);
      }

      const restaurant = await this.restaurantRepository.findByIdForBranch(order.restaurantId, order.branchId, { tx });
      if (!restaurant) throw new NotFoundException(RESTAURANT_ERROR_MESSAGES.NOT_FOUND);
      const lines = order.items
        .filter(line => line.status !== OrderItemStatus.CANCELLED)
        .map(line => ({ unitPrice: line.unitPrice, quantity: line.quantity }));
      const subtotal = lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
      if (dto.discount > subtotal) throw new BadRequestException(DELIVERY_ERROR_MESSAGES.DISCOUNT_EXCEEDS_SUBTOTAL);

      if (dto.discount > order.discount && !can(authEntity, "payments:discount")) {
        if (!approver) {
          throw new ForbiddenException({
            ...PAYMENT_ERROR_MESSAGES.APPROVAL_REQUIRED,
            // What the manager is being asked to approve, so they are not signing blind.
            detail: { reasons: ["discount"], discount: dto.discount, currency: restaurant.currency },
          });
        }
        await this.auditLogService.record(
          {
            action: AuditAction.payment_override_approved,
            subject: approver.name,
            detail: `Approved a ${formatMinor(dto.discount)} ${restaurant.currency} discount on order ${order.reference}, given by ${authEntity.name} (approver member ${approver.id})`,
          },
          authEntity,
          tx
        );
      }

      const totals = calculateOrderTotals(lines, restaurant, dto.discount, order.deliveryFee ?? 0);
      const saved = await this.orderRepository.update(order.id, totals, { tx, actorId: authEntity.sub });
      await this.auditLogService.record(
        {
          action: AuditAction.order_discount_changed,
          subject: `Order ${order.reference}`,
          detail: `Discount ${formatMinor(order.discount)} → ${formatMinor(dto.discount)} ${restaurant.currency}; total ${formatMinor(order.total)} → ${formatMinor(saved.total)}`,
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
