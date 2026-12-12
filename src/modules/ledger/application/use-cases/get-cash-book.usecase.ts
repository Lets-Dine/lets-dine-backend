import { Injectable } from "@nestjs/common";
import { AuthEntity } from "../../../../common/interfaces";
import { IAccountFlow, IAccountRef, ICashBook, ICashBookAccount } from "../../domain/interfaces/ledger.interface";
import { ILedgerScope, LedgerRepository } from "../../domain/repositories/ledger.repository";
import { EMPTY_ACCOUNT_FLOW, legacyCountCovers, netOf, resolveBaseline } from "../../domain/utils/account-activity.util";
import { EMPTY_TOTALS, expectedBalances } from "../../domain/utils/ledger-balances.util";
import { FetchLedgerEntriesQuery } from "../../interfaces/http/validations/fetch-ledger-entries.validation";
import { GetLedgerEntriesUsecase } from "./get-ledger-entries.usecase";

/**
 * The drawer and the bank over any window: what they held at `from`, what came in, went out and moved
 * between them, and what they hold at `to`. Rolled forward from the last cash-up at or before `from`, so
 * `opening + receipts − payments ± transfers = closing` always reconciles against the entries listed.
 * Only money that moved is in here — an unpaid sale or bill has no tender or expense row, so it adds nothing.
 *
 * `accounts` gives the same window per account. An account that has never been counted has no opening or closing
 * balance — only its movements — until a cash-up counts it.
 */
@Injectable()
export class GetCashBookUsecase {
  constructor(
    private readonly ledgerRepository: LedgerRepository,
    private readonly getLedgerEntriesUsecase: GetLedgerEntriesUsecase
  ) {}

  async execute(authEntity: AuthEntity, { from, to }: Required<FetchLedgerEntriesQuery>): Promise<ICashBook> {
    const scope = { restaurantId: authEntity.restaurantId, branchId: authEntity.branchId };
    const base = await this.ledgerRepository.findLastCloseAtOrBefore(scope, from);
    // Before the first cash-up there is no counted balance to start from: books open at zero.
    const sinceBase = base ? (await this.ledgerRepository.periodActivity(scope, base.closedAt, from)).totals : EMPTY_TOTALS;
    const opening = expectedBalances(base?.closingCounted ?? 0, base?.bankCounted ?? 0, sinceBase);
    const window = await this.ledgerRepository.periodActivity(scope, from, to);
    const t = window.totals;
    const expected = expectedBalances(opening.cash, opening.bank, t);
    // A cash-up inside the window replaces what the books expected with what was counted, and the next window opens from that count —
    // so the closing here must too. The gap is shown, never absorbed, so the statement still adds up line by line.
    const lastCloseInWindow = await this.ledgerRepository.findLastCloseAtOrBefore(scope, to);
    const closing =
      lastCloseInWindow && lastCloseInWindow.closedAt > from
        ? expectedBalances(
            lastCloseInWindow.closingCounted,
            lastCloseInWindow.bankCounted,
            (await this.ledgerRepository.periodActivity(scope, lastCloseInWindow.closedAt, to)).totals
          )
        : expected;
    const entries = await this.getLedgerEntriesUsecase.execute(authEntity, { from, to });
    return {
      from,
      to,
      opening,
      receipts: { cash: t.cashSales + t.cashIncome, bank: t.cardSales + t.cardIncome },
      payments: { cash: t.cashExpenses, bank: t.cardExpenses },
      // Drawer → bank is `deposits`, bank → drawer `withdrawals`; neither is income or spend.
      transfers: { cashToBank: t.deposits, bankToCash: t.withdrawals },
      adjustment: { cash: closing.cash - expected.cash, bank: closing.bank - expected.bank },
      closing,
      accounts: await this.accountsBook(scope, from, to, window.byAccount),
      entries,
    };
  }

  private async accountsBook(
    scope: ILedgerScope,
    from: Date,
    to: Date,
    windowFlows: Map<string, IAccountFlow>
  ): Promise<ICashBookAccount[]> {
    const accounts = await this.ledgerRepository.findBranchAccounts(scope);
    const openingBy = await this.balancesAt(scope, accounts, from);
    const closingBy = await this.balancesAt(scope, accounts, to);
    return accounts.map(account => {
      const flow = windowFlows.get(account.id) ?? EMPTY_ACCOUNT_FLOW;
      const opening = openingBy.get(account.id) ?? null;
      const closing = closingBy.get(account.id) ?? null;
      return {
        accountId: account.id,
        name: account.name,
        type: account.type,
        isDefault: account.isDefault,
        archived: account.archivedAt !== null,
        opening,
        receipts: flow.receipts,
        payments: flow.payments,
        transfersIn: flow.transfersIn,
        transfersOut: flow.transfersOut,
        adjustment: opening !== null && closing !== null ? closing - (opening + netOf(flow)) : null,
        closing,
      };
    });
  }

  /** Each account's balance at `at`, or null while it has never been counted up to that moment. */
  private async balancesAt(scope: ILedgerScope, accounts: IAccountRef[], at: Date): Promise<Map<string, number | null>> {
    const balances = new Map<string, number | null>();
    if (accounts.length === 0) return balances;
    const legacyClose = await this.ledgerRepository.findLastCloseAtOrBefore(scope, at);
    for (const account of accounts) {
      const row = await this.ledgerRepository.findAccountBaseline(scope, account.id, at);
      const baseline = resolveBaseline(account, row, legacyClose, legacyCountCovers(account, accounts));
      if (!baseline) {
        balances.set(account.id, null);
        continue;
      }
      const { byAccount } = await this.ledgerRepository.periodActivity(scope, baseline.closedAt, at);
      balances.set(account.id, baseline.counted + netOf(byAccount.get(account.id)));
    }
    return balances;
  }
}
