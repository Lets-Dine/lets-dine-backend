import { Injectable } from "@nestjs/common";
import { AuditAction } from "@prisma/client";
import { ConflictException, NotFoundException, BadRequestException } from "../../../../common/exceptions";
import { AuthEntity } from "../../../../common/interfaces";
import { AuditLogService } from "../../../audit-logs/application/audit-log.service";
import { MONEY_ACCOUNT_ERROR_MESSAGES } from "../../domain/constants";
import { IMoneyAccount } from "../../domain/interfaces/money-account.interface";
import { MoneyAccountRepository } from "../../domain/repositories/money-account.repository";
import { UpdateMoneyAccountInput } from "../../interfaces/http/validations/money-account.validation";

@Injectable()
export class UpdateMoneyAccountUsecase {
  constructor(
    private readonly repository: MoneyAccountRepository,
    private readonly auditLogService: AuditLogService
  ) {}

  /** Type, branch and the cash/bank split are fixed at creation: changing them would move money the books already attribute. */
  async execute(id: string, dto: UpdateMoneyAccountInput, authEntity: AuthEntity): Promise<IMoneyAccount> {
    const { restaurantId } = authEntity;
    const account = await this.repository.findAccount(id, restaurantId);
    if (!account) throw new NotFoundException(MONEY_ACCOUNT_ERROR_MESSAGES.NOT_FOUND);

    const willBeArchived = dto.archived ?? account.archivedAt !== null;
    if (dto.isDefault && willBeArchived) throw new NotFoundException(MONEY_ACCOUNT_ERROR_MESSAGES.NOT_FOUND);
    if (dto.isDefault === false && account.isDefault) throw new BadRequestException(MONEY_ACCOUNT_ERROR_MESSAGES.DEFAULT_UNSET);

    const nextName = dto.name ?? account.name;
    const restoring = dto.archived === false && account.archivedAt !== null;
    if (nextName !== account.name || restoring) {
      if ((await this.repository.findAccountsNamed(restaurantId, nextName, id)).length > 0) {
        throw new ConflictException(MONEY_ACCOUNT_ERROR_MESSAGES.NAME_TAKEN);
      }
    }
    if (dto.archived === true && account.archivedAt === null) {
      if (account.isDefault) throw new ConflictException(MONEY_ACCOUNT_ERROR_MESSAGES.DEFAULT_ARCHIVE);
      if ((await this.repository.countMethodsUsing(id)) > 0) throw new ConflictException(MONEY_ACCOUNT_ERROR_MESSAGES.IN_USE);
    }

    const changes: string[] = [];
    if (nextName !== account.name) changes.push(`renamed to ${nextName}`);
    if (dto.isDefault && !account.isDefault) changes.push("made default");
    if (dto.archived === true && account.archivedAt === null) changes.push("archived");
    if (restoring) changes.push("restored");

    return this.repository.$transaction(async tx => {
      if (dto.isDefault && !account.isDefault) {
        await this.repository.clearDefaults(restaurantId, account.type, account.branchId, id, { tx });
      }
      const updated = await this.repository.updateAccount(
        id,
        {
          ...(nextName !== account.name && { name: nextName }),
          ...(dto.isDefault && { isDefault: true }),
          ...(dto.openingBalance !== undefined && { openingBalance: dto.openingBalance }),
          ...(dto.archived !== undefined && { archivedAt: dto.archived ? new Date() : null }),
        },
        { tx }
      );
      const targetBranchId = account.branchId ?? authEntity.branchId;
      if (dto.openingBalance !== undefined && dto.openingBalance !== account.openingBalance && targetBranchId) {
        await this.repository.seedOpeningBalance(restaurantId, targetBranchId, account.id, dto.openingBalance, { tx });
      }
      if (changes.length > 0) {
        await this.auditLogService.record(
          { action: AuditAction.settings_updated, subject: `Account ${account.name}`, detail: changes.join(", ") },
          authEntity,
          tx
        );
      }
      return updated;
    });
  }
}
