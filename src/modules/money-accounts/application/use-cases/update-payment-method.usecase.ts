import { Injectable } from "@nestjs/common";
import { AuditAction } from "@prisma/client";
import { BadRequestException, ConflictException, NotFoundException } from "../../../../common/exceptions";
import { AuthEntity } from "../../../../common/interfaces";
import { AuditLogService } from "../../../audit-logs/application/audit-log.service";
import { MONEY_ACCOUNT_ERROR_MESSAGES } from "../../domain/constants";
import { IPaymentMethodConfig } from "../../domain/interfaces/money-account.interface";
import { MoneyAccountRepository } from "../../domain/repositories/money-account.repository";
import { fitsAccountType } from "../../domain/utils/routing.util";
import { PaymentMethodKind } from "@prisma/client";
import { UpdatePaymentMethodInput } from "../../interfaces/http/validations/payment-method.validation";

@Injectable()
export class UpdatePaymentMethodUsecase {
  constructor(
    private readonly repository: MoneyAccountRepository,
    private readonly auditLogService: AuditLogService
  ) {}

  /** The kind is fixed at creation: a cash method and a card method are different things to the books. */
  async execute(id: string, dto: UpdatePaymentMethodInput, authEntity: AuthEntity): Promise<IPaymentMethodConfig> {
    const { restaurantId } = authEntity;
    const method = await this.repository.findMethod(id, restaurantId);
    if (!method) throw new NotFoundException(MONEY_ACCOUNT_ERROR_MESSAGES.METHOD_NOT_FOUND);

    const restoring = dto.archived === false && method.archivedAt !== null;
    const nextName = dto.name ?? method.name;
    if (nextName !== method.name || restoring) {
      if ((await this.repository.findMethodsNamed(restaurantId, nextName, id)).length > 0) {
        throw new ConflictException(MONEY_ACCOUNT_ERROR_MESSAGES.METHOD_NAME_TAKEN);
      }
    }

    // Re-check the account whenever it changes or the method comes back, since it may have been archived since.
    const accountId = dto.accountId ?? method.accountId;
    if (dto.accountId !== undefined || restoring) {
      const account = await this.repository.findAccount(accountId, restaurantId);
      if (!account || account.archivedAt) throw new NotFoundException(MONEY_ACCOUNT_ERROR_MESSAGES.NOT_FOUND);
      if (!fitsAccountType(account.type, method.kind === PaymentMethodKind.CASH)) {
        throw new BadRequestException(MONEY_ACCOUNT_ERROR_MESSAGES.TYPE_MISMATCH);
      }
    }

    const changes: string[] = [];
    if (nextName !== method.name) changes.push(`renamed to ${nextName}`);
    if (accountId !== method.accountId) changes.push("moved to another account");
    if (dto.enabled !== undefined && dto.enabled !== method.enabled) changes.push(dto.enabled ? "switched on" : "switched off");
    if (dto.archived === true && method.archivedAt === null) changes.push("archived");
    if (restoring) changes.push("restored");

    return this.repository.$transaction(async tx => {
      const updated = await this.repository.updateMethod(
        id,
        {
          ...(nextName !== method.name && { name: nextName }),
          ...(dto.accountId !== undefined && { accountId }),
          ...(dto.allowAccountOverride !== undefined && { allowAccountOverride: dto.allowAccountOverride }),
          ...(dto.enabled !== undefined && { enabled: dto.enabled }),
          ...(dto.sortOrder !== undefined && { sortOrder: dto.sortOrder }),
          ...(dto.qrImageUrl !== undefined && method.kind === PaymentMethodKind.STATIC_QR && { qrImageUrl: dto.qrImageUrl }),
          ...(dto.archived !== undefined && { archivedAt: dto.archived ? new Date() : null }),
        },
        { tx }
      );
      if (changes.length > 0) {
        await this.auditLogService.record(
          { action: AuditAction.settings_updated, subject: `Payment method ${method.name}`, detail: changes.join(", ") },
          authEntity,
          tx
        );
      }
      return updated;
    });
  }
}
