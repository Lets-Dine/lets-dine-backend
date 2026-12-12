import { Module } from "@nestjs/common";
import { AuditLogsModule } from "../audit-logs/audit-logs.module";
import { DefaultMoneyAccountsService } from "./application/default-money-accounts.service";
import { PaymentMethodResolver } from "./application/payment-method-resolver.service";
import { CreateMoneyAccountUsecase } from "./application/use-cases/create-money-account.usecase";
import { CreatePaymentMethodUsecase } from "./application/use-cases/create-payment-method.usecase";
import { DeleteMoneyAccountUsecase } from "./application/use-cases/delete-money-account.usecase";
import { DeletePaymentMethodUsecase } from "./application/use-cases/delete-payment-method.usecase";
import { ListMoneyAccountsUsecase } from "./application/use-cases/list-money-accounts.usecase";
import { ListPaymentMethodsUsecase } from "./application/use-cases/list-payment-methods.usecase";
import { UpdateMoneyAccountUsecase } from "./application/use-cases/update-money-account.usecase";
import { UpdatePaymentMethodUsecase } from "./application/use-cases/update-payment-method.usecase";
import { MoneyAccountRepository } from "./domain/repositories/money-account.repository";
import MoneyAccountRepositoryImpl from "./infrastructure/repositories/money-account.repository.impl";
import { MoneyAccountsController, PaymentMethodsController } from "./interfaces/http/money-accounts.controller";

@Module({
  imports: [AuditLogsModule],
  controllers: [MoneyAccountsController, PaymentMethodsController],
  providers: [
    ListMoneyAccountsUsecase,
    CreateMoneyAccountUsecase,
    UpdateMoneyAccountUsecase,
    ListPaymentMethodsUsecase,
    CreatePaymentMethodUsecase,
    UpdatePaymentMethodUsecase,
    DeleteMoneyAccountUsecase,
    DeletePaymentMethodUsecase,
    DefaultMoneyAccountsService,
    PaymentMethodResolver,
    MoneyAccountRepositoryImpl,
    { provide: MoneyAccountRepository, useExisting: MoneyAccountRepositoryImpl },
  ],
  exports: [DefaultMoneyAccountsService, PaymentMethodResolver],
})
export class MoneyAccountsModule {}
