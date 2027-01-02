import { PAYMENT_ERROR_MESSAGES } from "../../../payments/domain/constants";
import { formatMinor } from "../../../../common/utils";
import { openingTenders } from "../../../payments/domain/utils/tender.util";
import { EventEmitter2 } from "@nestjs/event-emitter";
import { Injectable } from "@nestjs/common";
import { AuditAction, DeliverySettlementDirection, DeliverySettlementMethod, OrderStatus, OrderType, PaymentMethod } from "@prisma/client";
import { can } from "../../../../common/auth/permissions";
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from "../../../../common/exceptions";
import { AuthEntity, isInActiveBranch } from "../../../../common/interfaces";
import { AuditLogService } from "../../../audit-logs/application/audit-log.service";
import { LedgerRepository } from "../../../ledger/domain/repositories/ledger.repository";
import { LoyaltyService } from "../../../loyalty/application/loyalty.service";
import { PaymentMethodResolver } from "../../../money-accounts/application/payment-method-resolver.service";
import { OrderRepository } from "../../../orders/domain/repositories/order.repository";
import { IOrderWithItems } from "../../../orders/domain/interfaces/order.interface";
import { PaymentRepository } from "../../../payments/domain/repositories/payment.repository";
import { ITenderCreate } from "../../../payments/domain/repositories/payment.repository";
import { IPaymentWithItems } from "../../../payments/domain/interfaces/payment.interface";
import { DELIVERY_ERROR_MESSAGES } from "../../domain/constants";
import { DeliveryRepository } from "../../domain/repositories/delivery.repository";
import { ledgerPostingsFor } from "../../domain/utils/delivery-ledger.util";
import { SettleDeliveryOrderInput } from "../../interfaces/http/validations/settle-delivery-order.validation";
import { accountBalance } from "../../domain/utils/delivery-balance.util";
import { billOf, dispatchKey } from "../delivery-payment.service";

/**
 * Settles a delivered order: the money side of a delivery, in one transaction.
 *
 *  - The sale is booked as the order's `Payment` — cash when the courier collected it at the door (or
 *    there was no courier), card when the order was already paid — so it is counted in the cash book
 *    like any other sale. A cash-on-delivery bill was already opened when the order went out
 *    (`DeliveryPaymentService`); the cash the courier brings back is added to that bill as its collection.
 *  - The cash the courier collected is received from them. That cash is the payment above, so it posts
 *    nothing further: counting it again as income would double it.
 *  - The courier's fee is paid now (an expense, posted to the cash book) or left owed. Leaving it
 *    owed is the point of `payFee: false`: it stays on the courier's account and is paid later from
 *    their page.
 *  - The order completes.
 *
 * Paying a fee takes money from the drawer, so it needs the cash book's `ledger:manage`; whoever works
 * the pass can still settle the order and leave the fee for a manager.
 */
@Injectable()
export class SettleDeliveryOrderUsecase {
  constructor(
    private readonly deliveryRepository: DeliveryRepository,
    private readonly orderRepository: OrderRepository,
    private readonly paymentRepository: PaymentRepository,
    private readonly ledgerRepository: LedgerRepository,
    private readonly auditLogService: AuditLogService,
    private readonly eventEmitter: EventEmitter2,
    private readonly loyaltyService: LoyaltyService,
    private readonly paymentMethodResolver: PaymentMethodResolver
  ) {}

