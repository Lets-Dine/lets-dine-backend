import { Injectable } from "@nestjs/common";
import { AuditAction } from "@prisma/client";
import { ConflictException, NotFoundException } from "../../../../common/exceptions";
import { AuthEntity } from "../../../../common/interfaces";
import { AuditLogService } from "../../../audit-logs/application/audit-log.service";
import { MONEY_ACCOUNT_ERROR_MESSAGES } from "../../domain/constants";
import { MoneyAccountRepository } from "../../domain/repositories/money-account.repository";
import { isForeignKeyViolation } from "../../domain/utils/foreign-key-violation.util";

@Injectable()
export class DeleteMoneyAccountUsecase {
  constructor(
    private readonly repository: MoneyAccountRepository,
    private readonly auditLogService: AuditLogService
  ) {}

  /** An account can be deleted only when no money has ever moved through it and no method still points at it. Otherwise it is archived. */
  async execute(id: string, authEntity: AuthEntity): Promise<null> {
    const { restaurantId } = authEntity;
    try {
      return await this.repository.$transaction(async tx => {
        const account = await this.repository.findAccount(id, restaurantId, { tx });
        if (!account) throw new NotFoundException(MONEY_ACCOUNT_ERROR_MESSAGES.NOT_FOUND);
        if (account.isDefault) throw new ConflictException(MONEY_ACCOUNT_ERROR_MESSAGES.DEFAULT_DELETE);
        if ((await this.repository.countAllMethodsUsing(id, { tx })) > 0) throw new ConflictException(MONEY_ACCOUNT_ERROR_MESSAGES.IN_USE);
        if ((await this.repository.countPaymentsIntoAccount(id, { tx })) > 0) {
          throw new ConflictException(MONEY_ACCOUNT_ERROR_MESSAGES.ACCOUNT_HAS_HISTORY);
        }
        await this.repository.deleteAccount(id, { tx });
        await this.auditLogService.record(
          { action: AuditAction.settings_updated, subject: `Account ${account.name}`, detail: "deleted" },
          authEntity,
          tx
        );
        return null;
      });
    } catch (error) {
      if (isForeignKeyViolation(error)) throw new ConflictException(MONEY_ACCOUNT_ERROR_MESSAGES.ACCOUNT_HAS_HISTORY);
      throw error;
    }
  }
}
