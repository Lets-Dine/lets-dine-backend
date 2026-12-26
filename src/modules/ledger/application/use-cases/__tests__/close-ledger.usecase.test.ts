import { buildAuthEntity } from "../../../../../common/testing";
import { BadRequestException, ConflictException } from "../../../../../common/exceptions";
import { LedgerRepository } from "../../../domain/repositories/ledger.repository";
import { CloseSummaryMailer } from "../../close-summary-mailer.service";
import { CloseLedgerUsecase } from "../close-ledger.usecase";

const authUser = buildAuthEntity();
const totals = {
  cashSales: 5000,
  cardSales: 2000,
  cashExpenses: 1200,
  cardExpenses: 300,
  cashIncome: 500,
  cardIncome: 0,
  deposits: 3000,
  withdrawals: 0,
};
const WALLET_ID = "11111111-1111-4111-8111-111111111111";
const walletFlow = { receipts: 500, payments: 100, transfersIn: 0, transfersOut: 0 };

function build(
  last: { closedAt: Date; closingCounted: number; bankCounted: number } | null,
  closes = 2,
  extra: { accounts?: object[]; baseline?: object | null; flows?: Map<string, object> } = {}
) {
  const repo = {
    $transaction: jest.fn(fn => fn({})),
    findLastClose: jest.fn().mockResolvedValue(last),
    countCloses: jest.fn().mockResolvedValue(closes),
    findBranchTimezone: jest.fn().mockResolvedValue("Asia/Kathmandu"),
    periodActivity: jest.fn().mockResolvedValue({ totals, byAccount: extra.flows ?? new Map([[WALLET_ID, walletFlow]]) }),
    findBranchAccounts: jest.fn().mockResolvedValue(extra.accounts ?? []),
    findAccountBaseline: jest.fn().mockResolvedValue(extra.baseline ?? null),
    createClose: jest.fn(async (data, _options) => data),
  };
  const mailer = { send: jest.fn() };
  return { repo, mailer, usecase: new CloseLedgerUsecase(repo as unknown as LedgerRepository, mailer as unknown as CloseSummaryMailer) };
}

const wallet = { id: WALLET_ID, name: "eSewa", type: "WALLET", isDefault: false, archivedAt: null };

