import { EventEmitter2 } from "@nestjs/event-emitter";
import { Injectable } from "@nestjs/common";
import { AuditAction, OrderStatus, OrderType, PaymentStatus, TenderStatus } from "@prisma/client";
import { BadRequestException, ConflictException, NotFoundException } from "../../../../common/exceptions";
import { AuthEntity, isInActiveBranch } from "../../../../common/interfaces";
import { formatMinor } from "../../../../common/utils";
import { AuditLogService } from "../../../audit-logs/application/audit-log.service";
import { LoyaltyService } from "../../../loyalty/application/loyalty.service";
import { PaymentMethodResolver } from "../../../money-accounts/application/payment-method-resolver.service";
import { IOrderWithItems } from "../../../orders/domain/interfaces/order.interface";
import { OrderRepository } from "../../../orders/domain/repositories/order.repository";
import { PAYMENT_ERROR_MESSAGES } from "../../../payments/domain/constants";
import { PaymentRepository } from "../../../payments/domain/repositories/payment.repository";
import { DELIVERY_ERROR_MESSAGES } from "../../domain/constants";
import { ReopenDeliveryOrderInput } from "../../interfaces/http/validations/reopen-delivery-order.validation";

/**
 * Takes a settled delivery back to SETTLE so a manager can correct it (a missed discount, a bill that should have stayed on
 * credit) and settle it again. An issued invoice is never edited, so the settlement is reversed the way the books want it:
 * every collection is refunded in full (a credit note each, the cash book hearing it), the old bill's retry key is freed,
 * and the points it earned are taken back. Settling again issues a new invoice. Net cash stays right: money in, money out, money in.
 *
 * Only a bill collected in full and not yet refunded can be reopened: a part-paid or credit bill still has a balance owed on
 * the old invoice, and reversing that would need a way to void a receivable that does not exist.
 * The courier's own account is untouched — what they handed over stays handed over, and settling again does not repeat it.
 */
@Injectable()
export class ReopenDeliveryOrderUsecase {
  constructor(
    private readonly orderRepository: OrderRepository,
    private readonly paymentRepository: PaymentRepository,
    private readonly loyaltyService: LoyaltyService,
    private readonly paymentMethodResolver: PaymentMethodResolver,
    private readonly auditLogService: AuditLogService,
    private readonly eventEmitter: EventEmitter2
  ) {}

  async execute(orderId: string, dto: ReopenDeliveryOrderInput, authEntity: AuthEntity): Promise<IOrderWithItems> {
    const { restaurantId, branchId } = authEntity;
    const updated = await this.orderRepository.$transaction(async tx => {
      // The lock settling and stepping back take, so a reopen can't cross either.
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
      const order = await this.orderRepository.findById(orderId, { tx });
      if (!order || !isInActiveBranch(authEntity, order)) throw new NotFoundException(DELIVERY_ERROR_MESSAGES.ORDER_NOT_FOUND);
      if (order.orderType !== OrderType.DELIVERY) throw new BadRequestException(DELIVERY_ERROR_MESSAGES.NOT_A_DELIVERY_ORDER);
      if (order.status !== OrderStatus.COMPLETED) throw new ConflictException(DELIVERY_ERROR_MESSAGES.CANT_REOPEN);

      const latest = await this.paymentRepository.findBySessionId(order.sessionId);
      const payment = latest && (await this.paymentRepository.findById(latest.id, restaurantId, branchId, { tx }));
      if (!payment || payment.paymentStatus !== PaymentStatus.PAID || payment.paidAmount < payment.total || payment.refundedAmount > 0) {
        throw new ConflictException(DELIVERY_ERROR_MESSAGES.CANT_REOPEN);
      }

      const actor = { restaurantId, branchId, createdBy: authEntity.sub, createdByName: authEntity.name };
      for (const tender of payment.tenders.filter(t => t.status === TenderStatus.SUCCEEDED)) {
        // Back the way the money came in, from the account it landed in.
        const route = tender.accountId
          ? { method: tender.method, paymentMethodConfigId: tender.paymentMethodConfigId, accountId: tender.accountId }
          : await this.paymentMethodResolver.resolve({ restaurantId, branchId, method: tender.method }, { tx });
        const refund = await this.paymentRepository.addRefund(
          payment.id,
          actor,
          {
            amount: tender.amount,
            ...route,
            tenderId: tender.id,
            reason: `Settlement reopened: ${dto.reason}`,
            idempotencyKey: `reopen:${tender.id}`,
          },
          { tx }
        );
        if (!refund) throw new ConflictException(PAYMENT_ERROR_MESSAGES.OVER_REFUND);
      }
      await this.paymentRepository.retireKey(payment.id, { tx });
      await this.loyaltyService.reverseForPayment({ ...payment, orderId: order.id }, tx);

      const saved = await this.orderRepository.update(
        order.id,
        { status: OrderStatus.SETTLE, paidAt: null, completedAt: null },
        { tx, actorId: authEntity.sub }
      );
      await this.auditLogService.record(
        {
          action: AuditAction.payment_refunded,
          subject: `Order ${order.reference}`,
          detail: `Reopened a settled delivery: refunded ${formatMinor(payment.paidAmount)} ${payment.currency} in full — ${dto.reason}`,
        },
        authEntity,
        tx
      );
      await this.auditLogService.record(
        { action: AuditAction.order_status_changed, subject: `Order ${order.reference}`, detail: `COMPLETED → SETTLE (reopened)` },
        authEntity,
        tx
      );
      return saved;
    });

    this.eventEmitter.emit("order.updated", updated);
    return updated;
  }
}
