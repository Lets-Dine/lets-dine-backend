import { Injectable, Logger } from "@nestjs/common";
import { EmailService } from "../../../../common/email";
import { paymentProofEmail } from "../../../../common/email/templates/payment-proof.email";
import { BadRequestException, NotFoundException } from "../../../../common/exceptions";
import { AuthEntity } from "../../../../common/interfaces";
import { PrismaService } from "../../../../common/prisma";
import { BILLING_ERROR_MESSAGES } from "../../domain/constants";
import { IInvoice } from "../../domain/interfaces/billing.interface";
import { InvoiceRepository } from "../../domain/repositories/invoice.repository";
import { SubscriptionRepository } from "../../domain/repositories/subscription.repository";

/**
 * The owner says they paid by scanning our eSewa QR and attaches the statement screenshot.
 * The invoice stays open: the team checks the screenshot against the eSewa statement and marks it paid.
 * The sales team (SALES_EMAIL, comma separated) is emailed the details; a mail problem never undoes the submission.
 */
@Injectable()
export class SubmitPaymentProofUsecase {
  private readonly logger = new Logger(SubmitPaymentProofUsecase.name);

  constructor(
    private readonly invoiceRepository: InvoiceRepository,
    private readonly subscriptionRepository: SubscriptionRepository,
    private readonly prisma: PrismaService,
    private readonly emailService: EmailService
  ) {}

  async execute(invoiceId: string, url: string, authEntity: AuthEntity, now: Date = new Date()): Promise<IInvoice> {
    const invoice = await this.invoiceRepository.findById(invoiceId);
    if (!invoice || invoice.restaurantId !== authEntity.restaurantId) throw new NotFoundException(BILLING_ERROR_MESSAGES.INVOICE_NOT_FOUND);
    if (!(await this.invoiceRepository.attachPaymentProofIfOpen(invoice.id, url, now))) {
      throw new BadRequestException(BILLING_ERROR_MESSAGES.INVOICE_NOT_OPEN);
    }
    await this.notifySales(invoice, url, authEntity, now);
    return { ...invoice, paymentProofUrl: url, paymentProofAt: now };
  }

  private async notifySales(invoice: IInvoice, proofUrl: string, authEntity: AuthEntity, now: Date): Promise<void> {
    try {
      const recipients = (process.env.SALES_EMAIL ?? "")
        .split(",")
        .map(e => e.trim())
        .filter(Boolean);
      if (recipients.length === 0) {
        this.logger.warn(`SALES_EMAIL is not set: no sales email for invoice ${invoice.number}`);
        return;
      }
      const [restaurant, subscription] = await Promise.all([
        this.prisma.restaurant.findUnique({ where: { id: invoice.restaurantId }, select: { name: true, slug: true } }),
        this.subscriptionRepository.findDetailById(invoice.subscriptionId),
      ]);
      const mail = paymentProofEmail({
        restaurantName: restaurant?.name ?? "A restaurant",
        restaurantSlug: restaurant?.slug ?? "",
        submittedBy: { name: authEntity.name, email: authEntity.email },
        invoiceNumber: invoice.number,
        kind: invoice.kind === "UPGRADE" ? "Upgrade" : "Renewal",
        planName: subscription?.plan.name ?? "",
        amount: invoice.amount,
        currency: invoice.currency,
        periodStart: invoice.periodStart,
        periodEnd: invoice.periodEnd,
        proofUrl,
        submittedAt: now,
      });
      const results = await Promise.allSettled(recipients.map(to => this.emailService.send({ ...mail, to })));
      for (const r of results)
        if (r.status === "rejected") this.logger.error(`Sales email failed for invoice ${invoice.number}: ${String(r.reason)}`);
    } catch (error) {
      this.logger.error(`Sales email failed for invoice ${invoice.number}: ${String(error)}`);
    }
  }
}
