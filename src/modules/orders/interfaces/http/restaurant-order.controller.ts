import { Body, Controller, Delete, Get, Headers, HttpCode, HttpStatus, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { AbilityGuard, AuthGuard, AuthUser, CheckPolicies, checkPermissionRules } from "../../../../common/auth";
import { type AuthEntity, IHttpResponse, PaginatedResponse } from "../../../../common/interfaces";
import { ParseUuidPipe } from "../../../../common/pipes";
import { buildHttpResponse } from "../../../../common/utils";
import { AddOrderItemDto, AddOrderItemsDto } from "../../application/dto/add-order-item.dto";
import { AdvanceOrderItemStatusDto } from "../../application/dto/advance-order-item-status.dto";
import { CancelOrderDto } from "../../application/dto/cancel-order.dto";
import { CreateStaffOrderDto } from "../../application/dto/create-staff-order.dto";
import { FetchOrdersDto } from "../../application/dto/fetch-orders.dto";
import { MoveOrderItemDto } from "../../application/dto/move-order-item.dto";
import { UpdateOrderCustomerDto } from "../../application/dto/update-order-customer.dto";
import { UpdateOrderStatusDto } from "../../application/dto/update-order-status.dto";
import { AddOrderItemUsecase } from "../../application/use-cases/add-order-item.usecase";
import { AdvanceOrderItemStatusUsecase } from "../../application/use-cases/advance-order-item-status.usecase";
import { CancelOrderUsecase } from "../../application/use-cases/cancel-order.usecase";
import { CreateStaffOrderUsecase } from "../../application/use-cases/create-staff-order.usecase";
import { FetchAllOrdersUsecase } from "../../application/use-cases/fetch-all-orders.usecase";
import { FetchOrderByIdUsecase, IOrderKitchenTicket } from "../../application/use-cases/fetch-order-by-id.usecase";
import { FetchOrdersBySessionUsecase } from "../../application/use-cases/fetch-orders-by-session.usecase";
import { IMoveOrderItemResult, MoveOrderItemUsecase } from "../../application/use-cases/move-order-item.usecase";
import { RetryFailedPrintJobsUsecase } from "../../application/use-cases/print-jobs.usecases";
import { ReprintKitchenTicketsUsecase } from "../../application/use-cases/reprint-kitchen-tickets.usecase";
import { RemoveOrderItemUsecase } from "../../application/use-cases/remove-order-item.usecase";
import { DeliverOrderUsecase } from "../../application/use-cases/deliver-order.usecase";
import { SettleTableUsecase } from "../../application/use-cases/settle-table.usecase";
import { UpdateOrderCustomerUsecase } from "../../application/use-cases/update-order-customer.usecase";
import { UpdateOrderStatusUsecase } from "../../application/use-cases/update-order-status.usecase";
import { ORDER_SUCCESS_MESSAGES } from "../../domain/constants";
import { IOrderWithItems } from "../../domain/interfaces/order.interface";

@Controller("restaurant/orders")
export class RestaurantOrderController {
  constructor(
    private readonly fetchAllOrdersUsecase: FetchAllOrdersUsecase,
    private readonly fetchOrderByIdUsecase: FetchOrderByIdUsecase,
    private readonly fetchOrdersBySessionUsecase: FetchOrdersBySessionUsecase,
    private readonly updateOrderStatusUsecase: UpdateOrderStatusUsecase,
    private readonly updateOrderCustomerUsecase: UpdateOrderCustomerUsecase,
    private readonly cancelOrderUsecase: CancelOrderUsecase,
    private readonly addOrderItemUsecase: AddOrderItemUsecase,
    private readonly removeOrderItemUsecase: RemoveOrderItemUsecase,
    private readonly moveOrderItemUsecase: MoveOrderItemUsecase,
    private readonly advanceOrderItemStatusUsecase: AdvanceOrderItemStatusUsecase,
    private readonly settleTableUsecase: SettleTableUsecase,
    private readonly deliverOrderUsecase: DeliverOrderUsecase,
    private readonly createStaffOrderUsecase: CreateStaffOrderUsecase,
    private readonly reprintKitchenTicketsUsecase: ReprintKitchenTicketsUsecase,
    private readonly retryFailedPrintJobsUsecase: RetryFailedPrintJobsUsecase
  ) {}

  /** Staff placing an order at the till — for a table (seating it if needed), a floor, or a delivery. */
  @Post()
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["orders:advance"]]))
  async create(
    @Body() dto: CreateStaffOrderDto,
    @AuthUser() authEntity: AuthEntity,
    @Headers("idempotency-key") idempotencyKey?: string,
    // The phone placing it, if it is one: its slips are held for it to print itself.
    @Headers("x-device") device?: string
  ): Promise<IHttpResponse<IOrderWithItems>> {
    const order = await this.createStaffOrderUsecase.execute(dto, authEntity, {
      idempotencyKey,
      claimant: device && device.trim().length >= 8 ? device.trim().slice(0, 64) : undefined,
    });
    return buildHttpResponse(order, ORDER_SUCCESS_MESSAGES.ORDER_CREATED);
  }

  @Get()
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["orders:view"]]))
  async fetchAll(
    @Query() query: FetchOrdersDto,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<PaginatedResponse<IOrderWithItems>>> {
    const orders = await this.fetchAllOrdersUsecase.execute(query, authEntity);
    return buildHttpResponse(orders, ORDER_SUCCESS_MESSAGES.ORDERS_FETCHED);
  }

  /** Registered ahead of `/:id` — "session" would otherwise be swallowed as that route's uuid param. */
  @Get("/session/:sessionId")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["orders:view"]]))
  async fetchBySession(
    @Param("sessionId", ParseUuidPipe) sessionId: string,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<IOrderWithItems[]>> {
    const orders = await this.fetchOrdersBySessionUsecase.execute(sessionId, authEntity);
    return buildHttpResponse(orders, ORDER_SUCCESS_MESSAGES.ORDERS_FETCHED);
  }

  /** Registered ahead of `/:id` — "table" would otherwise be swallowed as that route's uuid param. */
  @Post("/table/:tableId/items")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["orders:advance"]]))
  async addItem(
    @Param("tableId", ParseUuidPipe) tableId: string,
    @Body() dto: AddOrderItemDto,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<IOrderWithItems>> {
    const order = await this.addOrderItemUsecase.execute(tableId, dto, authEntity);
    return buildHttpResponse(order, ORDER_SUCCESS_MESSAGES.ORDER_ITEM_ADDED);
  }

  /** Several dishes onto the table's open order in one send, so the kitchen gets one KOT. */
  @Post("/table/:tableId/items/batch")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["orders:advance"]]))
  async addItems(
    @Param("tableId", ParseUuidPipe) tableId: string,
    @Body() dto: AddOrderItemsDto,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<IOrderWithItems>> {
    const order = await this.addOrderItemUsecase.executeMany(tableId, dto.lines, authEntity);
    return buildHttpResponse(order, ORDER_SUCCESS_MESSAGES.ORDER_ITEM_ADDED);
  }

  /** Pickup/delivery orders have no table: the dish goes onto the order itself. */
  @Post("/:id/items")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["orders:advance"]]))
  async addItemToOrder(
    @Param("id", ParseUuidPipe) id: string,
    @Body() dto: AddOrderItemsDto,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<IOrderWithItems>> {
    const order = await this.addOrderItemUsecase.executeForOrder(id, dto.lines, authEntity);
    return buildHttpResponse(order, ORDER_SUCCESS_MESSAGES.ORDER_ITEM_ADDED);
  }

  // Closes every open order on a table without recording any payment, so it is a manager's: the till takes money through /payments.
  @Post("/table/:tableId/settle")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["orders:cancel"]]))
  async settle(
    @Param("tableId", ParseUuidPipe) tableId: string,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<IOrderWithItems[]>> {
    const orders = await this.settleTableUsecase.execute(tableId, authEntity);
    return buildHttpResponse(orders, ORDER_SUCCESS_MESSAGES.TABLE_SETTLED);
  }

  /** Delivery hand-over: `OUT_FOR_DELIVERY → SETTLE`. Settling the money is `POST /restaurant/delivery/orders/:id/settle`. */
  @Post("/:id/deliver")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["orders:advance"]]))
  async deliver(@Param("id", ParseUuidPipe) id: string, @AuthUser() authEntity: AuthEntity): Promise<IHttpResponse<IOrderWithItems>> {
    const order = await this.deliverOrderUsecase.execute(id, authEntity);
    return buildHttpResponse(order, ORDER_SUCCESS_MESSAGES.DELIVERY_ORDER_SETTLED);
  }

  @Get("/:id")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["orders:view"]]))
  async fetchById(
    @Param("id", ParseUuidPipe) id: string,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<IOrderWithItems & { kitchenTickets: IOrderKitchenTicket[] }>> {
    const order = await this.fetchOrderByIdUsecase.execute(id, authEntity);
    return buildHttpResponse(order, ORDER_SUCCESS_MESSAGES.ORDER_FETCHED);
  }

  @Patch("/:id/status")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["orders:advance"]]))
  async updateStatus(
    @Param("id", ParseUuidPipe) id: string,
    @Body() dto: UpdateOrderStatusDto,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<IOrderWithItems>> {
    const order = await this.updateOrderStatusUsecase.execute(id, dto, authEntity);
    return buildHttpResponse(order, ORDER_SUCCESS_MESSAGES.ORDER_STATUS_UPDATED);
  }

  /** Adds, replaces or (with `null`) clears who an open dine-in or pick-up order is for; a table's whole visit follows. */
  @Patch("/:id/customer")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["orders:advance"]]))
  async updateCustomer(
    @Param("id", ParseUuidPipe) id: string,
    @Body() dto: UpdateOrderCustomerDto,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<IOrderWithItems>> {
    const order = await this.updateOrderCustomerUsecase.execute(id, dto, authEntity);
    return buildHttpResponse(order, ORDER_SUCCESS_MESSAGES.ORDER_CUSTOMER_UPDATED);
  }

  @Post("/:id/reprint-ticket")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["orders:advance"]]))
  async reprintTicket(
    @Param("id", ParseUuidPipe) id: string,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<{ jobs: number }>> {
    return buildHttpResponse(await this.reprintKitchenTicketsUsecase.execute(id, authEntity), ORDER_SUCCESS_MESSAGES.TICKETS_REPRINTED);
  }

  @Post("/:id/retry-failed-prints")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["orders:advance"]]))
  async retryFailedPrints(
    @Param("id", ParseUuidPipe) id: string,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<{ jobs: number; held: number }>> {
    return buildHttpResponse(await this.retryFailedPrintJobsUsecase.execute(id, authEntity), ORDER_SUCCESS_MESSAGES.FAILED_PRINTS_RETRIED);
  }

  @Post("/:id/cancel")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["orders:cancel"]]))
  async cancel(
    @Param("id", ParseUuidPipe) id: string,
    @Body() dto: CancelOrderDto,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<IOrderWithItems>> {
    const order = await this.cancelOrderUsecase.execute(id, dto, authEntity);
    return buildHttpResponse(order, ORDER_SUCCESS_MESSAGES.ORDER_CANCELLED);
  }

  @Delete("/:orderId/items/:itemId")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["orders:advance"]]))
  async removeItem(
    @Param("orderId", ParseUuidPipe) orderId: string,
    @Param("itemId", ParseUuidPipe) itemId: string,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<IOrderWithItems>> {
    const order = await this.removeOrderItemUsecase.execute(orderId, itemId, authEntity);
    return buildHttpResponse(order, ORDER_SUCCESS_MESSAGES.ORDER_ITEM_REMOVED);
  }

  @Post("/:orderId/items/:itemId/move")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["orders:advance"]]))
  async moveItem(
    @Param("orderId", ParseUuidPipe) orderId: string,
    @Param("itemId", ParseUuidPipe) itemId: string,
    @Body() dto: MoveOrderItemDto,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<IMoveOrderItemResult>> {
    const moved = await this.moveOrderItemUsecase.execute(orderId, itemId, dto, authEntity);
    return buildHttpResponse(moved, ORDER_SUCCESS_MESSAGES.ORDER_ITEM_MOVED);
  }

  @Patch("/:orderId/items/:itemId/status")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["orders:advance"]]))
  async advanceItemStatus(
    @Param("orderId", ParseUuidPipe) orderId: string,
    @Param("itemId", ParseUuidPipe) itemId: string,
    @Body() dto: AdvanceOrderItemStatusDto,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<IOrderWithItems>> {
    const order = await this.advanceOrderItemStatusUsecase.execute(orderId, itemId, dto, authEntity);
    return buildHttpResponse(order, ORDER_SUCCESS_MESSAGES.ORDER_ITEM_STATUS_UPDATED);
  }
}
