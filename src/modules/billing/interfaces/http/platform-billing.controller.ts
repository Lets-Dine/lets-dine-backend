import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Put, Query, UseGuards } from "@nestjs/common";
import { PlatformGuard } from "../../../../common/auth";
import { IHttpResponse, PaginatedResponse } from "../../../../common/interfaces";
import { ParseUuidPipe } from "../../../../common/pipes";
import { buildHttpResponse } from "../../../../common/utils";
import { PaymentQrDto } from "../../application/dto/payment-proof.dto";
import { PaymentQrService } from "../../application/payment-qr.service";
import {
  CreateUploadSignatureUsecase,
  type IUploadSignature,
} from "../../../uploads/application/use-cases/create-upload-signature.usecase";
import { FetchPlatformTenantsDto } from "../../application/dto/fetch-platform-tenants.dto";
import { FetchPlatformTenantCountsUsecase } from "../../application/use-cases/fetch-platform-tenant-counts.usecase";
import { FetchPlatformTenantsUsecase } from "../../application/use-cases/fetch-platform-tenants.usecase";
import { UpdatePlansDto } from "../../application/dto/update-plans.dto";
import { AdjustSubscriptionDto, CancelSubscriptionDto, ReactivateSubscriptionDto } from "../../application/dto/subscription-edit.dto";
import { AdjustSubscriptionUsecase } from "../../application/use-cases/adjust-subscription.usecase";
import { CancelSubscriptionUsecase } from "../../application/use-cases/cancel-subscription.usecase";
import { FetchSubscriptionChangesUsecase } from "../../application/use-cases/fetch-subscription-changes.usecase";
import { ReactivateSubscriptionUsecase } from "../../application/use-cases/reactivate-subscription.usecase";
import { AssignPlanDto } from "../../application/dto/assign-plan.dto";
import { FetchPlatformInvoicesDto } from "../../application/dto/fetch-platform-invoices.dto";
import { GenerateInvoicesDto } from "../../application/dto/generate-invoices.dto";
import { MarkInvoicePaidDto } from "../../application/dto/mark-invoice-paid.dto";
import { AssignPlanUsecase } from "../../application/use-cases/assign-plan.usecase";
import { FetchPlatformPlansUsecase } from "../../application/use-cases/fetch-platform-plans.usecase";
import { UpdatePlatformPlansUsecase } from "../../application/use-cases/update-platform-plans.usecase";
import { FetchPlatformInvoicesUsecase } from "../../application/use-cases/fetch-platform-invoices.usecase";
import { IRollComplimentaryResult, RollComplimentaryPeriodsUsecase } from "../../application/use-cases/roll-complimentary-periods.usecase";
import { RecordRenewalPaymentUsecase } from "../../application/use-cases/record-renewal-payment.usecase";
import { MarkInvoicePaidUsecase } from "../../application/use-cases/mark-invoice-paid.usecase";
import { IRunLifecycleResult, RunLifecycleUsecase } from "../../application/use-cases/run-lifecycle.usecase";
import { BILLING_SUCCESS_MESSAGES, INVOICE_LEAD_DAYS } from "../../domain/constants";
import {
  IInvoice,
  IPlatformPlans,
  ISubscriptionChange,
  ISubscriptionView,
  ITenantListItem,
  ITenantViewCounts,
} from "../../domain/interfaces/billing.interface";

/**
 * Operator-side billing, behind the platform key like restaurant onboarding.
 * Complimentary roll-forward and the lifecycle sweep are the same use cases the
 * daily job runs, so an operator can still trigger either by hand.
 */
