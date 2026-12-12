import { ConflictException, NotFoundException } from "../../../../common/exceptions";
import { DeleteMoneyAccountUsecase } from "../use-cases/delete-money-account.usecase";
import { DeletePaymentMethodUsecase } from "../use-cases/delete-payment-method.usecase";

const authEntity = { restaurantId: "rest-1", branchId: "branch-1", sub: "user-1", name: "Tester" } as any;

function repo(overrides: Record<string, unknown> = {}) {
  return {
    $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn({})),
    findAccount: jest.fn(async () => ({ id: "acct", name: "Drawer", isDefault: false })),
    countAllMethodsUsing: jest.fn(async () => 0),
    countPaymentsIntoAccount: jest.fn(async () => 0),
    deleteAccount: jest.fn(async () => undefined),
    findMethod: jest.fn(async () => ({ id: "method", name: "Cash" })),
    snapshotMethodName: jest.fn(async () => undefined),
    countUnsettledDeliveriesWithMethod: jest.fn(async () => 0),
    deleteMethod: jest.fn(async () => undefined),
    ...overrides,
  };
}
const audit = () => ({ record: jest.fn(async () => undefined) });

describe("DeleteMoneyAccountUsecase", () => {
  it("deletes an account nothing points at and that never moved money", async () => {
    const r = repo();
    await new DeleteMoneyAccountUsecase(r as any, audit() as any).execute("acct", authEntity);
    expect(r.deleteAccount).toHaveBeenCalledWith("acct", expect.anything());
  });

  it("refuses the default account", async () => {
    const r = repo({ findAccount: jest.fn(async () => ({ id: "acct", name: "Drawer", isDefault: true })) });
    await expect(new DeleteMoneyAccountUsecase(r as any, audit() as any).execute("acct", authEntity)).rejects.toThrow(ConflictException);
    expect(r.deleteAccount).not.toHaveBeenCalled();
  });

  it("refuses while a method still pays into it, archived or not", async () => {
    const r = repo({ countAllMethodsUsing: jest.fn(async () => 1) });
    await expect(new DeleteMoneyAccountUsecase(r as any, audit() as any).execute("acct", authEntity)).rejects.toThrow(ConflictException);
    expect(r.deleteAccount).not.toHaveBeenCalled();
  });

  it("refuses once money has moved through it", async () => {
    const r = repo({ countPaymentsIntoAccount: jest.fn(async () => 3) });
    await expect(new DeleteMoneyAccountUsecase(r as any, audit() as any).execute("acct", authEntity)).rejects.toThrow(ConflictException);
    expect(r.deleteAccount).not.toHaveBeenCalled();
  });

  it("turns a late foreign-key refusal into a conflict", async () => {
    const r = repo({ deleteAccount: jest.fn(async () => Promise.reject({ code: "P2003" })) });
    await expect(new DeleteMoneyAccountUsecase(r as any, audit() as any).execute("acct", authEntity)).rejects.toThrow(ConflictException);
  });

  it("404s an account that is not this restaurant's", async () => {
    const r = repo({ findAccount: jest.fn(async () => null) });
    await expect(new DeleteMoneyAccountUsecase(r as any, audit() as any).execute("acct", authEntity)).rejects.toThrow(NotFoundException);
  });
});

describe("DeletePaymentMethodUsecase", () => {
  it("deletes a method even when payments were taken with it, keeping its name on them, and audits it", async () => {
    const a = audit();
    const r = repo();
    await new DeletePaymentMethodUsecase(r as any, a as any).execute("method", authEntity);
    expect(r.snapshotMethodName).toHaveBeenCalledWith("method", "Cash", expect.anything());
    expect(r.deleteMethod).toHaveBeenCalledWith("method", expect.anything());
    expect(a.record).toHaveBeenCalledTimes(1);
  });

  it("refuses while a delivered order still to be settled was paid with it", async () => {
    const r = repo({ countUnsettledDeliveriesWithMethod: jest.fn(async () => 1) });
    await expect(new DeletePaymentMethodUsecase(r as any, audit() as any).execute("method", authEntity)).rejects.toThrow(ConflictException);
    expect(r.snapshotMethodName).not.toHaveBeenCalled();
    expect(r.deleteMethod).not.toHaveBeenCalled();
  });
});
