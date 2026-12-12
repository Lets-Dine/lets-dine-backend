import { Injectable } from "@nestjs/common";
import { MoneyAccountType, PaymentMethod, PaymentMethodKind } from "@prisma/client";
import { BadRequestException, NotFoundException } from "../../../common/exceptions";
import { MONEY_ACCOUNT_ERROR_MESSAGES } from "../domain/constants";
import { legacyMethodOf } from "../domain/constants/defaults";
import { IMoneyAccount } from "../domain/interfaces/money-account.interface";
import { IMoneyAccountOptions, MoneyAccountRepository } from "../domain/repositories/money-account.repository";
import { defaultTypeFor, fitsAccountType, isCashMethod } from "../domain/utils/routing.util";

export interface IRouteInput {
  restaurantId: string;
  branchId: string;
  /** The configured method the cashier chose. */
  paymentMethodConfigId?: string | null;
  /** The legacy method, when no configured method is named. */
  method?: PaymentMethod;
  /** Another account than the method's own, where the method allows it. */
  accountId?: string | null;
}

export interface IRoute {
  /** The cash book's four-way method this collection reports under. */
  method: PaymentMethod;
  paymentMethodConfigId: string | null;
  accountId: string;
}

/**
 * Decides where a collection or refund's money lands. Enforces the account rules in one place: the account must exist,
 * belong to this restaurant, be usable at this branch, and fit the kind of money (cash to a CASH account, everything else
 * to a BANK or WALLET account). Nothing else in the payment flow decides an account.
 */
@Injectable()
export class PaymentMethodResolver {
  constructor(private readonly repository: MoneyAccountRepository) {}

  async resolve(input: IRouteInput, options?: IMoneyAccountOptions): Promise<IRoute> {
    const { restaurantId, branchId } = input;

    if (input.paymentMethodConfigId) {
      const config = await this.repository.findMethod(input.paymentMethodConfigId, restaurantId, options);
      if (!config || config.archivedAt) throw new NotFoundException(MONEY_ACCOUNT_ERROR_MESSAGES.METHOD_NOT_FOUND);
      if (!config.enabled) throw new BadRequestException(MONEY_ACCOUNT_ERROR_MESSAGES.METHOD_DISABLED);
      if (input.accountId && input.accountId !== config.accountId && !config.allowAccountOverride) {
        throw new BadRequestException(MONEY_ACCOUNT_ERROR_MESSAGES.OVERRIDE_NOT_ALLOWED);
      }
      const account = await this.usableAccount(input.accountId ?? config.accountId, config.kind, input, options);
      return { method: legacyMethodOf(config.kind), paymentMethodConfigId: config.id, accountId: account.id };
    }

    const method = input.method;
    if (!method) throw new BadRequestException(MONEY_ACCOUNT_ERROR_MESSAGES.METHOD_NOT_FOUND);
    const account = input.accountId
      ? await this.usableAccount(input.accountId, isCashMethod(method) ? PaymentMethodKind.CASH : PaymentMethodKind.MANUAL, input, options)
      : await this.defaultAccount(restaurantId, branchId, defaultTypeFor(method), options);
    return { method, paymentMethodConfigId: null, accountId: account.id };
  }

  private async usableAccount(
    accountId: string,
    kind: PaymentMethodKind,
    input: IRouteInput,
    options?: IMoneyAccountOptions
  ): Promise<IMoneyAccount> {
    const account = await this.repository.findAccount(accountId, input.restaurantId, options);
    if (!account || account.archivedAt) throw new NotFoundException(MONEY_ACCOUNT_ERROR_MESSAGES.NOT_FOUND);
    if (account.branchId && account.branchId !== input.branchId) {
      throw new BadRequestException(MONEY_ACCOUNT_ERROR_MESSAGES.ACCOUNT_NOT_AT_BRANCH);
    }
    if (!fitsAccountType(account.type, kind === PaymentMethodKind.CASH)) {
      throw new BadRequestException(MONEY_ACCOUNT_ERROR_MESSAGES.TYPE_MISMATCH);
    }
    return account;
  }

  /** This branch's own default for the type, else the restaurant-wide one. */
  private async defaultAccount(
    restaurantId: string,
    branchId: string,
    type: MoneyAccountType,
    options?: IMoneyAccountOptions
  ): Promise<IMoneyAccount> {
    const defaults = await this.repository.findDefaultAccounts(restaurantId, type, options);
    const usable = defaults.filter(account => account.branchId === null || account.branchId === branchId);
    const account = usable.find(candidate => candidate.branchId === branchId) ?? usable[0];
    if (!account) throw new BadRequestException(MONEY_ACCOUNT_ERROR_MESSAGES.NO_DEFAULT_ACCOUNT);
    return account;
  }
}
