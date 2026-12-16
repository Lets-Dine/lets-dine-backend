import { Injectable } from "@nestjs/common";
import { MoneyAccountType } from "@prisma/client";
import { AuthEntity } from "../../../../common/interfaces";
import { ILedgerSummary } from "../../domain/interfaces/ledger.interface";
import { LedgerRepository } from "../../domain/repositories/ledger.repository";
import { localDay } from "../../domain/utils/local-day.util";
import { EMPTY_TOTALS, expectedBalances } from "../../domain/utils/ledger-balances.util";

/** The open period: opening cash and bank plus everything recorded since the last close. */
@Injectable()
export class GetLedgerSummaryUsecase {
  constructor(private readonly ledgerRepository: LedgerRepository) {}

  async execute(authEntity: AuthEntity): Promise<ILedgerSummary> {
    const scope = { restaurantId: authEntity.restaurantId, branchId: authEntity.branchId };
    let last = await this.ledgerRepository.findLastClose(scope);
    // First time opening the daybook: seed the opening close from each live account's configured openingBalance.
    if (!last) {
      const live = (await this.ledgerRepository.findBranchAccounts(scope)).filter(a => a.archivedAt === null);
      if (live.length > 0) {
        const cashOpening = live.filter(a => a.type === MoneyAccountType.CASH).reduce((s, a) => s + (a.openingBalance ?? 0), 0);
        const bankOpening = live.filter(a => a.type !== MoneyAccountType.CASH).reduce((s, a) => s + (a.openingBalance ?? 0), 0);
        const closedAt = await this.ledgerRepository.findBranchCreatedAt(authEntity.branchId);
        last = await this.ledgerRepository.createClose(
          {
            ...scope,
            closedAt,
            closedBy: authEntity.sub,
            closedByName: authEntity.name,
            opening: 0,
            cashSales: 0,
            cardSales: 0,
            cashIncome: 0,
            cardIncome: 0,
            cashExpenses: 0,
            cardExpenses: 0,
            deposits: 0,
            withdrawals: 0,
            closingExpected: cashOpening,
            closingCounted: cashOpening,
            variance: 0,
            bankOpening: 0,
            bankExpected: bankOpening,
            bankCounted: bankOpening,
            bankVariance: 0,
            note: "Opening balance",
          },
          {
            accounts: live.map(a => ({
              accountId: a.id,
              expected: a.openingBalance ?? 0,
              counted: a.openingBalance ?? 0,
              variance: 0,
            })),
          }
        );
      }
    }
    const periodStart = last?.closedAt ?? null;
    const opening = last?.closingCounted ?? 0;
    const bankOpening = last?.bankCounted ?? 0;
    // Nothing is counted before the opening balances exist — the period has no start to sum from.
    const totals = last ? (await this.ledgerRepository.periodActivity(scope, periodStart, new Date())).totals : EMPTY_TOTALS;
    const closes = last ? await this.ledgerRepository.countCloses(scope) : 0;
    // The first close only sets the opening balances; it is not a day's close and can't be reopened.
    const realClose = closes > 1;
    const timeZone = last ? await this.ledgerRepository.findBranchTimezone(authEntity.branchId) : "";
    const closedToday = realClose && !!last && localDay(last.closedAt, timeZone) === localDay(new Date(), timeZone);
    const expected = expectedBalances(opening, bankOpening, totals);

    return {
      needsOpening: !last,
      periodStart,
      closedToday,
      canReopen: realClose,
      opening,
      bankOpening,
      ...totals,
      closingExpected: expected.cash,
      bankExpected: expected.bank,
    };
  }
}