@Controller("platform/billing")
@UseGuards(PlatformGuard)
export class PlatformBillingController {
  constructor(
    private readonly adjustSubscriptionUsecase: AdjustSubscriptionUsecase,
    private readonly cancelSubscriptionUsecase: CancelSubscriptionUsecase,
    private readonly reactivateSubscriptionUsecase: ReactivateSubscriptionUsecase,
    private readonly fetchSubscriptionChangesUsecase: FetchSubscriptionChangesUsecase,
    private readonly fetchPlatformInvoicesUsecase: FetchPlatformInvoicesUsecase,
    private readonly rollComplimentaryPeriodsUsecase: RollComplimentaryPeriodsUsecase,
    private readonly recordRenewalPaymentUsecase: RecordRenewalPaymentUsecase,
    private readonly markInvoicePaidUsecase: MarkInvoicePaidUsecase,
    private readonly runLifecycleUsecase: RunLifecycleUsecase,
    private readonly assignPlanUsecase: AssignPlanUsecase,
    private readonly fetchPlatformPlansUsecase: FetchPlatformPlansUsecase,
    private readonly updatePlatformPlansUsecase: UpdatePlatformPlansUsecase,
    private readonly fetchPlatformTenantsUsecase: FetchPlatformTenantsUsecase,
    private readonly fetchPlatformTenantCountsUsecase: FetchPlatformTenantCountsUsecase,
    private readonly paymentQrService: PaymentQrService,
    private readonly signer: CreateUploadSignatureUsecase
  ) {}

  @Get("payment-qr")
  async paymentQr(): Promise<IHttpResponse<{ url: string | null }>> {
    return buildHttpResponse(await this.paymentQrService.get(), BILLING_SUCCESS_MESSAGES.PAYMENT_QR_FETCHED);
  }

  @Put("payment-qr")
  async setPaymentQr(@Body() dto: PaymentQrDto): Promise<IHttpResponse<{ url: string | null }>> {
    return buildHttpResponse(await this.paymentQrService.set(dto.url), BILLING_SUCCESS_MESSAGES.PAYMENT_QR_SAVED);
  }

  @Post("payment-qr/signature")
  @HttpCode(HttpStatus.CREATED)
  async paymentQrSignature(): Promise<IHttpResponse<IUploadSignature>> {
    return buildHttpResponse(this.signer.sign("lets-dine/platform/payment-qr"), BILLING_SUCCESS_MESSAGES.PAYMENT_QR_FETCHED);
  }

  @Get("tenants")
  async fetchTenants(@Query() query: FetchPlatformTenantsDto): Promise<IHttpResponse<PaginatedResponse<ITenantListItem>>> {
    const tenants = await this.fetchPlatformTenantsUsecase.execute(query);
    return buildHttpResponse(tenants, BILLING_SUCCESS_MESSAGES.TENANTS_FETCHED);
  }

  @Get("tenants/counts")
  async fetchTenantCounts(): Promise<IHttpResponse<ITenantViewCounts>> {
    const counts = await this.fetchPlatformTenantCountsUsecase.execute();
    return buildHttpResponse(counts, BILLING_SUCCESS_MESSAGES.TENANT_COUNTS_FETCHED);
  }

  @Get("plans")
  async fetchPlans(): Promise<IHttpResponse<IPlatformPlans>> {
    const plans = await this.fetchPlatformPlansUsecase.execute();
    return buildHttpResponse(plans, BILLING_SUCCESS_MESSAGES.PLATFORM_PLANS_FETCHED);
  }

  @Put("plans")
  async updatePlans(@Body() dto: UpdatePlansDto): Promise<IHttpResponse<IPlatformPlans>> {
    const plans = await this.updatePlatformPlansUsecase.execute(dto);
    return buildHttpResponse(plans, BILLING_SUCCESS_MESSAGES.PLATFORM_PLANS_UPDATED);
  }

  @Get("invoices")
  async fetchInvoices(@Query() query: FetchPlatformInvoicesDto): Promise<IHttpResponse<PaginatedResponse<IInvoice>>> {
    const invoices = await this.fetchPlatformInvoicesUsecase.execute(query);
    return buildHttpResponse(invoices, BILLING_SUCCESS_MESSAGES.INVOICES_FETCHED);
  }

  @Post("invoices/generate")
  @HttpCode(HttpStatus.OK)
  async rollComplimentary(@Body() dto: GenerateInvoicesDto): Promise<IHttpResponse<IRollComplimentaryResult>> {
    const result = await this.rollComplimentaryPeriodsUsecase.execute(new Date(), dto.leadDays ?? INVOICE_LEAD_DAYS);
    return buildHttpResponse(result, BILLING_SUCCESS_MESSAGES.COMPLIMENTARY_ROLLED);
  }

