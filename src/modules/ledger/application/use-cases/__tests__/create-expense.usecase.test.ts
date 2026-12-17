import { ExpenseKind, MoneyAccountType, PaymentMethod } from "@prisma/client";
import { buildAuthEntity } from "../../../../../common/testing";
import { BadRequestException } from "../../../../../common/exceptions";
import { LedgerRepository } from "../../../domain/repositories/ledger.repository";
import { CreateExpenseUsecase } from "../create-expense.usecase";

const authUser = buildAuthEntity();
const accounts: Record<string, object> = {
  drawer: { id: "drawer", name: "Drawer", type: MoneyAccountType.CASH, isDefault: true, archivedAt: null },
  bank: { id: "bank", name: "Main bank", type: MoneyAccountType.BANK, isDefault: true, archivedAt: null },
  wallet: { id: "wallet", name: "eSewa", type: MoneyAccountType.WALLET, isDefault: false, archivedAt: null },
  closed: { id: "closed", name: "Old bank", type: MoneyAccountType.BANK, isDefault: false, archivedAt: new Date() },
};

function build() {
  const repo = {
    findAccount: jest.fn(async (id: string) => accounts[id] ?? null),
    createExpense: jest.fn(async data => data),
  };
  return { repo, usecase: new CreateExpenseUsecase(repo as unknown as LedgerRepository) };
}

const base = { amount: 1000, category: "rent", note: "", method: PaymentMethod.CASH };

describe("CreateExpenseUsecase", () => {
  it("without an account, keeps the method and leaves the account to the default", async () => {
    const { repo, usecase } = build();
    await usecase.execute({ ...base, kind: ExpenseKind.EXPENSE, method: PaymentMethod.CASH }, authUser);
    expect(repo.createExpense.mock.calls[0][0]).toMatchObject({ accountId: null, toAccountId: null, method: PaymentMethod.CASH });
  });

  it("forwards a backdated transactionDate when provided", async () => {
    const { repo, usecase } = build();
    const past = "2026-12-10T12:00:00.000Z";
    await usecase.execute({ ...base, kind: ExpenseKind.EXPENSE, transactionDate: past }, authUser);
    expect(repo.createExpense.mock.calls[0][0].transactionDate).toEqual(new Date(past));
  });

  it("an off-cash account takes an off-cash method, so the row agrees with the account", async () => {
    const { repo, usecase } = build();
    await usecase.execute({ ...base, kind: ExpenseKind.EXPENSE, method: PaymentMethod.CASH, accountId: "bank" }, authUser);
    expect(repo.createExpense.mock.calls[0][0]).toMatchObject({ accountId: "bank", method: PaymentMethod.CARD });
  });

  it("a deposit from the drawer to a bank account is recorded with both accounts", async () => {
    const { repo, usecase } = build();
    await usecase.execute({ ...base, kind: ExpenseKind.DEPOSIT, accountId: "drawer", toAccountId: "bank" }, authUser);
    expect(repo.createExpense.mock.calls[0][0]).toMatchObject({ accountId: "drawer", toAccountId: "bank", method: PaymentMethod.CASH });
  });

  it("a transfer must name both accounts or neither", async () => {
    const { usecase } = build();
    await expect(usecase.execute({ ...base, kind: ExpenseKind.DEPOSIT, accountId: "drawer" }, authUser)).rejects.toBeInstanceOf(
      BadRequestException
    );
  });

  it("a deposit must leave the drawer; a withdrawal must go back to it", async () => {
    const { usecase } = build();
    await expect(
      usecase.execute({ ...base, kind: ExpenseKind.DEPOSIT, accountId: "bank", toAccountId: "wallet" }, authUser)
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      usecase.execute({ ...base, kind: ExpenseKind.WITHDRAWAL, accountId: "drawer", toAccountId: "bank" }, authUser)
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("a transfer cannot move money between an account and itself", async () => {
    const { usecase } = build();
    await expect(
      usecase.execute({ ...base, kind: ExpenseKind.DEPOSIT, accountId: "drawer", toAccountId: "drawer" }, authUser)
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("a second account is only valid on a deposit or withdrawal", async () => {
    const { usecase } = build();
    await expect(usecase.execute({ ...base, kind: ExpenseKind.EXPENSE, toAccountId: "bank" }, authUser)).rejects.toBeInstanceOf(
      BadRequestException
    );
  });

  it("an archived account can't take new money, and an unknown one is refused", async () => {
    const { usecase } = build();
    await expect(usecase.execute({ ...base, kind: ExpenseKind.EXPENSE, accountId: "closed" }, authUser)).rejects.toBeInstanceOf(
      BadRequestException
    );
    await expect(usecase.execute({ ...base, kind: ExpenseKind.EXPENSE, accountId: "nope" }, authUser)).rejects.toBeInstanceOf(
      BadRequestException
    );
  });
});
