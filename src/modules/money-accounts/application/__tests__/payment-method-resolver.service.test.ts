import { MoneyAccountType, PaymentMethodKind, PaymentMethod } from "@prisma/client";
import { BadRequestException, NotFoundException } from "../../../../common/exceptions";
import { PaymentMethodResolver } from "../payment-method-resolver.service";

const restaurantId = "rest-1";
const branchId = "branch-1";
const otherBranch = "branch-2";

const account = (overrides: Partial<{ id: string; type: MoneyAccountType; branchId: string | null; archivedAt: Date | null }>) => ({
  id: "acct",
  restaurantId,
  name: "Account",
  isDefault: true,
  archivedAt: null,
  branchId: null,
  type: MoneyAccountType.BANK,
  ...overrides,
});

const method = (
  overrides: Partial<{ id: string; kind: PaymentMethodKind; accountId: string; enabled: boolean; allowAccountOverride: boolean }>
) => ({
  id: "method-1",
  restaurantId,
  name: "Method",
  kind: PaymentMethodKind.STATIC_QR,
  accountId: "bank",
  enabled: true,
  allowAccountOverride: false,
  archivedAt: null,
  ...overrides,
});

function build(
  opts: { accounts?: ReturnType<typeof account>[]; defaults?: ReturnType<typeof account>[]; config?: ReturnType<typeof method> | null } = {}
) {
  const accounts = opts.accounts ?? [account({ id: "drawer", type: MoneyAccountType.CASH }), account({ id: "bank" })];
  const repository = {
    findAccount: jest.fn(async (id: string) => accounts.find(a => a.id === id) ?? null),
    findDefaultAccounts: jest.fn(async (_r: string, type: MoneyAccountType) =>
      (opts.defaults ?? accounts).filter(a => a.type === type && a.isDefault)
    ),
    findMethod: jest.fn(async () => (opts.config === undefined ? method({}) : opts.config)),
  };
  return { resolver: new PaymentMethodResolver(repository as any), repository };
}

describe("PaymentMethodResolver", () => {
  it("routes legacy cash to the drawer and other methods to the bank by default", async () => {
    const { resolver } = build();
    expect(await resolver.resolve({ restaurantId, branchId, method: PaymentMethod.CASH })).toEqual({
      method: PaymentMethod.CASH,
      paymentMethodConfigId: null,
      accountId: "drawer",
    });
    expect((await resolver.resolve({ restaurantId, branchId, method: PaymentMethod.QR })).accountId).toBe("bank");
  });

  it("prefers this branch's own default over the restaurant-wide one", async () => {
    const branchDefault = account({ id: "bank-branch", branchId });
    const { resolver } = build({
      accounts: [account({ id: "drawer", type: MoneyAccountType.CASH }), account({ id: "bank" }), branchDefault],
      defaults: [account({ id: "drawer", type: MoneyAccountType.CASH }), account({ id: "bank" }), branchDefault],
    });
    expect((await resolver.resolve({ restaurantId, branchId, method: PaymentMethod.CARD })).accountId).toBe("bank-branch");
    expect((await resolver.resolve({ restaurantId, branchId: otherBranch, method: PaymentMethod.CARD })).accountId).toBe("bank");
  });

  it("uses a configured method's own account and legacy method", async () => {
    const { resolver } = build({ config: method({ kind: PaymentMethodKind.DYNAMIC_QR, accountId: "bank" }) });
    expect(await resolver.resolve({ restaurantId, branchId, paymentMethodConfigId: "method-1" })).toEqual({
      method: PaymentMethod.QR,
      paymentMethodConfigId: "method-1",
      accountId: "bank",
    });
  });

  it("refuses an account override unless the method allows it", async () => {
    const { resolver } = build({ config: method({ accountId: "bank", allowAccountOverride: false }) });
    await expect(
      resolver.resolve({ restaurantId, branchId, paymentMethodConfigId: "method-1", accountId: "other" })
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("refuses a switched-off or archived method", async () => {
    await expect(
      build({ config: method({ enabled: false }) }).resolver.resolve({ restaurantId, branchId, paymentMethodConfigId: "method-1" })
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      build({ config: method({ enabled: true }) }).resolver.resolve({ restaurantId, branchId, paymentMethodConfigId: "m" })
    ).resolves.toBeDefined();
    await expect(
      build({ config: null }).resolver.resolve({ restaurantId, branchId, paymentMethodConfigId: "gone" })
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("refuses cash going to a bank account and a card going to the drawer", async () => {
    const { resolver } = build();
    await expect(resolver.resolve({ restaurantId, branchId, method: PaymentMethod.CASH, accountId: "bank" })).rejects.toBeInstanceOf(
      BadRequestException
    );
    await expect(resolver.resolve({ restaurantId, branchId, method: PaymentMethod.CARD, accountId: "drawer" })).rejects.toBeInstanceOf(
      BadRequestException
    );
  });

  it("refuses an account another branch owns, and one that is archived", async () => {
    const { resolver } = build({ accounts: [account({ id: "bank", branchId: otherBranch })] });
    await expect(resolver.resolve({ restaurantId, branchId, method: PaymentMethod.QR, accountId: "bank" })).rejects.toBeInstanceOf(
      BadRequestException
    );
    const archived = build({ accounts: [account({ id: "bank", archivedAt: new Date() })] });
    await expect(archived.resolver.resolve({ restaurantId, branchId, method: PaymentMethod.QR, accountId: "bank" })).rejects.toBeInstanceOf(
      NotFoundException
    );
  });
});
