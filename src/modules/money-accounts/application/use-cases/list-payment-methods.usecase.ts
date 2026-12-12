import { Injectable } from "@nestjs/common";
import { AuthEntity } from "../../../../common/interfaces";
import { IPaymentMethodConfig } from "../../domain/interfaces/money-account.interface";
import { MoneyAccountRepository } from "../../domain/repositories/money-account.repository";

@Injectable()
export class ListPaymentMethodsUsecase {
  constructor(private readonly repository: MoneyAccountRepository) {}

  async execute(authEntity: AuthEntity): Promise<IPaymentMethodConfig[]> {
    return this.repository.findMethods(authEntity.restaurantId);
  }
}
