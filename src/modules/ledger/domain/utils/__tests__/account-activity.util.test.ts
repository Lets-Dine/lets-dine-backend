import { ExpenseKind, MoneyAccountType, PaymentMethod } from "@prisma/client";
import { accountActivity, legacyCountCovers, netOf, resolveBaseline } from "../account-activity.util";

const drawer = { id: "drawer", name: "Drawer", type: MoneyAccountType.CASH, isDefault: true, archivedAt: null };
const bank = { id: "bank", name: "Main bank", type: MoneyAccountType.BANK, isDefault: true, archivedAt: null };
const wallet = { id: "wallet", name: "eSewa", type: MoneyAccountType.WALLET, isDefault: false, archivedAt: null };
const accounts = [drawer, bank, wallet];

const sale = (method: PaymentMethod, amount: number, accountId: string | null = null) => ({ accountId, method, amount });
const expense = (
  kind: ExpenseKind,
  amount: number,
  over: { accountId?: string | null; toAccountId?: string | null; method?: PaymentMethod } = {}
) => ({
  kind,
  amount,
  method: over.method ?? PaymentMethod.CASH,
  accountId: over.accountId ?? null,
  toAccountId: over.toAccountId ?? null,
});

describe("accountActivity", () => {
  it("reads rows that name no account as the default account for their method, so old rows keep their meaning", () => {
    const { totals, byAccount } = accountActivity(accounts, [sale(PaymentMethod.CASH, 500), sale(PaymentMethod.CARD, 300)], []);

    expect(totals).toMatchObject({ cashSales: 500, cardSales: 300 });
    expect(byAccount.get("drawer")).toMatchObject({ receipts: 500 });
    expect(byAccount.get("bank")).toMatchObject({ receipts: 300 });
  });

  it("puts money on the account it was taken to, and splits the totals by that account's side", () => {
    const { totals, byAccount } = accountActivity(accounts, [sale(PaymentMethod.QR, 200, "wallet")], []);

    expect(totals).toMatchObject({ cashSales: 0, cardSales: 200 });
    expect(byAccount.get("wallet")).toMatchObject({ receipts: 200 });
    expect(byAccount.has("bank")).toBe(false);
  });

  it("a deposit moves money from the drawer to the bank, and is neither income nor spend", () => {
    const { totals, byAccount } = accountActivity(accounts, [], [expense(ExpenseKind.DEPOSIT, 1000)]);

    expect(totals).toMatchObject({ deposits: 1000, cashExpenses: 0, cardExpenses: 0, cashIncome: 0, cardIncome: 0 });
    expect(netOf(byAccount.get("drawer"))).toBe(-1000);
    expect(netOf(byAccount.get("bank"))).toBe(1000);
  });

  it("a withdrawal moves money from the bank back to the drawer", () => {
    const { totals, byAccount } = accountActivity(accounts, [], [expense(ExpenseKind.WITHDRAWAL, 400, { method: PaymentMethod.CASH })]);

    expect(totals.withdrawals).toBe(400);
    expect(netOf(byAccount.get("bank"))).toBe(-400);
    expect(netOf(byAccount.get("drawer"))).toBe(400);
  });

  it("an expense paid from a named wallet leaves the wallet, not the bank, and counts as off-cash", () => {
    const { totals, byAccount } = accountActivity(
      accounts,
      [],
      [expense(ExpenseKind.EXPENSE, 250, { accountId: "wallet", method: PaymentMethod.QR })]
    );

    expect(totals).toMatchObject({ cashExpenses: 0, cardExpenses: 250 });
    expect(netOf(byAccount.get("wallet"))).toBe(-250);
    expect(byAccount.has("bank")).toBe(false);
  });

  it("still totals rows whose side has no default account, just without assigning them to any account", () => {
    const noDefaults = [
      { ...drawer, isDefault: false },
      { ...bank, isDefault: false },
    ];
    const { totals, byAccount } = accountActivity(noDefaults, [sale(PaymentMethod.CARD, 300)], []);

    expect(totals.cardSales).toBe(300);
    expect(byAccount.size).toBe(0);
  });
});

describe("legacyCountCovers", () => {
  it("is true only for the default account that is alone on its side", () => {
    expect(legacyCountCovers(drawer, accounts)).toBe(true);
    expect(legacyCountCovers(bank, accounts)).toBe(false); // the wallet shares the off-cash side
    expect(legacyCountCovers(bank, [drawer, bank])).toBe(true);
    expect(legacyCountCovers(wallet, [drawer, bank, wallet])).toBe(false);
  });
});

describe("resolveBaseline", () => {
  const legacy = { closedAt: new Date("2026-02-01T00:00:00Z"), closingCounted: 9000, bankCounted: 40000 };

  it("uses a per-account count when it is later than the legacy close", () => {
    const row = { counted: 1200, closedAt: new Date("2026-02-05T00:00:00Z") };
    expect(resolveBaseline(drawer, row, legacy, true)).toBe(row);
  });

  it("falls back to the legacy drawer count when it covers the drawer and no per-account row is newer", () => {
    expect(resolveBaseline(drawer, null, legacy, true)).toEqual({ counted: 9000, closedAt: legacy.closedAt });
  });

  it("falls back to the legacy bank count when it covers the bank", () => {
    expect(resolveBaseline(bank, null, legacy, true)).toEqual({ counted: 40000, closedAt: legacy.closedAt });
  });

  it("does not use the legacy count when it covers more than this account", () => {
    expect(resolveBaseline(bank, null, legacy, false)).toBeNull();
  });

  it("never uses the legacy count for a non-default account, which has never been counted", () => {
    expect(resolveBaseline(wallet, null, legacy, false)).toBeNull();
  });
});
