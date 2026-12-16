import { DishOffersModule } from "../dish-offers/dish-offers.module";
import { forwardRef, Module } from "@nestjs/common";
import { AddOnsModule } from "../add-ons/add-ons.module";
import { AuditLogsModule } from "../audit-logs/audit-logs.module";
import { BranchesModule } from "../branches/branches.module";
import { CustomersModule } from "../customers/customers.module";
import { DiningSessionsModule } from "../dining-sessions/dining-sessions.module";
import { DishesModule } from "../dishes/dishes.module";
import { FloorsModule } from "../floors/floors.module";
import { DishVariantsModule } from "../dish-variants/dish-variants.module";
import { InventoryModule } from "../inventory/inventory.module";
import { RestaurantsModule } from "../restaurants/restaurants.module";
import { TablesModule } from "../tables/tables.module";
import { AcknowledgeKitchenTicketUsecase } from "./application/use-cases/acknowledge-kitchen-ticket.usecase";
import { FetchUnacknowledgedTicketsUsecase } from "./application/use-cases/fetch-unacknowledged-tickets.usecase";
import { AdvanceKitchenTicketUsecase } from "./application/use-cases/advance-kitchen-ticket.usecase";
import {
  ClaimPrintJobUsecase,
  CompletePrintJobUsecase,
  FailPrintJobUsecase,
  FetchPendingPrintJobsUsecase,
  RetryFailedPrintJobsUsecase,
} from "./application/use-cases/print-jobs.usecases";
import { ReprintKitchenTicketsUsecase } from "./application/use-cases/reprint-kitchen-tickets.usecase";
import { DismissKitchenTicketWarningUsecase } from "./application/use-cases/dismiss-kitchen-ticket-warning.usecase";
import { FetchKitchenTicketsUsecase } from "./application/use-cases/fetch-kitchen-tickets.usecase";
import { KitchenTicketService } from "./application/kitchen-ticket.service";
import { AddOrderItemUsecase } from "./application/use-cases/add-order-item.usecase";
import { AdvanceOrderItemStatusUsecase } from "./application/use-cases/advance-order-item-status.usecase";
import { CancelOrderItemUsecase } from "./application/use-cases/cancel-order-item.usecase";
import { CancelOrderUsecase } from "./application/use-cases/cancel-order.usecase";
import { CreateOrderUsecase } from "./application/use-cases/create-order.usecase";
import { CreateStaffOrderUsecase } from "./application/use-cases/create-staff-order.usecase";
import { FetchAllOrdersUsecase } from "./application/use-cases/fetch-all-orders.usecase";
import { FetchOrderByIdUsecase } from "./application/use-cases/fetch-order-by-id.usecase";
import { FetchOrdersBySessionUsecase } from "./application/use-cases/fetch-orders-by-session.usecase";
import { FetchSessionOrderUsecase } from "./application/use-cases/fetch-session-order.usecase";
import { FetchSessionOrdersUsecase } from "./application/use-cases/fetch-session-orders.usecase";
import { MoveOrderItemUsecase } from "./application/use-cases/move-order-item.usecase";
import { RemoveOrderItemUsecase } from "./application/use-cases/remove-order-item.usecase";
import { DeliverOrderUsecase } from "./application/use-cases/deliver-order.usecase";
import { SettleTableUsecase } from "./application/use-cases/settle-table.usecase";
import { UpdateOrderCustomerUsecase } from "./application/use-cases/update-order-customer.usecase";
import { UpdateOrderStatusUsecase } from "./application/use-cases/update-order-status.usecase";
import { PrintJobRepository } from "./domain/repositories/print-job.repository";
import PrintJobRepositoryImpl from "./infrastructure/repositories/print-job.repository.impl";
import { PrintJobController } from "./interfaces/http/print-job.controller";
import { PrintersModule } from "../printers/printers.module";
import { KitchenTicketRepository } from "./domain/repositories/kitchen-ticket.repository";
import { OrderRepository } from "./domain/repositories/order.repository";
import KitchenTicketRepositoryImpl from "./infrastructure/repositories/kitchen-ticket.repository.impl";
import OrderRepositoryImpl from "./infrastructure/repositories/order.repository.impl";
import { KitchenTicketController } from "./interfaces/http/kitchen-ticket.controller";
import { OrderController } from "./interfaces/http/order.controller";
import { RealtimeSyncController } from "./interfaces/http/realtime-sync.controller";
import { RestaurantOrderController } from "./interfaces/http/restaurant-order.controller";
import { RealtimeOutboxService } from "./application/realtime-outbox.service";
import { OrdersGateway } from "./interfaces/ws/orders.gateway";
import { BillingModule } from "../billing/billing.module";

@Module({
  // `DiningSessionsModule` now also depends on this module (`EndDiningSessionService`
  // needs `OrderRepository`) — a genuine cycle, broken with `forwardRef` on both sides.
  imports: [
    BillingModule,
    forwardRef(() => DiningSessionsModule),
    BranchesModule,
    RestaurantsModule,
    DishesModule,
    TablesModule,
    FloorsModule,
    AuditLogsModule,
    AddOnsModule,
    DishVariantsModule,
    DishOffersModule,
    CustomersModule,
    InventoryModule,
    PrintersModule,
  ],
  controllers: [OrderController, RestaurantOrderController, KitchenTicketController, PrintJobController, RealtimeSyncController],
  providers: [
    CreateOrderUsecase,
    CreateStaffOrderUsecase,
    FetchSessionOrderUsecase,
    FetchSessionOrdersUsecase,
    FetchAllOrdersUsecase,
    FetchOrderByIdUsecase,
    FetchOrdersBySessionUsecase,
    UpdateOrderStatusUsecase,
    UpdateOrderCustomerUsecase,
    CancelOrderUsecase,
    AddOrderItemUsecase,
    RemoveOrderItemUsecase,
    MoveOrderItemUsecase,
    AdvanceOrderItemStatusUsecase,
    CancelOrderItemUsecase,
    SettleTableUsecase,
    DeliverOrderUsecase,
    KitchenTicketService,
    FetchKitchenTicketsUsecase,
    DismissKitchenTicketWarningUsecase,
    FetchPendingPrintJobsUsecase,
    ClaimPrintJobUsecase,
    ReprintKitchenTicketsUsecase,
    RetryFailedPrintJobsUsecase,
    CompletePrintJobUsecase,
    FailPrintJobUsecase,
    PrintJobRepositoryImpl,
    { provide: PrintJobRepository, useExisting: PrintJobRepositoryImpl },
    AdvanceKitchenTicketUsecase,
    FetchUnacknowledgedTicketsUsecase,
    AcknowledgeKitchenTicketUsecase,
    KitchenTicketRepositoryImpl,
    { provide: KitchenTicketRepository, useExisting: KitchenTicketRepositoryImpl },
    OrderRepositoryImpl,
    { provide: OrderRepository, useExisting: OrderRepositoryImpl },
    OrdersGateway,
    RealtimeOutboxService,
  ],
  exports: [{ provide: OrderRepository, useExisting: OrderRepositoryImpl }, KitchenTicketService],
})
export class OrdersModule {}
