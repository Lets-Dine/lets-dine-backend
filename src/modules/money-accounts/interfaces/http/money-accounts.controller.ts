import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { AbilityGuard, AuthGuard, AuthUser, CheckPolicies, checkPermissionRules } from "../../../../common/auth";
import { type AuthEntity, IHttpResponse } from "../../../../common/interfaces";
import { buildHttpResponse } from "../../../../common/utils";
import {
  CreateMoneyAccountDto,
  CreatePaymentMethodDto,
  UpdateMoneyAccountDto,
  UpdatePaymentMethodDto,
} from "../../application/dto/money-accounts.dto";
import { CreateMoneyAccountUsecase } from "../../application/use-cases/create-money-account.usecase";
import { CreatePaymentMethodUsecase } from "../../application/use-cases/create-payment-method.usecase";
import { ListMoneyAccountsUsecase } from "../../application/use-cases/list-money-accounts.usecase";
import { ListPaymentMethodsUsecase } from "../../application/use-cases/list-payment-methods.usecase";
import { DeleteMoneyAccountUsecase } from "../../application/use-cases/delete-money-account.usecase";
import { DeletePaymentMethodUsecase } from "../../application/use-cases/delete-payment-method.usecase";
import { UpdateMoneyAccountUsecase } from "../../application/use-cases/update-money-account.usecase";
import { UpdatePaymentMethodUsecase } from "../../application/use-cases/update-payment-method.usecase";
import { MONEY_ACCOUNT_SUCCESS_MESSAGES } from "../../domain/constants";
import { IMoneyAccount, IPaymentMethodConfig } from "../../domain/interfaces/money-account.interface";

const VIEW = [AuthGuard, AbilityGuard] as const;
const EDIT = [AuthGuard, AbilityGuard] as const;

@Controller("restaurant/money-accounts")
export class MoneyAccountsController {
  constructor(
    private readonly listMoneyAccountsUsecase: ListMoneyAccountsUsecase,
    private readonly createMoneyAccountUsecase: CreateMoneyAccountUsecase,
    private readonly updateMoneyAccountUsecase: UpdateMoneyAccountUsecase,
    private readonly deleteMoneyAccountUsecase: DeleteMoneyAccountUsecase
  ) {}

  @Get()
  @UseGuards(...VIEW)
  @CheckPolicies(checkPermissionRules([["settings:view"]]))
  async list(@AuthUser() authEntity: AuthEntity): Promise<IHttpResponse<IMoneyAccount[]>> {
    return buildHttpResponse(await this.listMoneyAccountsUsecase.execute(authEntity), MONEY_ACCOUNT_SUCCESS_MESSAGES.ACCOUNTS_FETCHED);
  }

  @Post()
  @UseGuards(...EDIT)
  @CheckPolicies(checkPermissionRules([["settings:edit"]]))
  async create(@Body() dto: CreateMoneyAccountDto, @AuthUser() authEntity: AuthEntity): Promise<IHttpResponse<IMoneyAccount>> {
    return buildHttpResponse(await this.createMoneyAccountUsecase.execute(dto, authEntity), MONEY_ACCOUNT_SUCCESS_MESSAGES.ACCOUNT_CREATED);
  }

  @Patch(":id")
  @UseGuards(...EDIT)
  @CheckPolicies(checkPermissionRules([["settings:edit"]]))
  async update(
    @Param("id") id: string,
    @Body() dto: UpdateMoneyAccountDto,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<IMoneyAccount>> {
    return buildHttpResponse(
      await this.updateMoneyAccountUsecase.execute(id, dto, authEntity),
      MONEY_ACCOUNT_SUCCESS_MESSAGES.ACCOUNT_UPDATED
    );
  }

  /** Hard delete, and only for an account no money ever moved through. Anything with history is archived instead. */
  @Delete(":id")
  @UseGuards(...EDIT)
  @CheckPolicies(checkPermissionRules([["settings:edit"]]))
  async remove(@Param("id") id: string, @AuthUser() authEntity: AuthEntity): Promise<IHttpResponse<null>> {
    return buildHttpResponse(await this.deleteMoneyAccountUsecase.execute(id, authEntity), MONEY_ACCOUNT_SUCCESS_MESSAGES.ACCOUNT_DELETED);
  }
}

@Controller("restaurant/payment-methods")
export class PaymentMethodsController {
  constructor(
    private readonly listPaymentMethodsUsecase: ListPaymentMethodsUsecase,
    private readonly createPaymentMethodUsecase: CreatePaymentMethodUsecase,
    private readonly updatePaymentMethodUsecase: UpdatePaymentMethodUsecase,
    private readonly deletePaymentMethodUsecase: DeletePaymentMethodUsecase
  ) {}

  /** Cashiers need this to build the checkout, so it's gated on payments, not settings. */
  @Get()
  @UseGuards(...VIEW)
  @CheckPolicies(checkPermissionRules([["payments:view"]]))
  async list(@AuthUser() authEntity: AuthEntity): Promise<IHttpResponse<IPaymentMethodConfig[]>> {
    return buildHttpResponse(await this.listPaymentMethodsUsecase.execute(authEntity), MONEY_ACCOUNT_SUCCESS_MESSAGES.METHODS_FETCHED);
  }

  @Post()
  @UseGuards(...EDIT)
  @CheckPolicies(checkPermissionRules([["settings:edit"]]))
  async create(@Body() dto: CreatePaymentMethodDto, @AuthUser() authEntity: AuthEntity): Promise<IHttpResponse<IPaymentMethodConfig>> {
    return buildHttpResponse(await this.createPaymentMethodUsecase.execute(dto, authEntity), MONEY_ACCOUNT_SUCCESS_MESSAGES.METHOD_CREATED);
  }

  @Patch(":id")
  @UseGuards(...EDIT)
  @CheckPolicies(checkPermissionRules([["settings:edit"]]))
  async update(
    @Param("id") id: string,
    @Body() dto: UpdatePaymentMethodDto,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<IPaymentMethodConfig>> {
    return buildHttpResponse(
      await this.updatePaymentMethodUsecase.execute(id, dto, authEntity),
      MONEY_ACCOUNT_SUCCESS_MESSAGES.METHOD_UPDATED
    );
  }

  /** Hard delete, and only for a method nothing was ever taken with. Anything with history is archived instead. */
  @Delete(":id")
  @UseGuards(...EDIT)
  @CheckPolicies(checkPermissionRules([["settings:edit"]]))
  async remove(@Param("id") id: string, @AuthUser() authEntity: AuthEntity): Promise<IHttpResponse<null>> {
    return buildHttpResponse(await this.deletePaymentMethodUsecase.execute(id, authEntity), MONEY_ACCOUNT_SUCCESS_MESSAGES.METHOD_DELETED);
  }
}
