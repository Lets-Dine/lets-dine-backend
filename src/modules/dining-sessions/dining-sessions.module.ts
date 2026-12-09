import { forwardRef, Module } from "@nestjs/common";
import { AuditLogsModule } from "../audit-logs/audit-logs.module";
import { BranchesModule } from "../branches/branches.module";
import { CustomersModule } from "../customers/customers.module";
import { FloorsModule } from "../floors/floors.module";
import { InventoryModule } from "../inventory/inventory.module";
import { OrdersModule } from "../orders/orders.module";
import { RestaurantsModule } from "../restaurants/restaurants.module";
import { TablesModule } from "../tables/tables.module";
import { DiningSessionService } from "./application/dining-session.service";
import { EndDiningSessionUsecase } from "./application/use-cases/end-dining-session.usecase";
import { FetchActiveSessionForTableUsecase } from "./application/use-cases/fetch-active-session-for-table.usecase";
import { FetchCurrentSessionUsecase } from "./application/use-cases/fetch-current-session.usecase";
import { MergeTableSessionUsecase } from "./application/use-cases/merge-table-session.usecase";
import { ServiceRequestUsecase } from "./application/use-cases/service-request.usecase";
import { StartDeliverySessionUsecase } from "./application/use-cases/start-delivery-session.usecase";
import { StartDiningSessionUsecase } from "./application/use-cases/start-dining-session.usecase";
import { StartFloorSessionUsecase } from "./application/use-cases/start-floor-session.usecase";
import { StartTableSessionUsecase } from "./application/use-cases/start-table-session.usecase";
import { DiningSessionRepository } from "./domain/repositories/dining-session.repository";
import DiningSessionRepositoryImpl from "./infrastructure/repositories/dining-session.repository.impl";
import { DiningSessionController } from "./interfaces/http/dining-session.controller";
import { DinerSessionAnyGuard } from "./interfaces/http/guards/diner-session-any.guard";
import { DinerSessionGuard } from "./interfaces/http/guards/diner-session.guard";
import {
  RestaurantDiningSessionController,
  RestaurantServiceRequestController,
} from "./interfaces/http/restaurant-dining-session.controller";

@Module({
  // `EndDiningSessionService` needs `OrderRepository` to close out a session's orders, and
  // `OrdersModule` needs `DiningSessionRepository` for order creation — a genuine cycle between
  // the two domains, broken with `forwardRef` on both sides (see `OrdersModule`'s own imports).
  imports: [
    BranchesModule,
    RestaurantsModule,
    TablesModule,
    FloorsModule,
    InventoryModule,
    AuditLogsModule,
    CustomersModule,
    forwardRef(() => OrdersModule),
  ],
  controllers: [DiningSessionController, RestaurantDiningSessionController, RestaurantServiceRequestController],
  providers: [
    DiningSessionService,
    DinerSessionGuard,
    DinerSessionAnyGuard,
    StartDiningSessionUsecase,
    StartDeliverySessionUsecase,
    StartFloorSessionUsecase,
    StartTableSessionUsecase,
    FetchCurrentSessionUsecase,
    EndDiningSessionUsecase,
    MergeTableSessionUsecase,
    ServiceRequestUsecase,
    DiningSessionRepositoryImpl,
    { provide: DiningSessionRepository, useExisting: DiningSessionRepositoryImpl },
  ],
  exports: [
    DiningSessionService,
    DinerSessionGuard,
    DinerSessionAnyGuard,
    // Staff placing an order seat a table the same way the table page does (see `CreateStaffOrderUsecase`).
    StartTableSessionUsecase,
    EndDiningSessionUsecase,
    { provide: DiningSessionRepository, useExisting: DiningSessionRepositoryImpl },
  ],
})
export class DiningSessionsModule {}
