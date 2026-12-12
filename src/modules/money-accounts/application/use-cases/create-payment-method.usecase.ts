import { Injectable } from "@nestjs/common";
import { AuditAction, PaymentMethodKind } from "@prisma/client";
import { BadRequestException, ConflictException, NotFoundException } from "../../../../common/exceptions";
import { AuthEntity } from "../../../../common/interfaces";
import { AuditLogService } from "../../../audit-logs/application/audit-log.service";
import { MONEY_ACCOUNT_ERROR_MESSAGES } from "../../domain/constants";
import { IPaymentMethodConfig } from "../../domain/interfaces/money-account.interface";
import { MoneyAccountRepository } from "../../domain/repositories/money-account.repository";
import { fitsAccountType } from "../../domain/utils/routing.util";
import { CreatePaymentMethodInput } from "../../interfaces/http/validations/payment-method.validation";

@Injectable()
export class CreatePaymentMethodUsecase {
  constructor(
    private readonly repository: MoneyAccountRepository,
    private readonly auditLogService: AuditLogService
  ) {}

  async execute(dto: CreatePaymentMethodInput, authEntity: AuthEntity): Promise<IPaymentMethodConfig> {
    const { restaurantId } = authEntity;

    const account = await this.repository.findAccount(dto.accountId, restaurantId);
    if (!account || account.archivedAt) throw new NotFoundException(MONEY_ACCOUNT_ERROR_MESSAGES.NOT_FOUND);
    if (!fitsAccountType(account.type, dto.kind === PaymentMethodKind.CASH)) {
      throw new BadRequestException(MONEY_ACCOUNT_ERROR_MESSAGES.TYPE_MISMATCH);
    }
    if ((await this.repository.findMethodsNamed(restaurantId, dto.name)).length > 0) {
      throw new ConflictException(MONEY_ACCOUNT_ERROR_MESSAGES.METHOD_NAME_TAKEN);
    }

    return this.repository.$transaction(async tx => {
      const qrImageUrl = dto.kind === PaymentMethodKind.STATIC_QR ? (dto.qrImageUrl ?? null) : null;
      const method = await this.repository.createMethod({ restaurantId, ...dto, qrImageUrl }, { tx });
      await this.auditLogService.record(
        { action: AuditAction.settings_updated, subject: `Payment method ${method.name}`, detail: `Added, paid into ${account.name}` },
        authEntity,
        tx
      );
      return method;
    });
  }
}
