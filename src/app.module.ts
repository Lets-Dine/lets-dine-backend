import { MiddlewareConsumer, Module, NestModule } from "@nestjs/common";
import { APP_FILTER, APP_PIPE } from "@nestjs/core";
import { EventEmitterModule } from "@nestjs/event-emitter";
import { JwtModule, JwtSignOptions } from "@nestjs/jwt";
import { ScheduleModule } from "@nestjs/schedule";
import { ZodValidationPipe } from "nestjs-zod";
import { DomainExceptionFilter } from "./common/exceptions/filters/domain-exception.filter";
import { RequestLoggerMiddleware } from "./common/middleware/request-logger.middleware";
import { EmailModule } from "./common/email";
import { PrismaModule } from "./common/prisma";
import { AddOnsModule } from "./modules/add-ons/add-ons.module";
import { AnalyticsModule } from "./modules/analytics/analytics.module";
import { AuditLogsModule } from "./modules/audit-logs/audit-logs.module";
import { AuthModule } from "./modules/auth/auth.module";
import { DeliveryModule } from "./modules/delivery/delivery.module";
import { DiningSessionsModule } from "./modules/dining-sessions/dining-sessions.module";
import { DishPhotosModule } from "./modules/dish-photos/dish-photos.module";
import { DishesModule } from "./modules/dishes/dishes.module";
import { DishOffersModule } from "./modules/dish-offers/dish-offers.module";
import { DishVariantsModule } from "./modules/dish-variants/dish-variants.module";
import { BillingModule } from "./modules/billing/billing.module";
import { BranchesModule } from "./modules/branches/branches.module";
import { FeedbackModule } from "./modules/feedback/feedback.module";
import { FloorsModule } from "./modules/floors/floors.module";
import { ReservationsModule } from "./modules/reservations/reservations.module";
import { PrintersModule } from "./modules/printers/printers.module";
import { InventoryModule } from "./modules/inventory/inventory.module";
import { SuppliersModule } from "./modules/suppliers/suppliers.module";
import { LedgerModule } from "./modules/ledger/ledger.module";
import { MenuCategoriesModule } from "./modules/menu-categories/menu-categories.module";
import { MenusModule } from "./modules/menus/menus.module";
import { NotificationsModule } from "./modules/notifications/notifications.module";
import { OrdersModule } from "./modules/orders/orders.module";
import { LoyaltyModule } from "./modules/loyalty/loyalty.module";
import { PaymentsModule } from "./modules/payments/payments.module";
import { DishMarginsModule } from "./modules/dish-margins/dish-margins.module";
import { ReceivablesModule } from "./modules/receivables/receivables.module";
import { RestaurantsModule } from "./modules/restaurants/restaurants.module";
import { ReviewsModule } from "./modules/reviews/reviews.module";
import { TransactionsModule } from "./modules/transactions/transactions.module";
import { TablesModule } from "./modules/tables/tables.module";
import { UploadsModule } from "./modules/uploads/uploads.module";
import { CustomRolesModule } from "./modules/custom-roles/custom-roles.module";
import { UsersModule } from "./modules/users/users.module";
import { AppController } from "./app.controller";

@Module({
  imports: [
    PrismaModule,
    EmailModule,
    EventEmitterModule.forRoot(),
    ScheduleModule.forRoot(),
    JwtModule.register({
      global: true,
      secret: process.env.JWT_SECRET ?? "insecure-development-secret",
      signOptions: { expiresIn: (process.env.JWT_EXPIRES_IN ?? "7d") as JwtSignOptions["expiresIn"] },
    }),
    AuditLogsModule,
    UsersModule,
    CustomRolesModule,
    AuthModule,
    RestaurantsModule,
    BillingModule,
    TablesModule,
    BranchesModule,
    FloorsModule,
    PrintersModule,
    MenuCategoriesModule,
    DishesModule,
    DishVariantsModule,
    DishOffersModule,
    AddOnsModule,
    MenusModule,
    DiningSessionsModule,
    OrdersModule,
    NotificationsModule,
    PaymentsModule,
    ReceivablesModule,
    DishMarginsModule,
    TransactionsModule,
    LoyaltyModule,
    LedgerModule,
    DeliveryModule,
    InventoryModule,
    SuppliersModule,
    FeedbackModule,
    ReservationsModule,
    ReviewsModule,
    AnalyticsModule,
    UploadsModule,
    DishPhotosModule,
  ],
  controllers: [AppController],
  providers: [
    { provide: APP_PIPE, useClass: ZodValidationPipe },
    { provide: APP_FILTER, useClass: DomainExceptionFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    // LOG_HTTP_REQUESTS=false silences it — see PrismaService for the matching Prisma-query toggle.
    if (process.env.LOG_HTTP_REQUESTS !== "false") {
      consumer.apply(RequestLoggerMiddleware).forRoutes("*");
    }
  }
}
