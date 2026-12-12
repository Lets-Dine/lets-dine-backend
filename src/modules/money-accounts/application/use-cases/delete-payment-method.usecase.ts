import { Injectable } from "@nestjs/common";
import { AuditAction } from "@prisma/client";
import { ConflictException, NotFoundException } from "../../../../common/exceptions";
import { AuthEntity } from "../../../../common/interfaces";
import { AuditLogService } from "../../../audit-logs/application/audit-log.service";
import { MONEY_ACCOUNT_ERROR_MESSAGES } from "../../domain/constants";
import { MoneyAccountRepository } from "../../domain/repositories/money-account.repository";

@Injectable()
export class DeletePaymentMethodUsecase {
  constructor(
    private readonly repository: MoneyAccountRepository,
    private readonly auditLogService: AuditLogService
  ) {}

  /**
   * Any method can be deleted: the money sits in accounts, not in the method. Its collections and refunds keep its name, and
   * their link to it is cleared by the database. Only a delivered order still to be settled holds on to it, since settling resolves it.
   */
  async execute(id: string, authEntity: AuthEntity): Promise<null> {
    const { restaurantId } = authEntity;
    return this.repository.$transaction(async tx => {
      const method = await this.repository.findMethod(id, restaurantId, { tx });
      if (!method) throw new NotFoundException(MONEY_ACCOUNT_ERROR_MESSAGES.METHOD_NOT_FOUND);
      if ((await this.repository.countUnsettledDeliveriesWithMethod(id, { tx })) > 0) {
        throw new ConflictException(MONEY_ACCOUNT_ERROR_MESSAGES.METHOD_IN_USE_BY_DELIVERY);
      }
      await this.repository.snapshotMethodName(id, method.name, { tx });
      await this.repository.deleteMethod(id, { tx });
      await this.auditLogService.record(
        { action: AuditAction.settings_updated, subject: `Payment method ${method.name}`, detail: "deleted" },
        authEntity,
        tx
      );
      return null;
    });
  }
}
