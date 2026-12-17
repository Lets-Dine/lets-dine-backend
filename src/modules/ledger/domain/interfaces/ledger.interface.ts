import { ExpenseKind, MoneyAccountType, PaymentMethod } from "@prisma/client";

export interface IExpense {
  id: string;
  kind: ExpenseKind;
  restaurantId: string;
  branchId: string;
  amount: number;
  method: PaymentMethod;
  category: string;
  note: string;
  createdAt: Date;
  transactionDate: Date;
  createdBy: string | null;
  createdByName: string | null;
  /** Set when a courier settlement posted this row; the cash book cannot delete it. */
  deliverySettlementId: string | null;
  supplierPaymentId: string | null;
  paymentRefundId: string | null;
  /** Set when a recurring expense posted this row; its schedule owns it, so the cash book cannot delete it. */
  recurringExpenseId: string | null;
  /** The account the money left or arrived in; null on rows written before accounts existed. */
  accountId: string | null;
  /** DEPOSIT / WITHDRAWAL only: the account the money arrived in. */
  toAccountId: string | null;
}

/** A money account as the books see it: enough to tell which side of the drawer it sits on and which one is the default. */
export interface IAccountRef {
  id: string;
  name: string;
  type: MoneyAccountType;
  isDefault: boolean;
  openingBalance?: number;
  archivedAt: Date | null;
}

/** An account's last counted balance, and when it was counted. */
export interface IAccountBaseline {
  counted: number;
  closedAt: Date;
}

/** What one account took in and paid out over a period, by how the money moved. Minor units. */
export interface IAccountFlow {
  /** Sales collected into it, and non-sale income. */
  receipts: number;
  /** Expenses and refunds paid out of it. */
  payments: number;
  transfersIn: number;
  transfersOut: number;
}

export interface ICashCloseAccountSummary {
  accountId: string;
  name: string;
  type: MoneyAccountType;
  expected: number;
  counted: number;
  variance: number;
}

export interface ICashClose {
  id: string;
  restaurantId: string;
  branchId: string;
  opening: number;
  cashSales: number;
  cardSales: number;
  cashExpenses: number;
  cardExpenses: number;
  cashIncome: number;
  cardIncome: number;
  deposits: number;
  withdrawals: number;
  bankOpening: number;
  bankExpected: number;
  bankCounted: number;
  bankVariance: number;
  closingExpected: number;
  closingCounted: number;
  variance: number;
  note: string;
  closedAt: Date;
  closedBy: string | null;
  closedByName: string | null;
  accounts?: ICashCloseAccountSummary[];
}

/** Sales and expenses of one period, split by how the money moved. Minor units. */
export interface IPeriodTotals {
  cashSales: number;
  cardSales: number;
  cashExpenses: number;
  cardExpenses: number;
  /** Money in that is not a sale. */
  cashIncome: number;
  cardIncome: number;
  /** Cash moved into the bank, and bank money moved into the drawer. */
  deposits: number;
  withdrawals: number;
}

/** The open period: what the drawer should hold right now, given everything recorded since the last close. */
export interface ILedgerSummary extends IPeriodTotals {
  /** True until the branch has recorded its opening float — the first close sets it. */
  needsOpening: boolean;
  periodStart: Date | null;
  /** A real close (not the opening setup) already happened today in the branch's timezone — closing again is refused. */
  closedToday: boolean;
  /** The latest close is a real one, so it can be taken back; the opening setup never can. */
  canReopen: boolean;
  opening: number;
  closingExpected: number;
  /** Off-cash balance at the start of the period, and what it should hold now. */
  bankOpening: number;
  bankExpected: number;
}

/** One line of the open period's tape, oldest first. */
export interface ILedgerEntry {
  id: string;
  kind: "opening" | "sale" | "income" | "expense" | "transfer" | "refund";
  at: Date;
  amount: number;
  method: PaymentMethod;
  /** How the line moved each balance — the tape reads its running drawer and bank from these. */
  cashDelta: number;
  bankDelta: number;
  /** What it was: the dishes sold, the expense category, or "Day opened". */
  label: string;
  /** Where or why: the table, delivery, the expense note and who entered it. */
  detail: string;
  /** Posted by a delivery settlement: it can only change there, so the tape offers no Remove. */
  locked?: boolean;
  /** The business record this line came from, classified by the link it carries — never by its description. */
  sourceType: "PAYMENT" | "EXPENSE" | "INCOME" | "SUPPLIER_PAYMENT" | "REFUND" | "DELIVERY_SETTLEMENT" | "TRANSFER" | "CLOSE";
  /** The sale for a collection or refund, the supplier payment, the settlement, or the expense row itself. */
  sourceId: string | null;
  /** Receipt / wallet reference on a collection, if one was given. */
  reference: string;
  /** How this line moved each configured account, keyed by accountId. */
  accountDeltas?: Record<string, number>;
  /** The configured account name for this line (or absent on opening/transfers). */
  accountName?: string;
}

/** A settled payment reduced to what the tape shows. */
export interface ISaleLine {
  id: string;
  /** The sale this collection was taken against. */
  paymentId: string;
  reference: string;
  createdAt: Date;
  total: number;
  method: PaymentMethod;
  accountId: string | null;
  /** Null for a delivery order. */
  tableName: string | null;
  items: { dishNameSnapshot: string; quantity: number }[];
}

/** The cash and bank balances over a window, with the entries that explain every movement. */
export interface ICashBook {
  from: Date;
  to: Date;
  opening: { cash: number; bank: number };
  receipts: { cash: number; bank: number };
  payments: { cash: number; bank: number };
  transfers: { cashToBank: number; bankToCash: number };
  /** What a cash-up inside the window counted beyond what the books expected (variance, or an opening float being set). Zero when none fell inside. */
  adjustment: { cash: number; bank: number };
  closing: { cash: number; bank: number };
  /** Every account of the branch, with its own balance. `opening`/`closing` are null until the account has been counted. */
  accounts: ICashBookAccount[];
  entries: ILedgerEntry[];
}

/** One account's part of the cash book over the window. */
export interface ICashBookAccount {
  accountId: string;
  name: string;
  type: MoneyAccountType;
  isDefault: boolean;
  archived: boolean;
  /** Null until the account has been counted: until then only its movements are known. */
  opening: number | null;
  receipts: number;
  payments: number;
  transfersIn: number;
  transfersOut: number;
  /** What a cash-up inside the window counted beyond what the movements explain. Null while uncounted. */
  adjustment: number | null;
  closing: number | null;
}
