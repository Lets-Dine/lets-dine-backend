import { Injectable } from "@nestjs/common";
import { MoneyAccountType, PaymentMethod } from "@prisma/client";
import { AuthEntity } from "../../../../common/interfaces";
import { IAccountRef, ILedgerEntry } from "../../domain/interfaces/ledger.interface";
import { LedgerRepository } from "../../domain/repositories/ledger.repository";
import { legacyCountCovers, resolveBaseline } from "../../domain/utils/account-activity.util";
import { FetchLedgerEntriesQuery } from "../../interfaces/http/validations/fetch-ledger-entries.validation";

/**
 * The open period as one tape: the opening float, then every sale and expense in the order it happened.
 * With `from`/`to` it reads that window instead (a past close, a chosen day) — no opening line, the caller knows its own base.
 */
@Injectable()
export class GetLedgerEntriesUsecase {
  constructor(private readonly ledgerRepository: LedgerRepository) {}

  async execute(authEntity: AuthEntity, { from, to }: FetchLedgerEntriesQuery = {}): Promise<ILedgerEntry[]> {
    const scope = { restaurantId: authEntity.restaurantId, branchId: authEntity.branchId };
    const history = Boolean(from || to);
    const last = history ? null : await this.ledgerRepository.findLastClose(scope);
    if (!history && !last) return [];

    const [sales, expenses, accounts, closeCounts] = await Promise.all([
      this.ledgerRepository.fetchSales(scope, last?.closedAt ?? from ?? null, to),
      this.ledgerRepository.fetchAllExpenses(scope, last?.closedAt ?? from ?? null, to),
      this.ledgerRepository.findBranchAccounts(scope),
      last ? this.ledgerRepository.findCloseAccountCounts(last.id) : Promise.resolve([]),
    ]);

    const byId = new Map(accounts.map(a => [a.id, a]));
    const defaultCash = accounts.find(a => a.isDefault && a.type === MoneyAccountType.CASH) ?? null;
    const defaultBank = accounts.find(a => a.isDefault && a.type === MoneyAccountType.BANK) ?? null;
    const locate = (accountId: string | null, fallback: "cash" | "bank"): IAccountRef | null =>
      (accountId ? byId.get(accountId) : undefined) ?? (fallback === "cash" ? defaultCash : defaultBank);
    const sideOf = (method: PaymentMethod): "cash" | "bank" => (method === PaymentMethod.CASH ? "cash" : "bank");

    const openingDeltas: Record<string, number> = {};
    if (last) {
      const countByAccount = new Map(closeCounts.map(c => [c.accountId, c.counted]));
      for (const account of accounts) {
        const direct = countByAccount.get(account.id);
        if (direct !== undefined) {
          openingDeltas[account.id] = direct;
          continue;
        }
        const baseline = resolveBaseline(account, null, last, legacyCountCovers(account, accounts));
        if (baseline) openingDeltas[account.id] = baseline.counted;
      }
    }

    const entries: ILedgerEntry[] = [
      ...(last
        ? [
            {
              id: last.id,
              kind: "opening" as const,
              at: last.closedAt,
              amount: last.closingCounted + last.bankCounted,
              method: "CASH" as const,
              cashDelta: last.closingCounted,
              bankDelta: last.bankCounted,
              ...(Object.keys(openingDeltas).length > 0 && { accountDeltas: openingDeltas }),
              label: "Day opened",
              detail: last.closedByName ?? "",
              sourceType: "CLOSE" as const,
              sourceId: last.id,
              reference: "",
            },
          ]
        : []),
      ...sales.map((sale): ILedgerEntry => {
        const account = locate(sale.accountId, sideOf(sale.method));
        return {
          id: sale.id,
          kind: "sale",
          at: sale.createdAt,
          amount: sale.total,
          method: sale.method,
          cashDelta: sale.method === "CASH" ? sale.total : 0,
          bankDelta: sale.method === "CASH" ? 0 : sale.total,
          ...(account && { accountDeltas: { [account.id]: sale.total }, accountName: account.name }),
          label: sale.items.map(item => `${item.quantity}× ${item.dishNameSnapshot}`).join(", "),
          detail: sale.tableName ?? "Counter or delivery",
          sourceType: "PAYMENT",
          sourceId: sale.paymentId,
          reference: sale.reference,
        };
      }),
      ...expenses.map((expense): ILedgerEntry => {
        const toBank = expense.kind === "DEPOSIT";
        const transfer = toBank || expense.kind === "WITHDRAWAL";
        const sign = expense.kind === "EXPENSE" ? -1 : 1;
        const onCash = expense.method === "CASH";
        const fromAcc = transfer ? locate(expense.accountId, toBank ? "cash" : "bank") : null;
        const toAcc = transfer ? locate(expense.toAccountId, toBank ? "bank" : "cash") : null;
        // Which side each end sits on: cash→cash or bank→bank moves nothing between sides.
        const fromCash = fromAcc ? fromAcc.type === "CASH" : !toBank;
        const toCash = toAcc ? toAcc.type === "CASH" : !toBank;
        const sideShift = fromCash === toCash ? 0 : toCash ? expense.amount : -expense.amount;
        const singleAcc = transfer ? null : locate(expense.accountId, sideOf(expense.method));
        const accountDeltas: Record<string, number> = {};
        if (transfer) {
          if (fromAcc) accountDeltas[fromAcc.id] = -expense.amount;
          if (toAcc) accountDeltas[toAcc.id] = expense.amount;
        } else if (singleAcc) {
          accountDeltas[singleAcc.id] = sign * expense.amount;
        }
        return {
          id: expense.id,
          kind: transfer ? "transfer" : expense.kind === "INCOME" ? "income" : expense.paymentRefundId ? "refund" : "expense",
          at: expense.createdAt,
          amount: expense.amount,
          method: expense.method,
          // A transfer shifts money from one side to the other; anything else lands on the side it was paid with.
          cashDelta: transfer ? sideShift : onCash ? sign * expense.amount : 0,
          bankDelta: transfer ? -sideShift : onCash ? 0 : sign * expense.amount,
          ...(Object.keys(accountDeltas).length > 0 && { accountDeltas }),
          ...(singleAcc && { accountName: singleAcc.name }),
          label: transfer
            ? fromAcc && toAcc
              ? `${fromAcc.name} → ${toAcc.name}`
              : toBank
                ? "Drawer → Bank"
                : "Bank → Drawer"
            : expense.category,
          detail: [expense.kind === "INCOME" ? "Income" : "", expense.note, expense.createdByName].filter(Boolean).join(" · "),
          locked:
            expense.deliverySettlementId !== null ||
            expense.supplierPaymentId !== null ||
            expense.paymentRefundId !== null ||
            expense.recurringExpenseId !== null,
          // Classified by which record posted the row (its link), so a supplier payment is never mistaken for a plain expense.
          ...(expense.paymentRefundId
            ? { sourceType: "REFUND" as const, sourceId: expense.paymentRefundId }
            : expense.supplierPaymentId
              ? { sourceType: "SUPPLIER_PAYMENT" as const, sourceId: expense.supplierPaymentId }
              : expense.deliverySettlementId
                ? { sourceType: "DELIVERY_SETTLEMENT" as const, sourceId: expense.deliverySettlementId }
                : {
                    sourceType: transfer ? ("TRANSFER" as const) : expense.kind === "INCOME" ? ("INCOME" as const) : ("EXPENSE" as const),
                    sourceId: expense.id,
                  }),
          reference: "",
        };
      }),
    ];

    return entries.sort((a, b) => a.at.getTime() - b.at.getTime());
  }
}
