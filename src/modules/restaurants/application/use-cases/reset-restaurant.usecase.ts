import { Injectable } from "@nestjs/common";
import { NotFoundException } from "../../../../common/exceptions";
import { PrismaService } from "../../../../common/prisma";
import { RESTAURANT_ERROR_MESSAGES } from "../../domain/constants";

export interface IRestaurantResetResult {
  orders: number;
  payments: number;
  expenses: number;
  closes: number;
}

/**
 * Platform-admin reset: wipes a restaurant's orders and finances (sessions, orders, kitchen tickets, delivery
 * assignments/settlements, payments, tenders, refunds, invoice counters, expenses, cash-ups, supplier payments,
 * receivable reminders, loyalty entries) while keeping its setup (menu, tables, staff, accounts, payment methods,
 * customers, suppliers, stock, subscription).
 */
@Injectable()
export class ResetRestaurantUsecase {
  constructor(private readonly prisma: PrismaService) {}

  async execute(restaurantId: string): Promise<IRestaurantResetResult> {
    const exists = await this.prisma.restaurant.findUnique({ where: { id: restaurantId }, select: { id: true } });
    if (!exists) throw new NotFoundException(RESTAURANT_ERROR_MESSAGES.NOT_FOUND);

    return this.prisma.$transaction(async tx => {
      await tx.loyaltyEntry.deleteMany({ where: { restaurantId } });
      await tx.receivableReminder.deleteMany({ where: { restaurantId } });
      const expenses = await tx.expense.deleteMany({ where: { restaurantId } });
      const closes = await tx.cashClose.deleteMany({ where: { restaurantId } });
      await tx.supplierPayment.deleteMany({ where: { restaurantId } });
      await tx.paymentRefund.deleteMany({ where: { restaurantId } });
      await tx.paymentTender.deleteMany({ where: { restaurantId } });
      const payments = await tx.payment.deleteMany({ where: { restaurantId } });
      await tx.invoiceCounter.deleteMany({ where: { restaurantId } });
      await tx.deliverySettlement.deleteMany({ where: { restaurantId } });
      await tx.deliveryAssignment.deleteMany({ where: { restaurantId } });
      const orders = await tx.order.deleteMany({ where: { restaurantId } });
      await tx.diningSession.deleteMany({ where: { restaurantId } });

      return {
        orders: orders.count,
        payments: payments.count,
        expenses: expenses.count,
        closes: closes.count,
      };
    });
  }
}