  @Post("restaurants/:restaurantId/renewal")
  async recordRenewal(
    @Param("restaurantId", ParseUuidPipe) restaurantId: string,
    @Body() dto: MarkInvoicePaidDto
  ): Promise<IHttpResponse<ISubscriptionView>> {
    const subscription = await this.recordRenewalPaymentUsecase.execute(restaurantId, dto);
    return buildHttpResponse(subscription, BILLING_SUCCESS_MESSAGES.RENEWAL_RECORDED);
  }

  @Post("invoices/:id/mark-paid")
  @HttpCode(HttpStatus.OK)
  async markInvoicePaid(@Param("id", ParseUuidPipe) id: string, @Body() dto: MarkInvoicePaidDto): Promise<IHttpResponse<IInvoice>> {
    const invoice = await this.markInvoicePaidUsecase.execute(id, dto);
    return buildHttpResponse(invoice, BILLING_SUCCESS_MESSAGES.INVOICE_PAID);
  }

  @Post("lifecycle/run")
  @HttpCode(HttpStatus.OK)
  async runLifecycle(): Promise<IHttpResponse<IRunLifecycleResult>> {
    const result = await this.runLifecycleUsecase.execute();
    return buildHttpResponse(result, BILLING_SUCCESS_MESSAGES.LIFECYCLE_RUN);
  }

  @Put("subscriptions/:restaurantId/plan")
  async assignPlan(
    @Param("restaurantId", ParseUuidPipe) restaurantId: string,
    @Body() dto: AssignPlanDto
  ): Promise<IHttpResponse<ISubscriptionView>> {
    const subscription = await this.assignPlanUsecase.execute(restaurantId, dto);
    return buildHttpResponse(subscription, BILLING_SUCCESS_MESSAGES.PLAN_ASSIGNED);
  }

  @Patch("subscriptions/:restaurantId")
  async adjustSubscription(
    @Param("restaurantId", ParseUuidPipe) restaurantId: string,
    @Body() dto: AdjustSubscriptionDto
  ): Promise<IHttpResponse<ISubscriptionView>> {
    const subscription = await this.adjustSubscriptionUsecase.execute(restaurantId, dto);
    return buildHttpResponse(subscription, BILLING_SUCCESS_MESSAGES.SUBSCRIPTION_ADJUSTED);
  }

  @Post("subscriptions/:restaurantId/cancel")
  @HttpCode(HttpStatus.OK)
  async cancelSubscription(
    @Param("restaurantId", ParseUuidPipe) restaurantId: string,
    @Body() dto: CancelSubscriptionDto
  ): Promise<IHttpResponse<ISubscriptionView>> {
    const subscription = await this.cancelSubscriptionUsecase.execute(restaurantId, dto);
    return buildHttpResponse(subscription, BILLING_SUCCESS_MESSAGES.SUBSCRIPTION_CANCELLED);
  }

  @Post("subscriptions/:restaurantId/reactivate")
  @HttpCode(HttpStatus.OK)
  async reactivateSubscription(
    @Param("restaurantId", ParseUuidPipe) restaurantId: string,
    @Body() dto: ReactivateSubscriptionDto
  ): Promise<IHttpResponse<ISubscriptionView>> {
    const subscription = await this.reactivateSubscriptionUsecase.execute(restaurantId, dto);
    return buildHttpResponse(subscription, BILLING_SUCCESS_MESSAGES.SUBSCRIPTION_REACTIVATED);
  }

  @Get("subscriptions/:restaurantId/changes")
  async fetchSubscriptionChanges(
    @Param("restaurantId", ParseUuidPipe) restaurantId: string
  ): Promise<IHttpResponse<ISubscriptionChange[]>> {
    const changes = await this.fetchSubscriptionChangesUsecase.execute(restaurantId);
    return buildHttpResponse(changes, BILLING_SUCCESS_MESSAGES.SUBSCRIPTION_CHANGES_FETCHED);
  }
}
