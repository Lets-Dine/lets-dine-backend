import { ExpenseKind, MoneyAccountType, PaymentMethod } from "@prisma/client";
import { IAccountBaseline, IAccountFlow, IAccountRef, ICashClose, IPeriodTotals } from "../interfaces/ledger.interface";
import { EMPTY_TOTALS } from "./ledger-balances.util";

/** A collection row: money into the account it was taken to. */
export interface ITenderFlow {
  accountId: string | null;
  method: PaymentMethod;
  amount: number;
}

/** An expense row (or transfer). `accountId` is where the money left (or arrived, for INCOME); `toAccountId` is the transfer's other side. */
export interface IExpenseFlow {
  accountId: string | null;
  toAccountId: string | null;
  method: PaymentMethod;
  kind: ExpenseKind;
  amount: number;
}

export const EMPTY_ACCOUNT_FLOW: IAccountFlow = { receipts: 0, payments: 0, transfersIn: 0, transfersOut: 0 };

/** How much an account gained (+) or lost (−) over a period. */
export function netOf(flow: IAccountFlow | undefined): number {
  if (!flow) return 0;
  return flow.receipts - flow.payments + flow.transfersIn - flow.transfersOut;
}

/**
 * Spreads a period's activity over the accounts it touched. A row that names no account (written before accounts existed, or by a
 * flow that does not pick one) lands on the branch's default account for its side: the default CASH account for drawer money, the
 * default BANK account for anything off-cash. The totals are split by the side of the account the money actually reached, so they
 * always agree with the per-account figures; a row whose side has no default still counts in the totals, just not in any account.
 */
export function accountActivity(
  accounts: IAccountRef[],
  tenders: ITenderFlow[],
  expenses: IExpenseFlow[]
): { totals: IPeriodTotals; byAccount: Map<string, IAccountFlow> } {
  const byId = new Map(accounts.map(a => [a.id, a]));
  const defaultCash = accounts.find(a => a.isDefault && a.type === MoneyAccountType.CASH)?.id ?? null;
  const defaultBank = accounts.find(a => a.isDefault && a.type === MoneyAccountType.BANK)?.id ?? null;
  const totals: IPeriodTotals = { ...EMPTY_TOTALS };
  const byAccount = new Map<string, IAccountFlow>();

  const flowOf = (id: string): IAccountFlow => {
    let flow = byAccount.get(id);
    if (!flow) {
      flow = { ...EMPTY_ACCOUNT_FLOW };
      byAccount.set(id, flow);
    }
    return flow;
  };
  const locate = (accountId: string | null, fallback: "cash" | "bank"): { id: string | null; cash: boolean } => {
    const named = accountId ? byId.get(accountId) : undefined;
    if (named) return { id: named.id, cash: named.type === MoneyAccountType.CASH };
    return fallback === "cash" ? { id: defaultCash, cash: true } : { id: defaultBank, cash: false };
  };
  const sideOf = (method: PaymentMethod): "cash" | "bank" => (method === PaymentMethod.CASH ? "cash" : "bank");

  for (const t of tenders) {
    const at = locate(t.accountId, sideOf(t.method));
    if (at.cash) totals.cashSales += t.amount;
    else totals.cardSales += t.amount;
    if (at.id) flowOf(at.id).receipts += t.amount;
  }

  for (const e of expenses) {
    switch (e.kind) {
      case ExpenseKind.EXPENSE: {
        const at = locate(e.accountId, sideOf(e.method));
        if (at.cash) totals.cashExpenses += e.amount;
        else totals.cardExpenses += e.amount;
        if (at.id) flowOf(at.id).payments += e.amount;
        break;
      }
      case ExpenseKind.INCOME: {
        const at = locate(e.accountId, sideOf(e.method));
        if (at.cash) totals.cashIncome += e.amount;
        else totals.cardIncome += e.amount;
        if (at.id) flowOf(at.id).receipts += e.amount;
        break;
      }
      case ExpenseKind.DEPOSIT:
      case ExpenseKind.WITHDRAWAL: {
        // Any account to any other. The kind only names the default sides for a row with no accounts; the sides that count are the accounts'.
        const dep = e.kind === ExpenseKind.DEPOSIT;
        const from = locate(e.accountId, dep ? "cash" : "bank");
        const to = locate(e.toAccountId, dep ? "bank" : "cash");
        // Only a move across the drawer edge shifts the drawer; cash→cash or bank→bank stays inside its side.
        if (from.cash && !to.cash) totals.deposits += e.amount;
        else if (!from.cash && to.cash) totals.withdrawals += e.amount;
        if (from.id) flowOf(from.id).transfersOut += e.amount;
        if (to.id) flowOf(to.id).transfersIn += e.amount;
        break;
      }
    }
  }
  return { totals, byAccount };
}

/**
 * Whether the legacy drawer / bank counts (`closingCounted`, `bankCounted`) describe this account. They counted the whole side:
 * all drawer money, or all off-cash money. So they only stand for an account that is the default and the only one on its side.
 */
export function legacyCountCovers(account: IAccountRef, accounts: IAccountRef[]): boolean {
  const onSide = (a: IAccountRef) => (a.type === MoneyAccountType.CASH ? "cash" : "off-cash");
  return account.isDefault && accounts.filter(a => onSide(a) === onSide(account)).length === 1;
}

/**
 * The balance an account is rolled forward from: its latest count at or before a date. A count is either a per-account row, or
 * the legacy `closingCounted` / `bankCounted` of an older close when `legacyCovers` says those counted this account. Whichever is later
 * wins. An account never counted has no baseline, so it shows movements only.
 */
export function resolveBaseline(
  account: IAccountRef,
  row: IAccountBaseline | null,
  legacyClose: Pick<ICashClose, "closedAt" | "closingCounted" | "bankCounted"> | null,
  legacyCovers: boolean
): IAccountBaseline | null {
  const legacyCounted =
    legacyCovers && legacyClose
      ? account.type === MoneyAccountType.CASH
        ? legacyClose.closingCounted
        : account.type === MoneyAccountType.BANK
          ? legacyClose.bankCounted
          : null
      : null;
  if (legacyCounted !== null && legacyClose && (!row || legacyClose.closedAt > row.closedAt)) {
    return { counted: legacyCounted, closedAt: legacyClose.closedAt };
  }
  return row;
}
