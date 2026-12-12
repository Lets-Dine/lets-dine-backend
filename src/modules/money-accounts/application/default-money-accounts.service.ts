import { Injectable } from "@nestjs/common";
import { DEFAULT_MONEY_ACCOUNTS, DEFAULT_PAYMENT_METHODS } from "../domain/constants/defaults";
import { IMoneyAccountOptions, MoneyAccountRepository } from "../domain/repositories/money-account.repository";

/** Gives a restaurant its starting accounts and payment methods. Does nothing once it has any account. */
@Injectable()
export class DefaultMoneyAccountsService {
  constructor(private readonly repository: MoneyAccountRepository) {}

  async ensureDefaults(restaurantId: string, options?: IMoneyAccountOptions): Promise<void> {
    if ((await this.repository.countAccounts(restaurantId, options)) > 0) return;

    const accountIds = new Map<string, string>();
    for (const { name, type } of DEFAULT_MONEY_ACCOUNTS) {
      const account = await this.repository.createAccount({ restaurantId, branchId: null, name, type, isDefault: true }, options);
      accountIds.set(name, account.id);
    }
    for (const { name, kind, account, sortOrder } of DEFAULT_PAYMENT_METHODS) {
      await this.repository.createMethod(
        { restaurantId, name, kind, accountId: accountIds.get(account)!, allowAccountOverride: false, enabled: true, sortOrder },
        options
      );
    }
  }
}
