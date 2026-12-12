import { Injectable } from "@nestjs/common";
import { AuditAction } from "@prisma/client";
import { ConflictException, NotFoundException } from "../../../../common/exceptions";
import { AuthEntity } from "../../../../common/interfaces";
import { AuditLogService } from "../../../audit-logs/application/audit-log.service";
import { MONEY_ACCOUNT_ERROR_MESSAGES } from "../../domain/constants";
import { IMoneyAccount } from "../../domain/interfaces/money-account.interface";
import { MoneyAccountRepository } from "../../domain/repositories/money-account.repository";
import { CreateMoneyAccountInput } from "../../interfaces/http/validations/money-account.validation";

@Injectable()
export class CreateMoneyAccountUsecase {
  constructor(
    private readonly repository: MoneyAccountRepository,
    private readonly auditLogService: AuditLogService
  ) {}

  async execute(dto: CreateMoneyAccountInput, authEntity: AuthEntity): Promise<IMoneyAccount> {
    const { restaurantId } = authEntity;
    const branchId = dto.branchId ?? null;

    if (branchId && !(await this.repository.branchInRestaurant(restaurantId, branchId))) {
      throw new NotFoundException(MONEY_ACCOUNT_ERROR_MESSAGES.BRANCH_NOT_FOUND);
    }
    if ((await this.repository.findAccountsNamed(restaurantId, dto.name)).length > 0) {
      throw new ConflictException(MONEY_ACCOUNT_ERROR_MESSAGES.NAME_TAKEN);
    }

    // Left blank, the account opens at nothing — and is seeded on the cash book all the same, so it is tracked from the start.
    const openingBalance = dto.openingBalance ?? 0;
    return this.repository.$transaction(async tx => {
      // One default per type per branch scope. Setting a new one hands the role over from the old.
      if (dto.isDefault) await this.repository.clearDefaults(restaurantId, dto.type, branchId, undefined, { tx });
      const account = await this.repository.createAccount(
        { restaurantId, branchId, name: dto.name, type: dto.type, isDefault: dto.isDefault, openingBalance },
        { tx }
      );
      const targetBranchId = branchId ?? authEntity.branchId;
      if (targetBranchId) {
        await this.repository.seedOpeningBalance(restaurantId, targetBranchId, account.id, openingBalance, { tx });
      }
      await this.auditLogService.record(
        {
          action: AuditAction.settings_updated,
          subject: `Account ${account.name}`,
          detail: `Added ${account.type.toLowerCase()} account${branchId ? " for one branch" : ""}${account.isDefault ? ", as default" : ""}`,
        },
        authEntity,
        tx
      );
      return account;
    });
  }
}