  async execute(orderId: string, dto: SettleDeliveryOrderInput, authEntity: AuthEntity): Promise<IOrderWithItems> {
    const scope = { restaurantId: authEntity.restaurantId, branchId: authEntity.branchId };

    const order = await this.orderRepository.findById(orderId);
    if (!order || !isInActiveBranch(authEntity, order)) throw new NotFoundException(DELIVERY_ERROR_MESSAGES.ORDER_NOT_FOUND);
    if (order.orderType !== OrderType.DELIVERY) throw new BadRequestException(DELIVERY_ERROR_MESSAGES.NOT_A_DELIVERY_ORDER);
    if (order.status !== OrderStatus.SETTLE) throw new ConflictException(DELIVERY_ERROR_MESSAGES.ORDER_NOT_TO_SETTLE);

    const run = await this.deliveryRepository.findDeliveredAssignment(scope, orderId);
    const payFee = dto.payFee && run !== null && run.courierFee > 0;
    if (run && dto.cashHandedOver !== undefined && dto.cashHandedOver > (run.cashCollected ?? 0))
      throw new ConflictException(DELIVERY_ERROR_MESSAGES.SETTLE_TOO_MUCH_CASH);
    if (dto.credit && run && (run.cashCollected ?? 0) > 0) throw new ConflictException(DELIVERY_ERROR_MESSAGES.CREDIT_AFTER_CASH);
    if (payFee && !can(authEntity, "ledger:manage")) throw new ForbiddenException(DELIVERY_ERROR_MESSAGES.FEE_NEEDS_MANAGER);

    const courier = run ? (run.riderName ?? run.partnerName ?? "the courier") : null;

    const paidUpFront = run !== null && run.cashToCollect === 0;
    const chosen = run?.paymentMethodConfigId ?? null;

    const updated = await this.deliveryRepository.$transaction(async tx => {
      // Locked and checked again: a step back (`StepBackDeliveryUsecase`) may have landed since the check above.
      const [locked] = await tx.$queryRaw<{ status: OrderStatus }[]>`SELECT status FROM orders WHERE id = ${order.id}::uuid FOR UPDATE`;
      if (locked?.status !== OrderStatus.SETTLE) throw new ConflictException(DELIVERY_ERROR_MESSAGES.ORDER_NOT_TO_SETTLE);
      // A reopened order's discount can change its total between the read above and this lock: refuse the stale bill rather than issue it.
      if ((await this.orderRepository.findById(order.id, { tx }))?.total !== order.total)
        throw new ConflictException(DELIVERY_ERROR_MESSAGES.ORDER_NOT_TO_SETTLE);
      // The method the customer paid with at the door, when one was picked: it decides the method and the account the money lands in.
      const route = chosen
        ? await this.paymentMethodResolver.resolve({ ...scope, paymentMethodConfigId: chosen, accountId: run?.paymentAccountId }, { tx })
        : null;
      // Cash when it was taken at the door or there is no courier to say otherwise; card when it was paid up front.
      const method = route?.method ?? (paidUpFront ? PaymentMethod.CARD : PaymentMethod.CASH);
      // Only what the courier actually handed over is paid. A short hand-over leaves the rest owed by the customer, the
      // way a part-paid bill at the till does — never booked as fully collected. A non-cash method never passes through the
      // courier's hands, so it is the whole bill.
      const viaCourier = method === PaymentMethod.CASH && run !== null && !paidUpFront;
      // With no courier, payments the cashier lists are the whole payment; without any, the bill was paid in full as before.
      const listed = run === null && (dto.tenders?.length ?? 0) > 0;
      const collected = dto.credit || listed ? 0 : viaCourier ? Math.min(Math.max(run?.cashCollected ?? 0, 0), order.total) : order.total;
      const tender = { method, amount: collected, paymentMethodConfigId: route?.paymentMethodConfigId, accountId: route?.accountId };
      // What the customer paid the restaurant directly, each through a method the branch has set up.
      const direct: ITenderCreate[] = [];
      for (const part of dto.tenders ?? []) {
        const via = await this.paymentMethodResolver.resolve(
          { ...scope, paymentMethodConfigId: part.paymentMethodConfigId, method: part.method ?? undefined },
          { tx }
        );
        direct.push({
          amount: part.amount,
          method: via.method,
          paymentMethodConfigId: via.paymentMethodConfigId,
          accountId: via.accountId,
          reference: part.reference,
        });
      }
      const paid = collected + direct.reduce((sum, part) => sum + part.amount, 0);
      if (paid > order.total) throw new ConflictException(PAYMENT_ERROR_MESSAGES.TENDERS_EXCEED_TOTAL);
      const parts = [...(collected > 0 ? [tender] : []), ...direct];
      const tenders = direct.length === 0 && collected === order.total ? (route ? [tender] : undefined) : parts;
      // Whatever is not paid is left owed by the customer, the way a part-paid bill at the till is.
      if (paid < order.total && !order.customerId) throw new BadRequestException(PAYMENT_ERROR_MESSAGES.CREDIT_NEEDS_CUSTOMER);
      // Where the courier's fee is paid from, checked against the kind of money it is.
      const feeRoute = payFee
        ? await this.paymentMethodResolver.resolve(
            {
              ...scope,
              method: dto.feeMethod === DeliverySettlementMethod.CASH ? PaymentMethod.CASH : PaymentMethod.CARD,
              accountId: dto.payFromAccountId,
            },
            { tx }
          )
        : null;
      const now = new Date();
      // A cash-on-delivery bill was opened when the order went out, so the courier's cash is collected against it. Otherwise
      // (paid up front, or a dispatch that never opened one) the bill is booked here, as it always was.
      const opened = await this.paymentRepository.findByIdempotencyKey(scope.restaurantId, dispatchKey(order.id), { tx });
      let payment: IPaymentWithItems;
      if (opened) {
        // The cash may already have been recorded against this bill from Receivables: only what is still owed is added,
        // so settling after that does not count the same money twice (or trip the over-owed check).
        let owed = opened.total - opened.paidAmount;
        for (const part of parts) {
          const amount = Math.min(part.amount, owed);
          if (amount <= 0) continue;
          owed -= amount;
          const added = await this.paymentRepository.addTender(
            opened.id,
            { ...scope, createdBy: authEntity.sub, createdByName: authEntity.name },
            { ...part, amount },
            { tx }
          );
          if (!added) throw new ConflictException(PAYMENT_ERROR_MESSAGES.OVER_OWED);
        }
        payment = (await this.paymentRepository.findById(opened.id, scope.restaurantId, scope.branchId, { tx })) ?? opened;
      } else {
        payment = await this.paymentRepository.create(
          {
            ...billOf(order, authEntity),
            ...openingTenders(order.total, method, tenders),
            method,
          },
          { tx }
        );
        // Points commit with the bill they were earned on (a part-paid bill earns on what it was charged, as at the till).
        await this.loyaltyService.earnForPayment({ ...payment, orderId: order.id }, tx);
      }

      const completed = await this.orderRepository.update(
        order.id,
        { status: OrderStatus.COMPLETED, paidAt: now, completedAt: now },
        { tx, actorId: authEntity.sub }
      );

      if (run) {
        const note = `Order ${order.reference}`;
        const account = { accountKind: run.accountKind, accountId: run.accountId, orderId: order.id };
        const by = { createdBy: authEntity.sub, createdByName: authEntity.name };

        // The courier's cash for this order comes in. The payment above already counts it as a sale.
        // After a reopen the courier's cash and fee may already be on their account: only what is not is posted.
        const alreadyCollected = await this.deliveryRepository.sumOrderSettlements(order.id, DeliverySettlementDirection.COLLECT, { tx });
        const alreadyPaid = await this.deliveryRepository.sumOrderSettlements(order.id, DeliverySettlementDirection.PAYOUT, { tx });
        // Handing over less than was collected leaves the rest on the courier's account as cash held, to be received later.
        // Never more than the courier still holds: a manager may already have received some of it on its own.
        const totals = await this.deliveryRepository.sumAccount(scope, { kind: run.accountKind, id: run.accountId }, { tx });
        const toCollect = Math.min(
          (run.cashCollected ?? 0) - alreadyCollected,
          dto.cashHandedOver ?? Number.MAX_SAFE_INTEGER,
          Math.max(accountBalance(totals).cashHeld, 0)
        );
        if (toCollect > 0) {
          await this.deliveryRepository.createSettlement(
            {
              ...scope,
              ...account,
              ...by,
              direction: DeliverySettlementDirection.COLLECT,
              amount: toCollect,
              offset: 0,
              method: DeliverySettlementMethod.CASH,
              note,
            },
            { tx }
          );
        }

        const feeDue = run.courierFee - alreadyPaid;
        if (payFee && feeDue > 0) {
          const fee = await this.deliveryRepository.createSettlement(
            {
              ...scope,
              ...account,
              ...by,
              direction: DeliverySettlementDirection.PAYOUT,
              amount: feeDue,
              offset: 0,
              method: dto.feeMethod,
              note,
            },
            { tx }
          );
          for (const posting of ledgerPostingsFor(fee)) {
            await this.ledgerRepository.createExpense(
              {
                ...scope,
                ...posting,
                accountId: feeRoute?.accountId,
                note: `${courier} · ${note}`,
                createdBy: authEntity.sub,
                createdByName: authEntity.name,
                deliverySettlementId: fee.id,
              },
              { tx }
            );
          }
          await this.auditLogService.record(
            {
              action: AuditAction.delivery_settled,
              subject: courier ?? "Courier",
              detail: `Paid ${formatMinor(feeDue)} for ${note} (${dto.feeMethod.toLowerCase()})`,
            },
            authEntity,
            tx
          );
        }
      }

      await this.auditLogService.record(
        {
          action: AuditAction.payment_completed,
          subject: `Order ${order.reference}`,
          detail: `Settled ${formatMinor(payment.total)} ${payment.currency} via ${payment.method}${payment.paymentStatus === "PAID" ? "" : ` (${payment.paymentStatus}, ${formatMinor(payment.total - payment.paidAmount)} owed)`}${run ? ` — ${courier} ${payFee ? "paid" : "fee left owed"}` : ""}`,
        },
        authEntity,
        tx
      );
      await this.auditLogService.record(
        { action: AuditAction.order_status_changed, subject: `Order ${order.reference}`, detail: `${order.status} → ${completed.status}` },
        authEntity,
        tx
      );
      return completed;
    });

    this.eventEmitter.emit("order.updated", updated);
    return updated;
  }
}