describe("CloseLedgerUsecase", () => {
  it("opens the period with the previous counted cash and records the drawer variance", async () => {
    const { usecase } = build({ closedAt: new Date("2026-10-05T18:00:00Z"), closingCounted: 10000, bankCounted: 20000 });

    const close = await usecase.execute({ closingCounted: 11300, bankCounted: 24700, accounts: [], note: "" }, authUser);

    expect(close).toMatchObject({
      opening: 10000,
      ...totals,
      closingExpected: 11300,
      closingCounted: 11300,
      variance: 0,
      bankOpening: 20000,
      bankExpected: 24700,
      bankVariance: 0,
    });
  });

  it("treats a branch's first close as its opening float, ignoring earlier payments", async () => {
    const { repo, usecase } = build(null);

    const close = await usecase.execute({ closingCounted: 5000, bankCounted: 8000, accounts: [], note: "" }, authUser);

    expect(repo.periodActivity).not.toHaveBeenCalled();
    expect(close).toMatchObject({ opening: 5000, bankOpening: 8000, cashSales: 0, closingExpected: 5000, bankExpected: 8000, variance: 0 });
  });

  it("refuses a second close on the same day in the branch's timezone", async () => {
    const { usecase } = build({ closedAt: new Date(), closingCounted: 10000, bankCounted: 20000 });

    await expect(usecase.execute({ closingCounted: 1, bankCounted: 1, accounts: [], note: "" }, authUser)).rejects.toBeInstanceOf(
      ConflictException
    );
  });

  it("lets the first real close follow the opening setup on the same day", async () => {
    const { usecase } = build({ closedAt: new Date(), closingCounted: 10000, bankCounted: 20000 }, 1);

    await expect(usecase.execute({ closingCounted: 10000, bankCounted: 20000, accounts: [], note: "" }, authUser)).resolves.toMatchObject({
      opening: 10000,
    });
  });

  it("counts an account against its last count plus the movements since, and records the variance", async () => {
    const { repo, usecase } = build({ closedAt: new Date("2026-10-05T18:00:00Z"), closingCounted: 10000, bankCounted: 20000 }, 2, {
      accounts: [wallet],
      baseline: { counted: 2000, closedAt: new Date("2026-10-01T00:00:00Z") },
    });

    await usecase.execute(
      { closingCounted: 11300, bankCounted: 24700, accounts: [{ accountId: wallet.id, counted: 2300 }], note: "" },
      authUser
    );

    // 2,000 counted, +500 received, −100 paid = 2,400 expected; 2,300 counted is 100 short.
    const rows = repo.createClose.mock.calls[0][1]?.accounts;
    expect(rows).toEqual([{ accountId: wallet.id, expected: 2400, counted: 2300, variance: -100 }]);
  });

  it("takes an account's first count as its opening, so its variance is zero", async () => {
    const { repo, usecase } = build({ closedAt: new Date("2026-10-05T18:00:00Z"), closingCounted: 10000, bankCounted: 20000 }, 2, {
      accounts: [wallet],
      baseline: null,
    });

    await usecase.execute(
      { closingCounted: 11300, bankCounted: 24700, accounts: [{ accountId: wallet.id, counted: 1500 }], note: "" },
      authUser
    );

    expect(repo.createClose.mock.calls[0][1]?.accounts).toEqual([{ accountId: wallet.id, expected: 1500, counted: 1500, variance: 0 }]);
  });

  it("counts a live account left out of a per-account cash-up as 0, and skips archived ones", async () => {
    const drawer = { id: "22222222-2222-4222-8222-222222222222", name: "Drawer", type: "CASH", isDefault: true, archivedAt: null };
    const old = {
      id: "33333333-3333-4333-8333-333333333333",
      name: "Old",
      type: "BANK",
      isDefault: false,
      archivedAt: new Date("2026-09-01T00:00:00Z"),
    };
    const { repo, usecase } = build({ closedAt: new Date("2026-10-05T18:00:00Z"), closingCounted: 10000, bankCounted: 20000 }, 2, {
      accounts: [drawer, wallet, old],
      baseline: null,
    });

    await usecase.execute(
      { closingCounted: 10000, bankCounted: 0, accounts: [{ accountId: drawer.id, counted: 10000 }], note: "" },
      authUser
    );

    // The default drawer rolls forward from the last close's drawer count; the wallet, left blank, is counted as 0.
    expect(repo.createClose.mock.calls[0][1]?.accounts).toEqual([
      { accountId: drawer.id, expected: 10000, counted: 10000, variance: 0 },
      { accountId: wallet.id, expected: 0, counted: 0, variance: 0 },
    ]);
  });

  it("refuses to count an archived or unknown account", async () => {
    const archived = { ...wallet, archivedAt: new Date("2026-09-01T00:00:00Z") };
    const { usecase } = build({ closedAt: new Date("2026-10-05T18:00:00Z"), closingCounted: 10000, bankCounted: 20000 }, 2, {
      accounts: [archived],
    });

    await expect(
      usecase.execute({ closingCounted: 11300, bankCounted: 24700, accounts: [{ accountId: wallet.id, counted: 1 }], note: "" }, authUser)
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("hands a later close to the owner mailer, but not a branch's first", async () => {
    const later = build({ closedAt: new Date("2026-10-05T18:00:00Z"), closingCounted: 10000, bankCounted: 20000 });
    await later.usecase.execute({ closingCounted: 11300, bankCounted: 24700, accounts: [], note: "" }, authUser);
    expect(later.mailer.send).toHaveBeenCalledTimes(1);

    const first = build(null);
    await first.usecase.execute({ closingCounted: 100, bankCounted: 100, accounts: [], note: "" }, authUser);
    expect(first.mailer.send).not.toHaveBeenCalled();
  });
});
