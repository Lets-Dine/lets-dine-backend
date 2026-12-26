import { Injectable } from "@nestjs/common";
import { ExpenseKind, MoneyAccountType, PaymentMethod } from "@prisma/client";
import { BadRequestException } from "../../../../common/exceptions";
import { AuthEntity } from "../../../../common/interfaces";
import { LEDGER_ERROR_MESSAGES } from "../../domain/constants";
import { IExpense, IAccountRef } from "../../domain/interfaces/ledger.interface";
import { ILedgerScope, LedgerRepository } from "../../domain/repositories/ledger.repository";
import { CreateExpenseInput } from "../../interfaces/http/validations/create-expense.validation";

/** An off-cash account takes off-cash methods: a CASH method there becomes CARD, the generic off-cash one. */
function methodFor(type: MoneyAccountType, method: PaymentMethod): PaymentMethod {
  if (type === MoneyAccountType.CASH) return PaymentMethod.CASH;
  return method === PaymentMethod.CASH ? PaymentMethod.CARD : method;
}

@Injectable()
export class CreateExpenseUsecase {
  constructor(private readonly ledgerRepository: LedgerRepository) {}

  async execute(dto: CreateExpenseInput, authEntity: AuthEntity): Promise<IExpense> {
    const scope = { restaurantId: authEntity.restaurantId, branchId: authEntity.branchId };
    const placed = await this.place(dto, scope);
    return this.ledgerRepository.createExpense({
      kind: dto.kind,
      amount: dto.amount,
      category: dto.category.toLowerCase() === "stock" ? "Stock" : dto.category,
      note: dto.note,
      ...(dto.transactionDate ? { transactionDate: new Date(dto.transactionDate) } : {}),
      method: placed.method,
      accountId: placed.accountId,
      toAccountId: placed.toAccountId,
      restaurantId: authEntity.restaurantId,
      branchId: authEntity.branchId,
      createdBy: authEntity.sub,
      createdByName: authEntity.name,
    });
  }

  /** Which account(s) the money moves through. Without any account named, the row keeps its method and reads the defaults later. */
  private async place(
    dto: CreateExpenseInput,
    scope: ILedgerScope
  ): Promise<{ method: PaymentMethod; accountId: string | null; toAccountId: string | null }> {
    const transfer = dto.kind === ExpenseKind.DEPOSIT || dto.kind === ExpenseKind.WITHDRAWAL;

    if (!transfer) {
      if (dto.toAccountId) throw new BadRequestException(LEDGER_ERROR_MESSAGES.TO_ACCOUNT_ONLY_FOR_TRANSFERS);
      if (!dto.accountId) return { method: dto.method, accountId: null, toAccountId: null };
      const account = await this.usableAccount(dto.accountId, scope);
      return { method: methodFor(account.type, dto.method), accountId: account.id, toAccountId: null };
    }

    if (!dto.accountId && !dto.toAccountId) return { method: dto.method, accountId: null, toAccountId: null };
    if (!dto.accountId || !dto.toAccountId) throw new BadRequestException(LEDGER_ERROR_MESSAGES.TRANSFER_NEEDS_BOTH_ACCOUNTS);
    if (dto.accountId === dto.toAccountId) throw new BadRequestException(LEDGER_ERROR_MESSAGES.TRANSFER_SAME_ACCOUNT);
    const from = await this.usableAccount(dto.accountId, scope);
    const to = await this.usableAccount(dto.toAccountId, scope);
    // A deposit takes drawer cash to an off-cash account; a withdrawal takes it back. Anything else would break the drawer maths.
    const fromCash = from.type === MoneyAccountType.CASH;
    const correctSides =
      dto.kind === ExpenseKind.DEPOSIT ? fromCash && to.type !== MoneyAccountType.CASH : !fromCash && to.type === MoneyAccountType.CASH;
    if (!correctSides) throw new BadRequestException(LEDGER_ERROR_MESSAGES.TRANSFER_WRONG_SIDES);
    // Transfers are drawer-side rows, as they always were.
    return { method: PaymentMethod.CASH, accountId: from.id, toAccountId: to.id };
  }

  private async usableAccount(id: string, scope: ILedgerScope): Promise<IAccountRef> {
    const account = await this.ledgerRepository.findAccount(id, scope);
    if (!account) throw new BadRequestException(LEDGER_ERROR_MESSAGES.ACCOUNT_NOT_FOUND);
    if (account.archivedAt) throw new BadRequestException(LEDGER_ERROR_MESSAGES.ACCOUNT_ARCHIVED);
    return account;
  }
}
