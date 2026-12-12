import { Injectable } from "@nestjs/common";
import { BadRequestException, ConflictException } from "../../../../common/exceptions";
import { AuthEntity } from "../../../../common/interfaces";
import { PrismaTransaction } from "../../../../common/prisma";
import { LEDGER_ERROR_MESSAGES } from "../../domain/constants";
import { ICashClose } from "../../domain/interfaces/ledger.interface";
import { ICashCloseAccountCreate, ILedgerScope, LedgerRepository } from "../../domain/repositories/ledger.repository";
import { localDay } from "../../domain/utils/local-day.util";
import { legacyCountCovers, netOf, resolveBaseline } from "../../domain/utils/account-activity.util";
import { EMPTY_TOTALS, expectedBalances } from "../../domain/utils/ledger-balances.util";
import { CloseLedgerInput } from "../../interfaces/http/validations/close-ledger.validation";

/**
 * Ends the open period: freezes its totals against the counted cash. The first close of a branch
 * has no period behind it — it only records the opening drawer and bank balances, so sales made before the books
 * were started never count against the drawer.
 *
 * Any account named in `accounts` is counted too: its expected balance is its last counted balance rolled forward by
 * the movements since, and the difference is its variance. An account not named keeps showing movements only.
 */
@Injectable()
export class CloseLedgerUsecase {
  constructor(private readonly ledgerRepository: LedgerRepository) {}

  async execute(dto: CloseLedgerInput, authEntity: AuthEntity): Promise<ICashClose> {
    const scope = { restaurantId: authEntity.restaurantId, branchId: authEntity.branchId };
    const closedBy = { closedBy: authEntity.sub, closedByName: authEntity.name };

    // ponytail: two managers closing at the same instant could both build on one previous close; add a per-branch lock if that happens.
    return this.ledgerRepository.$transaction(async tx => {
      const last = await this.ledgerRepository.findLastClose(scope, { tx });
      const closedAt = new Date();
      if (last && (await this.ledgerRepository.countCloses(scope, { tx })) > 1) {
        const timeZone = await this.ledgerRepository.findBranchTimezone(authEntity.branchId);
        if (localDay(last.closedAt, timeZone) === localDay(closedAt, timeZone))
          throw new ConflictException(LEDGER_ERROR_MESSAGES.ALREADY_CLOSED_TODAY);
      }
      const totals = last ? (await this.ledgerRepository.periodActivity(scope, last.closedAt, closedAt, { tx })).totals : EMPTY_TOTALS;
      const opening = last?.closingCounted ?? dto.closingCounted;
      const bankOpening = last?.bankCounted ?? dto.bankCounted;
      const expected = expectedBalances(opening, bankOpening, totals);
      const accounts = await this.countAccounts(dto.accounts, scope, last, closedAt, tx);

      return this.ledgerRepository.createClose(
        {
          ...scope,
          ...totals,
          ...closedBy,
          opening,
          bankOpening,
          closingExpected: expected.cash,
          closingCounted: dto.closingCounted,
          variance: dto.closingCounted - expected.cash,
          bankExpected: expected.bank,
          bankCounted: dto.bankCounted,
          bankVariance: dto.bankCounted - expected.bank,
          note: dto.note,
          closedAt,
        },
        { tx, accounts }
      );
    });
  }

  /** Expected and variance for each counted account. An account never counted before takes its count as its opening, so its variance is zero. */
  private async countAccounts(
    counts: CloseLedgerInput["accounts"],
    scope: ILedgerScope,
    last: ICashClose | null,
    closedAt: Date,
    tx: PrismaTransaction
  ): Promise<ICashCloseAccountCreate[]> {
    const rows: ICashCloseAccountCreate[] = [];
    if (counts.length === 0) return rows;
    const accounts = await this.ledgerRepository.findBranchAccounts(scope, { tx });
    for (const { accountId, counted } of counts) {
      const account = accounts.find(a => a.id === accountId);
      if (!account || account.archivedAt) throw new BadRequestException(LEDGER_ERROR_MESSAGES.ACCOUNT_NOT_COUNTABLE);
      const row = await this.ledgerRepository.findAccountBaseline(scope, accountId, closedAt, { tx });
      const baseline = resolveBaseline(account, row, last, legacyCountCovers(account, accounts));
      const expected = baseline
        ? baseline.counted + netOf((await this.ledgerRepository.periodActivity(scope, baseline.closedAt, closedAt, { tx })).byAccount.get(accountId))
        : counted;
      rows.push({ accountId, expected, counted, variance: counted - expected });
    }
    return rows;
  }
}
