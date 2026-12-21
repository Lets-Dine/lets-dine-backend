import { ExpenseKind, PaymentMethod } from "@prisma/client";
import { IPaginationOptions, PaginatedResponse } from "../../../../common/interfaces";
import { PrismaTransaction } from "../../../../common/prisma";
import {
  IAccountBaseline,
  IAccountFlow,
  IAccountRef,
  ICashClose,
  IExpense,
  IPeriodTotals,
  ISaleLine,
} from "../interfaces/ledger.interface";

export interface IExpenseCreate {
  restaurantId: string;
  branchId: string;
  kind: ExpenseKind;
  amount: number;
  method: PaymentMethod;
  category: string;
  note: string;
  /** When it actually happened, for a late-entered income or expense. Defaults to now. */
  transactionDate?: Date;
  createdBy: string;
  createdByName: string;
  /** Set by a courier settlement posting its rows, so they stay tied to it. */
  deliverySettlementId?: string;
  /** Set when a recurring expense posts its due date, so the row stays tied to it and a date posts once. */
  recurringExpenseId?: string;
  recurringDueOn?: Date;
  accountId?: string | null;
  toAccountId?: string | null;
}

export type ICashCloseCreate = Omit<ICashClose, "id">;

/** One account counted inside a cash-up. */
export interface ICashCloseAccountCreate {
  accountId: string;
  expected: number;
  counted: number;
  variance: number;
}

export interface ILedgerScope {
  restaurantId: string;
  branchId: string;
}

/** What the period's activity came to: the drawer / bank totals, and each account's share of it. */
export interface IPeriodActivity {
  totals: IPeriodTotals;
  byAccount: Map<string, IAccountFlow>;
}

export abstract class LedgerRepository {
  abstract $transaction<T>(fn: (tx: PrismaTransaction) => Promise<T>): Promise<T>;
  /** The latest close at or before `at` — the base a balance on any past date is rolled forward from. */
  abstract findLastCloseAtOrBefore(scope: ILedgerScope, at: Date): Promise<ICashClose | null>;
  abstract findLastClose(scope: ILedgerScope, options?: { tx?: PrismaTransaction }): Promise<ICashClose | null>;
  /** Payments (sales) and expenses created after `since` (exclusive) up to `until` (inclusive). */
  abstract countCloses(scope: ILedgerScope, options?: { tx?: PrismaTransaction }): Promise<number>;
  abstract deleteClose(id: string, options?: { tx?: PrismaTransaction }): Promise<void>;
  abstract findBranchTimezone(branchId: string): Promise<string>;
  abstract findBranchInfo(branchId: string): Promise<{ name: string; timezone: string }>;
  abstract findBranchCreatedAt(branchId: string): Promise<Date>;
  /** The accounts this branch can see: the restaurant's shared ones and its own. Archived accounts are included. */
  abstract findBranchAccounts(scope: ILedgerScope, options?: { tx?: PrismaTransaction }): Promise<IAccountRef[]>;
  /** One account if this branch can see it, otherwise null. */
  abstract findAccount(id: string, scope: ILedgerScope, options?: { tx?: PrismaTransaction }): Promise<IAccountRef | null>;
  /** The account's latest count taken at or before `at` (per-account rows only; the legacy close fields are resolved by the caller). */
  abstract findAccountBaseline(
    scope: ILedgerScope,
    accountId: string,
    at: Date,
    options?: { tx?: PrismaTransaction }
  ): Promise<IAccountBaseline | null>;
  /** Per-account counts recorded on a specific close. */
  abstract findCloseAccountCounts(cashCloseId: string): Promise<{ accountId: string; counted: number }[]>;
  /** Totals and per-account flows for payments and expenses after `since` (exclusive) up to `until` (inclusive). */
  abstract periodActivity(
    scope: ILedgerScope,
    since: Date | null,
    until: Date,
    options?: { tx?: PrismaTransaction }
  ): Promise<IPeriodActivity>;
  /** Every payment after `since` with what it was for, oldest first. */
  abstract fetchSales(scope: ILedgerScope, since: Date | null, until?: Date): Promise<ISaleLine[]>;
  abstract fetchAllExpenses(scope: ILedgerScope, since: Date | null, until?: Date): Promise<IExpense[]>;
  abstract createClose(
    data: ICashCloseCreate,
    options?: { tx?: PrismaTransaction; accounts?: ICashCloseAccountCreate[] }
  ): Promise<ICashClose>;
  abstract fetchCloses(scope: ILedgerScope, options?: IPaginationOptions): Promise<PaginatedResponse<ICashClose>>;
  abstract createExpense(data: IExpenseCreate, options?: { tx?: PrismaTransaction }): Promise<IExpense>;
  abstract fetchExpenses(scope: ILedgerScope, since: Date | null, options?: IPaginationOptions): Promise<PaginatedResponse<IExpense>>;
  abstract findExpense(id: string): Promise<IExpense | null>;
  abstract deleteExpense(id: string): Promise<void>;
}
