import { Injectable } from "@nestjs/common";
import { AuditAction } from "@prisma/client";
import { BadRequestException, NotFoundException } from "../../../../common/exceptions";
import { AuthEntity } from "../../../../common/interfaces";
import { formatMinor } from "../../../../common/utils/money.util";
import { AuditLogService } from "../../../audit-logs/application/audit-log.service";
import { SUPPLIERS_ERROR_MESSAGES } from "../../domain/constants";
import { IPayment } from "../../domain/interfaces/suppliers.interface";
import { SuppliersRepository } from "../../domain/repositories/suppliers.repository";
import { balanceOf } from "../../domain/utils/owed.util";
import { AdjustBalanceInput } from "../../interfaces/http/validations/adjust-balance.validation";

/**
 * Sets what a supplier's balance is by hand: reset to 0, an exact amount to pay, or an exact amount to collect
 * (an opening balance from the paper book, a dispute settled without money). Stored as the difference on the
 * payment ledger, so every balance sum sees it, and audited. Worked out here from fresh sums, never from a
 * figure the page sent, so a stale page still lands on the balance that was asked for.
 */
@Injectable()
export class AdjustSupplierBalanceUsecase {
  constructor(
    private readonly suppliersRepository: SuppliersRepository,
    private readonly auditLogService: AuditLogService
  ) {}

  async execute(dto: AdjustBalanceInput, authEntity: AuthEntity): Promise<IPayment> {
    const { restaurantId, branchId } = authEntity;
    const [saved, stats, paid] = await Promise.all([
      this.suppliersRepository.findSupplierByName(restaurantId, dto.supplier),
      this.suppliersRepository.findDeliveryStats(branchId),
      this.suppliersRepository.findPaidTotals(branchId),
    ]);
    const seen = stats.get(dto.supplier.toLowerCase());
    const name = saved?.name ?? seen?.name;
    if (!name) throw new NotFoundException(SUPPLIERS_ERROR_MESSAGES.NOT_FOUND);
    // Unclamped, so a supplier who owes us is moved from where it really is.
    const before = balanceOf(seen?.credit ?? 0, paid.get(name.toLowerCase()) ?? 0);
    // ponytail: read-then-write like payments; add a row lock if two people ever adjust the same supplier at once.
    const amount = before - dto.balance;
    if (amount === 0) throw new BadRequestException(SUPPLIERS_ERROR_MESSAGES.ADJUSTMENT_UNCHANGED);

    return this.suppliersRepository.transaction(async tx => {
      const row = await this.suppliersRepository.createAdjustment(
        { restaurantId, branchId, supplier: name, amount, note: dto.note, createdBy: authEntity.sub },
        tx
      );
      await this.auditLogService.record(
        {
          action: AuditAction.supplier_balance_adjusted,
          subject: name,
          detail: `Set balance from ${describeBalance(before)} to ${describeBalance(dto.balance)}: ${dto.note}`,
        },
        authEntity,
        tx
      );
      return row;
    });
  }
}

const describeBalance = (b: number) => (b === 0 ? "nothing" : b > 0 ? `${formatMinor(b)} to pay` : `${formatMinor(-b)} to collect`);
