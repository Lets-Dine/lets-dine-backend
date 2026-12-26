import { buildAuthEntity } from "../../../../../common/testing";
import { GetCashBookUsecase } from "../get-cash-book.usecase";

const authUser = buildAuthEntity();
const from = new Date("2026-01-10T00:00:00Z");
const to = new Date("2026-01-11T00:00:00Z");
const totals = (over: object = {}) => ({
  cashSales: 0,
  cardSales: 0,
  cashExpenses: 0,
  cardExpenses: 0,
  cashIncome: 0,
  cardIncome: 0,
  deposits: 0,
  withdrawals: 0,
  ...over,
});
const activity = (over: object = {}, byAccount = new Map()) => ({ totals: totals(over), byAccount });

function build(periods: { sinceBase?: object; window?: object }) {
  const ledgerRepository = {
    findLastCloseAtOrBefore: jest
      .fn()
      .mockResolvedValue({ closedAt: new Date("2026-01-01T00:00:00Z"), closingCounted: 10000, bankCounted: 50000 }),
    periodActivity: jest.fn().mockResolvedValueOnce(activity(periods.sinceBase)).mockResolvedValueOnce(activity(periods.window)),
    findBranchAccounts: jest.fn().mockResolvedValue([]),
  };
  const entries = { execute: jest.fn().mockResolvedValue([]) };
  return new GetCashBookUsecase(ledgerRepository as any, entries as any);
}

