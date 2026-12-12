import { Injectable } from "@nestjs/common";
import { MoneyAccountType, OrderStatus } from "@prisma/client";
import { PrismaService, PrismaTransaction } from "../../../../common/prisma";
import { IMoneyAccount, IPaymentMethodConfig } from "../../domain/interfaces/money-account.interface";
import {
  IMoneyAccountCreate,
  IMoneyAccountOptions,
  IPaymentMethodConfigCreate,
  MoneyAccountRepository,
} from "../../domain/repositories/money-account.repository";

const ACCOUNT_SELECT = {
  id: true,
  restaurantId: true,
  branchId: true,
  name: true,
  type: true,
  isDefault: true,
  openingBalance: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

const METHOD_SELECT = {
  id: true,
  restaurantId: true,
  name: true,
  kind: true,
  accountId: true,
  allowAccountOverride: true,
  enabled: true,
  sortOrder: true,
  qrImageUrl: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
  account: { select: { name: true } },
} as const;

type MethodRow = Omit<IPaymentMethodConfig, "accountName"> & { account: { name: string } };
const withAccountName = ({ account, ...method }: MethodRow): IPaymentMethodConfig => ({ ...method, accountName: account.name });

/** Case-insensitive equality, with LIKE wildcards escaped so a name matches literally. */
const sameName = (name: string) => ({ equals: name.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" as const });

@Injectable()
class MoneyAccountRepositoryImpl implements MoneyAccountRepository {
  constructor(private prisma: PrismaService) {}

  async $transaction<T>(fn: (tx: PrismaTransaction) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(fn);
  }

  async countAccounts(restaurantId: string, options?: IMoneyAccountOptions): Promise<number> {
    return (options?.tx ?? this.prisma).moneyAccount.count({ where: { restaurantId } });
  }

  async findAccounts(restaurantId: string, options?: IMoneyAccountOptions): Promise<IMoneyAccount[]> {
    return (options?.tx ?? this.prisma).moneyAccount.findMany({
      where: { restaurantId },
      orderBy: [{ archivedAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
      select: ACCOUNT_SELECT,
    });
  }

  async findAccount(id: string, restaurantId: string, options?: IMoneyAccountOptions): Promise<IMoneyAccount | null> {
    return (options?.tx ?? this.prisma).moneyAccount.findFirst({ where: { id, restaurantId }, select: ACCOUNT_SELECT });
  }

  async findAccountsNamed(restaurantId: string, name: string, exceptId?: string, options?: IMoneyAccountOptions): Promise<IMoneyAccount[]> {
    return (options?.tx ?? this.prisma).moneyAccount.findMany({
      where: { restaurantId, archivedAt: null, name: sameName(name), ...(exceptId && { id: { not: exceptId } }) },
      select: ACCOUNT_SELECT,
    });
  }

  async findDefaultAccounts(restaurantId: string, type: MoneyAccountType, options?: IMoneyAccountOptions): Promise<IMoneyAccount[]> {
    return (options?.tx ?? this.prisma).moneyAccount.findMany({
      where: { restaurantId, type, isDefault: true, archivedAt: null },
      select: ACCOUNT_SELECT,
    });
  }

  async createAccount(data: IMoneyAccountCreate, options?: IMoneyAccountOptions): Promise<IMoneyAccount> {
    return (options?.tx ?? this.prisma).moneyAccount.create({ data, select: ACCOUNT_SELECT });
  }

  async updateAccount(
    id: string,
    data: Partial<Pick<IMoneyAccount, "name" | "isDefault" | "openingBalance" | "archivedAt">>,
    options?: IMoneyAccountOptions
  ): Promise<IMoneyAccount> {
    return (options?.tx ?? this.prisma).moneyAccount.update({ where: { id }, data, select: ACCOUNT_SELECT });
  }

  async clearDefaults(
    restaurantId: string,
    type: MoneyAccountType,
    branchId: string | null,
    exceptId?: string,
    options?: IMoneyAccountOptions
  ): Promise<void> {
    await (options?.tx ?? this.prisma).moneyAccount.updateMany({
      where: { restaurantId, type, branchId, isDefault: true, ...(exceptId && { id: { not: exceptId } }) },
      data: { isDefault: false },
    });
  }

  async countMethodsUsing(accountId: string, options?: IMoneyAccountOptions): Promise<number> {
    return (options?.tx ?? this.prisma).paymentMethodConfig.count({ where: { accountId, archivedAt: null } });
  }

  async branchInRestaurant(restaurantId: string, branchId: string, options?: IMoneyAccountOptions): Promise<boolean> {
    return (await (options?.tx ?? this.prisma).branch.count({ where: { id: branchId, restaurantId } })) > 0;
  }

  async findMethods(restaurantId: string, options?: IMoneyAccountOptions): Promise<IPaymentMethodConfig[]> {
    const rows = await (options?.tx ?? this.prisma).paymentMethodConfig.findMany({
      where: { restaurantId },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: METHOD_SELECT,
    });
    return rows.map(withAccountName);
  }

  async findMethod(id: string, restaurantId: string, options?: IMoneyAccountOptions): Promise<IPaymentMethodConfig | null> {
    const row = await (options?.tx ?? this.prisma).paymentMethodConfig.findFirst({ where: { id, restaurantId }, select: METHOD_SELECT });
    return row && withAccountName(row);
  }

  async findMethodsNamed(
    restaurantId: string,
    name: string,
    exceptId?: string,
    options?: IMoneyAccountOptions
  ): Promise<IPaymentMethodConfig[]> {
    const rows = await (options?.tx ?? this.prisma).paymentMethodConfig.findMany({
      where: { restaurantId, archivedAt: null, name: sameName(name), ...(exceptId && { id: { not: exceptId } }) },
      select: METHOD_SELECT,
    });
    return rows.map(withAccountName);
  }

  async createMethod(data: IPaymentMethodConfigCreate, options?: IMoneyAccountOptions): Promise<IPaymentMethodConfig> {
    const row = await (options?.tx ?? this.prisma).paymentMethodConfig.create({ data, select: METHOD_SELECT });
    return withAccountName(row);
  }

  async updateMethod(
    id: string,
    data: Partial<Pick<IPaymentMethodConfig, "name" | "accountId" | "allowAccountOverride" | "enabled" | "sortOrder" | "archivedAt">>,
    options?: IMoneyAccountOptions
  ): Promise<IPaymentMethodConfig> {
    const row = await (options?.tx ?? this.prisma).paymentMethodConfig.update({ where: { id }, data, select: METHOD_SELECT });
    return withAccountName(row);
  }

  async countAllMethodsUsing(accountId: string, options?: IMoneyAccountOptions): Promise<number> {
    return (options?.tx ?? this.prisma).paymentMethodConfig.count({ where: { accountId } });
  }

  async countPaymentsIntoAccount(accountId: string, options?: IMoneyAccountOptions): Promise<number> {
    const db = options?.tx ?? this.prisma;
    const [tenders, refunds, expenses] = await Promise.all([
      db.paymentTender.count({ where: { accountId } }),
      db.paymentRefund.count({ where: { accountId } }),
      db.expense.count({ where: { OR: [{ accountId }, { toAccountId: accountId }] } }),
    ]);
    return tenders + refunds + expenses;
  }

  async snapshotMethodName(methodId: string, name: string, options?: IMoneyAccountOptions): Promise<void> {
    const db = options?.tx ?? this.prisma;
    await db.paymentTender.updateMany({ where: { paymentMethodConfigId: methodId }, data: { methodName: name } });
    await db.paymentRefund.updateMany({ where: { paymentMethodConfigId: methodId }, data: { methodName: name } });
  }

  async countUnsettledDeliveriesWithMethod(methodId: string, options?: IMoneyAccountOptions): Promise<number> {
    return (options?.tx ?? this.prisma).deliveryAssignment.count({
      where: { paymentMethodConfigId: methodId, order: { status: OrderStatus.SETTLE } },
    });
  }

  async deleteMethod(id: string, options?: IMoneyAccountOptions): Promise<void> {
    await (options?.tx ?? this.prisma).paymentMethodConfig.delete({ where: { id } });
  }

  async deleteAccount(id: string, options?: IMoneyAccountOptions): Promise<void> {
    const db = options?.tx ?? this.prisma;
    await db.cashCloseAccount.deleteMany({ where: { accountId: id } });
    await db.moneyAccount.delete({ where: { id } });
  }

  async seedOpeningBalance(
    restaurantId: string,
    branchId: string,
    accountId: string,
    openingBalance: number,
    options?: IMoneyAccountOptions
  ): Promise<void> {
    const prisma = options?.tx ?? this.prisma;
    // The earliest close is the opening close; rewrite it so the daybook reflects the updated opening balance.
    const openingClose = await prisma.cashClose.findFirst({
      where: { restaurantId, branchId },
      orderBy: { closedAt: "asc" },
      select: { id: true },
    });
    if (!openingClose) return;
    await prisma.cashCloseAccount.upsert({
      where: { cashCloseId_accountId: { cashCloseId: openingClose.id, accountId } },
      create: { cashCloseId: openingClose.id, accountId, expected: openingBalance, counted: openingBalance, variance: 0 },
      update: { expected: openingBalance, counted: openingBalance, variance: 0 },
    });
    const rows = await prisma.cashCloseAccount.findMany({
      where: { cashCloseId: openingClose.id },
      select: { counted: true, account: { select: { type: true } } },
    });
    const cashOpening = rows.filter(r => r.account.type === MoneyAccountType.CASH).reduce((s, r) => s + r.counted, 0);
    const bankOpening = rows.filter(r => r.account.type !== MoneyAccountType.CASH).reduce((s, r) => s + r.counted, 0);
    await prisma.cashClose.update({
      where: { id: openingClose.id },
      data: {
        closingExpected: cashOpening,
        closingCounted: cashOpening,
        variance: 0,
        bankExpected: bankOpening,
        bankCounted: bankOpening,
        bankVariance: 0,
      },
    });
  }
}

export default MoneyAccountRepositoryImpl;
