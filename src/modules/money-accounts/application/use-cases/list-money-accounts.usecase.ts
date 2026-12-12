import { Injectable } from "@nestjs/common";
import { AuthEntity } from "../../../../common/interfaces";
import { IMoneyAccount } from "../../domain/interfaces/money-account.interface";
import { MoneyAccountRepository } from "../../domain/repositories/money-account.repository";

@Injectable()
export class ListMoneyAccountsUsecase {
  constructor(private readonly repository: MoneyAccountRepository) {}

  /** Archived accounts included, so the settings page can restore them. */
  async execute(authEntity: AuthEntity): Promise<IMoneyAccount[]> {
    return this.repository.findAccounts(authEntity.restaurantId);
  }
}
