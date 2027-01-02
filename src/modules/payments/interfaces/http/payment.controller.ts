import { Body, Controller, Delete, Get, Param, Post, Query, UseGuards } from "@nestjs/common";
import { AbilityGuard, AuthGuard, AuthUser, CheckPolicies, checkPermissionRules } from "../../../../common/auth";
import { ParseUuidPipe } from "../../../../common/pipes/parse-uuid.pipe";
import { type AuthEntity, IHttpResponse, PaginatedResponse } from "../../../../common/interfaces";
import { buildHttpResponse } from "../../../../common/utils";
import { CollectPaymentDto, RefundPaymentDto } from "../../application/dto/collect-payment.dto";
import { CompletePaymentDto } from "../../application/dto/complete-payment.dto";
import { FetchPaymentsDto } from "../../application/dto/fetch-payments.dto";
import { CollectPaymentUsecase } from "../../application/use-cases/collect-payment.usecase";
import { VoidRefundUsecase } from "../../application/use-cases/void-refund.usecase";
import { RefundPaymentUsecase } from "../../application/use-cases/refund-payment.usecase";
import { ListPaymentApproversUsecase, IPaymentApprover } from "../../application/use-cases/list-payment-approvers.usecase";
import { CompletePaymentUsecase } from "../../application/use-cases/complete-payment.usecase";
import { FetchBilledItemsUsecase } from "../../application/use-cases/fetch-billed-items.usecase";
import { GetPaymentUsecase, RecordPaymentPrintUsecase } from "../../application/use-cases/get-payment.usecase";
import { PaymentRegisterDto } from "../../application/dto/payment-register.dto";
import { FetchPaymentsSummaryDto } from "../../application/dto/fetch-payments-summary.dto";
import { PaymentRegisterUsecase, SummarizePaymentsUsecase } from "../../application/use-cases/summarize-payments.usecase";
import { ListPaymentsUsecase } from "../../application/use-cases/list-payments.usecase";
import { PAYMENT_SUCCESS_MESSAGES } from "../../domain/constants";
import { IPaymentRegister, IPaymentsSummary, IPaymentWithItems } from "../../domain/interfaces/payment.interface";

@Controller("restaurant/payments")
export class PaymentController {
  constructor(
    private readonly completePaymentUsecase: CompletePaymentUsecase,
    private readonly listPaymentsUsecase: ListPaymentsUsecase,
    private readonly summarizePaymentsUsecase: SummarizePaymentsUsecase,
    private readonly paymentRegisterUsecase: PaymentRegisterUsecase,
    private readonly getPaymentUsecase: GetPaymentUsecase,
    private readonly recordPaymentPrintUsecase: RecordPaymentPrintUsecase,
    private readonly collectPaymentUsecase: CollectPaymentUsecase,
    private readonly refundPaymentUsecase: RefundPaymentUsecase,
    private readonly voidRefundUsecase: VoidRefundUsecase,
    private readonly fetchBilledItemsUsecase: FetchBilledItemsUsecase,
    private readonly listPaymentApproversUsecase: ListPaymentApproversUsecase
  ) {}

