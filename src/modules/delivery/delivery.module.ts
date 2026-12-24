import { Module } from "@nestjs/common";
import { AuditLogsModule } from "../audit-logs/audit-logs.module";
import { LedgerModule } from "../ledger/ledger.module";
import { MoneyAccountsModule } from "../money-accounts/money-accounts.module";
import { LoyaltyModule } from "../loyalty/loyalty.module";
import { OrdersModule } from "../orders/orders.module";
import { PaymentsModule } from "../payments/payments.module";
import { RestaurantsModule } from "../restaurants/restaurants.module";
import { AssignDeliveryUsecase } from "./application/use-cases/assign-delivery.usecase";
import { CompleteDeliveryUsecase } from "./application/use-cases/complete-delivery.usecase";
import { DeliveryPaymentService } from "./application/delivery-payment.service";
import { DispatchPaymentListener } from "./application/dispatch-payment.listener";
import { CreatePartnerUsecase } from "./application/use-cases/create-partner.usecase";
import { CreateRiderUsecase } from "./application/use-cases/create-rider.usecase";
import { GetCourierDetailUsecase } from "./application/use-cases/get-courier-detail.usecase";
import { GetCourierStatementUsecase } from "./application/use-cases/get-courier-statement.usecase";
import { GetDeliveryOverviewUsecase } from "./application/use-cases/get-delivery-overview.usecase";
import { GetDispatchCouriersUsecase } from "./application/use-cases/get-dispatch-couriers.usecase";
import { GetOrderAssignmentUsecase } from "./application/use-cases/get-order-assignment.usecase";
import { ReopenDeliveryOrderUsecase } from "./application/use-cases/reopen-delivery-order.usecase";
import { StepBackDeliveryUsecase } from "./application/use-cases/step-back-delivery.usecase";
import { SetDeliveryDiscountUsecase } from "./application/use-cases/set-delivery-discount.usecase";
import { SettleDeliveryOrderUsecase } from "./application/use-cases/settle-delivery-order.usecase";
import { RecordSettlementUsecase } from "./application/use-cases/record-settlement.usecase";
import { UpdatePartnerUsecase } from "./application/use-cases/update-partner.usecase";
import { UpdateRiderUsecase } from "./application/use-cases/update-rider.usecase";
import { DeliveryRepository } from "./domain/repositories/delivery.repository";
import DeliveryRepositoryImpl from "./infrastructure/repositories/delivery.repository.impl";
import { DeliveryController } from "./interfaces/http/delivery.controller";

@Module({
  imports: [AuditLogsModule, LedgerModule, LoyaltyModule, MoneyAccountsModule, OrdersModule, PaymentsModule, RestaurantsModule],
  controllers: [DeliveryController],
  providers: [
    GetDeliveryOverviewUsecase,
    GetCourierDetailUsecase,
    GetCourierStatementUsecase,
    GetDispatchCouriersUsecase,
    CreatePartnerUsecase,
    UpdatePartnerUsecase,
    CreateRiderUsecase,
    UpdateRiderUsecase,
    GetOrderAssignmentUsecase,
    AssignDeliveryUsecase,
    CompleteDeliveryUsecase,
    SettleDeliveryOrderUsecase,
    SetDeliveryDiscountUsecase,
    StepBackDeliveryUsecase,
    ReopenDeliveryOrderUsecase,
    DeliveryPaymentService,
    DispatchPaymentListener,
    RecordSettlementUsecase,
    DeliveryRepositoryImpl,
    { provide: DeliveryRepository, useExisting: DeliveryRepositoryImpl },
  ],
})
export class DeliveryModule {}