describe("GetCashBookUsecase", () => {
  it("rolls the opening forward from the last cash-up and reconciles to the closing balance", async () => {
    const book = await build({
      sinceBase: { cashSales: 2000, cashExpenses: 500 },
      window: { cashSales: 3000, cashExpenses: 1000, cardSales: 2000 },
    }).execute(authUser, { from, to });
    expect(book.opening).toEqual({ cash: 11500, bank: 50000 });
    expect(book.receipts).toEqual({ cash: 3000, bank: 2000 });
    expect(book.payments).toEqual({ cash: 1000, bank: 0 });
    expect(book.closing).toEqual({ cash: 13500, bank: 52000 });
  });

  it("workflow 6: a Rs 5,000 transfer moves cash to bank without changing the total", async () => {
    const book = await build({ window: { deposits: 5000 } }).execute(authUser, { from, to });
    expect(book.closing).toEqual({ cash: 5000, bank: 55000 });
    expect(book.closing.cash + book.closing.bank).toBe(book.opening.cash + book.opening.bank);
    expect(book.transfers).toEqual({ cashToBank: 5000, bankToCash: 0 });
  });

  it("workflows 2 & 3: an unpaid sale or credit purchase is not in the period totals, so cash and bank do not move", async () => {
    const book = await build({ window: {} }).execute(authUser, { from, to });
    expect(book.closing).toEqual(book.opening);
  });

  it("workflow 4: a Rs 4,000 supplier payment from the bank is a Rs 4,000 bank outflow only", async () => {
    const book = await build({ window: { cardExpenses: 4000 } }).execute(authUser, { from, to });
    expect(book.payments).toEqual({ cash: 0, bank: 4000 });
    expect(book.closing).toEqual({ cash: 10000, bank: 46000 });
  });

  it("opens at zero before any cash-up exists", async () => {
    const ledgerRepository = {
      findLastCloseAtOrBefore: jest.fn().mockResolvedValue(null),
      periodActivity: jest.fn().mockResolvedValue(activity({ cashSales: 700 })),
      findBranchAccounts: jest.fn().mockResolvedValue([]),
    };
    const book = await new GetCashBookUsecase(ledgerRepository as any, { execute: jest.fn().mockResolvedValue([]) } as any).execute(
      authUser,
      { from, to }
    );
    expect(book.opening).toEqual({ cash: 0, bank: 0 });
  });

  it("when a cash-up falls inside the window, closes on the counted figure and shows the gap as an adjustment", async () => {
    const closeInside = { closedAt: new Date("2026-01-10T12:00:00Z"), closingCounted: 9500, bankCounted: 50000 };
    const ledgerRepository = {
      findLastCloseAtOrBefore: jest
        .fn()
        .mockResolvedValueOnce({ closedAt: new Date("2026-01-01T00:00:00Z"), closingCounted: 10000, bankCounted: 50000 })
        .mockResolvedValueOnce(closeInside),
      periodActivity: jest
        .fn()
        .mockResolvedValueOnce(activity())
        .mockResolvedValueOnce(activity({ cashSales: 1000 }))
        .mockResolvedValueOnce(activity({ cashSales: 200 })),
      findBranchAccounts: jest.fn().mockResolvedValue([]),
    };
    const book = await new GetCashBookUsecase(ledgerRepository as any, { execute: jest.fn().mockResolvedValue([]) } as any).execute(
      authUser,
      { from, to }
    );
    expect(book.closing.cash).toBe(9700); // counted 9,500 + 200 sold after the cash-up
    expect(book.adjustment.cash).toBe(9700 - 11000); // expected 11,000: the drawer was Rs 15 short, plus the 200 taken after
  });

  describe("per account", () => {
    const iso = (d: string) => new Date(d).toISOString();
    const t1 = iso("2026-01-01T00:00:00Z");
    const tFrom = iso("2026-01-10T00:00:00Z");
    const tCount = iso("2026-01-10T12:00:00Z");
    const tTo = iso("2026-01-11T00:00:00Z");
    const flow = (over: object = {}) => ({ receipts: 0, payments: 0, transfersIn: 0, transfersOut: 0, ...over });
    const accounts = [
      { id: "drawer", name: "Drawer", type: "CASH", isDefault: true, archivedAt: null },
      { id: "bank", name: "Main bank", type: "BANK", isDefault: true, archivedAt: null },
      { id: "wallet", name: "eSewa", type: "WALLET", isDefault: false, archivedAt: null },
    ];
    // Activity keyed by "since|until", so each balance is worked out from the windows it actually spans.
    const windows = new Map<string, ReturnType<typeof activity>>([
      [`${t1}|${tFrom}`, activity({}, new Map([["drawer", flow({ receipts: 1000 })]]))],
      [
        `${tFrom}|${tTo}`,
        activity(
          { cashSales: 3000, cashExpenses: 1000, cardSales: 2000 },
          new Map([
            ["drawer", flow({ receipts: 3000, payments: 1000 })],
            ["bank", flow({ receipts: 2000 })],
            ["wallet", flow({ receipts: 700 })],
          ])
        ),
      ],
      [
        `${t1}|${tTo}`,
        activity(
          {},
          new Map([
            ["drawer", flow({ receipts: 4000, payments: 1000 })],
            ["bank", flow({ receipts: 2000 })],
            ["wallet", flow({ receipts: 700 })],
          ])
        ),
      ],
      [`${tCount}|${tTo}`, activity({}, new Map())],
    ]);

    function buildPerAccount(walletCount: { counted: number; closedAt: Date } | null, branchAccounts = accounts) {
      const ledgerRepository = {
        findLastCloseAtOrBefore: jest
          .fn()
          .mockResolvedValue({ closedAt: new Date("2026-01-01T00:00:00Z"), closingCounted: 10000, bankCounted: 50000 }),
        periodActivity: jest.fn(async (_scope: unknown, since: Date, until: Date) => {
          return windows.get(`${since.toISOString()}|${until.toISOString()}`) ?? activity();
        }),
        findBranchAccounts: jest.fn().mockResolvedValue(branchAccounts),
        findAccountBaseline: jest.fn(async (_scope: unknown, accountId: string, at: Date) =>
          accountId === "wallet" && walletCount && at >= walletCount.closedAt ? walletCount : null
        ),
      };
      return new GetCashBookUsecase(ledgerRepository as any, { execute: jest.fn().mockResolvedValue([]) } as any);
    }

    it("the drawer shows its opening, movements and closing from the last count", async () => {
      const book = await buildPerAccount(null).execute(authUser, { from, to });
      const drawer = book.accounts.find(a => a.accountId === "drawer");
      // Counted 10,000 at the last close, +1,000 before the window, so opens at 11,000; closes at 13,000.
      expect(drawer).toMatchObject({ opening: 11000, closing: 13000, receipts: 3000, payments: 1000, adjustment: 0 });
    });

    it("with the bank the only off-cash account, the old bank count stands for it", async () => {
      const book = await buildPerAccount(
        null,
        accounts.filter(a => a.id !== "wallet")
      ).execute(authUser, { from, to });
      const bank = book.accounts.find(a => a.accountId === "bank");
      // Counted 50,000 at the last close; closes at 52,000.
      expect(bank).toMatchObject({ opening: 50000, closing: 52000, receipts: 2000, adjustment: 0 });
    });

    it("with a wallet beside the bank, the old bank count covers both, so the bank shows movements until it is counted", async () => {
      const book = await buildPerAccount(null).execute(authUser, { from, to });
      const bank = book.accounts.find(a => a.accountId === "bank");
      expect(bank).toMatchObject({ opening: null, closing: null, adjustment: null, receipts: 2000 });
    });

    it("an account never counted shows its movements only, with no balance", async () => {
      const book = await buildPerAccount(null).execute(authUser, { from, to });
      const wallet = book.accounts.find(a => a.accountId === "wallet");
      expect(wallet).toMatchObject({ opening: null, closing: null, adjustment: null, receipts: 700, isDefault: false });
    });

    it("an account counted inside the window closes on its count, and the next window starts from it", async () => {
      const book = await buildPerAccount({ counted: 800, closedAt: new Date(tCount) }).execute(authUser, { from, to });
      const wallet = book.accounts.find(a => a.accountId === "wallet");
      // Not counted at `from`, so no opening; counted at 12:00 on the 10th at 800, with nothing moving after it.
      expect(wallet).toMatchObject({ opening: null, closing: 800, receipts: 700, adjustment: null });
    });
  });
});