  @Post()
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["orders:advance"]]))
  async complete(@Body() dto: CompletePaymentDto, @AuthUser() authEntity: AuthEntity): Promise<IHttpResponse<IPaymentWithItems>> {
    const payment = await this.completePaymentUsecase.execute(dto, authEntity);
    return buildHttpResponse(payment, PAYMENT_SUCCESS_MESSAGES.PAYMENT_COMPLETED);
  }

  /** Collect (part of) what a bill still owes — a split's second half or a credit sale being settled. */
  @Post(":id/collections")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["orders:advance"]]))
  async collect(
    @Param("id", ParseUuidPipe) id: string,
    @Body() dto: CollectPaymentDto,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<IPaymentWithItems>> {
    return buildHttpResponse(await this.collectPaymentUsecase.execute(id, dto, authEntity), PAYMENT_SUCCESS_MESSAGES.PAYMENT_COLLECTED);
  }

  @Post(":id/refunds")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["ledger:manage"]]))
  async refund(
    @Param("id", ParseUuidPipe) id: string,
    @Body() dto: RefundPaymentDto,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<IPaymentWithItems>> {
    return buildHttpResponse(await this.refundPaymentUsecase.execute(id, dto, authEntity), PAYMENT_SUCCESS_MESSAGES.PAYMENT_REFUNDED);
  }

  @Delete(":id/refunds/:refundId")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["ledger:manage"]]))
  async voidRefund(
    @Param("id", ParseUuidPipe) id: string,
    @Param("refundId", ParseUuidPipe) refundId: string,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<IPaymentWithItems>> {
    return buildHttpResponse(await this.voidRefundUsecase.execute(id, refundId, authEntity), PAYMENT_SUCCESS_MESSAGES.REFUND_VOIDED);
  }

  /** Logs a print of the invoice and says which one it is; call before printing so a reprint can read "Copy of Original". */
  @Post(":id/prints")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["orders:advance"]]))
  async print(@Param("id", ParseUuidPipe) id: string, @AuthUser() authEntity: AuthEntity): Promise<IHttpResponse<{ printCount: number }>> {
    return buildHttpResponse(await this.recordPaymentPrintUsecase.execute(id, authEntity), PAYMENT_SUCCESS_MESSAGES.PAYMENT_FETCHED);
  }

  @Get()
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["payments:view"]]))
  async fetchAll(
    @Query() query: FetchPaymentsDto,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<PaginatedResponse<IPaymentWithItems>>> {
    const payments = await this.listPaymentsUsecase.execute(query, authEntity);
    return buildHttpResponse(payments, PAYMENT_SUCCESS_MESSAGES.PAYMENTS_FETCHED);
  }

  /** Declared before `:id`, which would otherwise take "summary" for an id. */
  /** Who this cashier can ask to approve a discount or a changed bill. */
  @Get("approvers")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["orders:advance"]]))
  async approvers(@AuthUser() authEntity: AuthEntity): Promise<IHttpResponse<IPaymentApprover[]>> {
    return buildHttpResponse(await this.listPaymentApproversUsecase.execute(authEntity), PAYMENT_SUCCESS_MESSAGES.APPROVERS_FETCHED);
  }

  @Get("summary")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["payments:view"]]))
  async summarize(@Query() query: FetchPaymentsSummaryDto, @AuthUser() authEntity: AuthEntity): Promise<IHttpResponse<IPaymentsSummary>> {
    return buildHttpResponse(
      await this.summarizePaymentsUsecase.execute(query, authEntity),
      PAYMENT_SUCCESS_MESSAGES.PAYMENTS_SUMMARY_FETCHED
    );
  }

  /** Declared before `:id`. A fiscal year's invoices and credit notes for the books; restaurant-wide, so managers and owners only. */
  @Get("register")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["ledger:manage"]]))
  async register(@Query() query: PaymentRegisterDto, @AuthUser() authEntity: AuthEntity): Promise<IHttpResponse<IPaymentRegister>> {
    return buildHttpResponse(await this.paymentRegisterUsecase.execute(query, authEntity), PAYMENT_SUCCESS_MESSAGES.PAYMENTS_FETCHED);
  }

  /** Declared before `:id`. Which order lines split bills already cover on a session. */
  @Get("billed")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["payments:view"]]))
  async billed(
    @Query("sessionId", ParseUuidPipe) sessionId: string,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<{ orderItemId: string; quantity: number }[]>> {
    return buildHttpResponse(await this.fetchBilledItemsUsecase.execute(sessionId, authEntity), PAYMENT_SUCCESS_MESSAGES.PAYMENTS_FETCHED);
  }

  @Get(":id")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["payments:view"]]))
  async fetchOne(@Param("id", ParseUuidPipe) id: string, @AuthUser() authEntity: AuthEntity): Promise<IHttpResponse<IPaymentWithItems>> {
    const payment = await this.getPaymentUsecase.execute(id, authEntity);
    return buildHttpResponse(payment, PAYMENT_SUCCESS_MESSAGES.PAYMENT_FETCHED);
  }
}
