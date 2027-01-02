import { Injectable } from "@nestjs/common";
import { AuditAction } from "@prisma/client";
import { formatMinor } from "../../../../common/utils";
import { ConflictException, NotFoundException } from "../../../../common/exceptions";
import { AuthEntity } from "../../../../common/interfaces";
import { AuditLogService } from "../../../audit-logs/application/audit-log.service";
import { PAYMENT_ERROR_MESSAGES } from "../../domain/constants";
import { IPaymentWithItems } from "../../domain/interfaces/payment.interface";
import { PaymentRepository } from "../../domain/repositories/payment.repository";

/**
 * Undoes a refund made by mistake: the refund and its cash-book outflow are removed and the bill is back to
 * what it was before. The audit log keeps who did it, the amount and the credit note number it used.
 * ponytail: the credit note's number is not reused, so the numbered series keeps a gap; the audit entry names it.
 */
@Injectable()
export class VoidRefundUsecase {
  constructor(
    private readonly paymentRepository: PaymentRepository,
    private readonly auditLogService: AuditLogService
  ) {}

  async execute(paymentId: string, refundId: string, authEntity: AuthEntity): Promise<IPaymentWithItems> {
    const { restaurantId, branchId } = authEntity;
    return this.paymentRepository.$transaction(async tx => {
      const existing = await this.paymentRepository.findById(paymentId, restaurantId, branchId, { tx });
      if (!existing) throw new NotFoundException(PAYMENT_ERROR_MESSAGES.NOT_FOUND);
      const refund = existing.refunds.find(r => r.id === refundId);
      if (!refund) throw new NotFoundException(PAYMENT_ERROR_MESSAGES.REFUND_NOT_FOUND);

      // Deleting is the claim: a second click finds nothing left to delete.
      const gone = await tx.paymentRefund.deleteMany({ where: { id: refundId, paymentId, restaurantId, branchId } });
      if (gone.count === 0) throw new ConflictException(PAYMENT_ERROR_MESSAGES.REFUND_NOT_FOUND);
      await tx.expense.deleteMany({ where: { paymentRefundId: refundId } });
      await tx.payment.update({ where: { id: paymentId }, data: { refundedAmount: { decrement: refund.amount } } });

      await this.auditLogService.record(
        {
          action: AuditAction.payment_refunded,
          subject: `Payment ${paymentId}`,
          detail: `Voided refund of ${formatMinor(refund.amount)} ${existing.currency} via ${refund.method}${
            refund.creditNoteNumber !== null ? ` (credit note ${refund.fiscalYear}-${refund.creditNoteNumber} withdrawn)` : ""
          }`,
        },
        authEntity,
        tx
      );
      return (await this.paymentRepository.findById(paymentId, restaurantId, branchId, { tx })) as IPaymentWithItems;
    });
  }
}
