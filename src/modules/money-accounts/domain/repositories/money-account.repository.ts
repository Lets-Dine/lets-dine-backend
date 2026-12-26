import { MoneyAccountType, PaymentMethodKind } from "@prisma/client";
import { PrismaTransaction } from "../../../../common/prisma";
import { IMoneyAccount, IPaymentMethodConfig } from "../interfaces/money-account.interface";

export interface IMoneyAccountOptions {
  tx?: PrismaTransaction;
}

export interface IMoneyAccountCreate {
  restaurantId: string;
  branchId: string | null;
  name: string;
  type: MoneyAccountType;
  isDefault: boolean;
  openingBalance?: number;
}

export interface IPaymentMethodConfigCreate {
  restaurantId: string;
  name: string;
  kind: PaymentMethodKind;
  accountId: string;
  allowAccountOverride: boolean;
  enabled: boolean;
  sortOrder: number;
  qrImageUrl?: string | null;
}

export abstract class MoneyAccountRepository {
  abstract $transaction<T>(fn: (tx: PrismaTransaction) => Promise<T>): Promise<T>;
  abstract countAccounts(restaurantId: string, options?: IMoneyAccountOptions): Promise<number>;
  abstract findAccounts(restaurantId: string, options?: IMoneyAccountOptions): Promise<IMoneyAccount[]>;
  abstract findAccount(id: string, restaurantId: string, options?: IMoneyAccountOptions): Promise<IMoneyAccount | null>;
  /** Active (not archived) accounts of this name, case-insensitive. `exceptId` skips the account being renamed. */
  abstract findAccountsNamed(
    restaurantId: string,
    name: string,
    exceptId?: string,
    options?: IMoneyAccountOptions
  ): Promise<IMoneyAccount[]>;
  /** Active defaults of one type, both the restaurant-wide one and any branch's own. The resolver picks between them. */
  abstract findDefaultAccounts(restaurantId: string, type: MoneyAccountType, options?: IMoneyAccountOptions): Promise<IMoneyAccount[]>;
  abstract createAccount(data: IMoneyAccountCreate, options?: IMoneyAccountOptions): Promise<IMoneyAccount>;
  abstract updateAccount(
    id: string,
    data: Partial<Pick<IMoneyAccount, "name" | "isDefault" | "openingBalance" | "archivedAt">>,
    options?: IMoneyAccountOptions
  ): Promise<IMoneyAccount>;
  /** Unsets the default for this type and branch scope, except the account named. */
  abstract clearDefaults(
    restaurantId: string,
    type: MoneyAccountType,
    branchId: string | null,
    exceptId?: string,
    options?: IMoneyAccountOptions
  ): Promise<void>;
  /** Active payment methods that pay into this account. */
  abstract countMethodsUsing(accountId: string, options?: IMoneyAccountOptions): Promise<number>;
  abstract branchInRestaurant(restaurantId: string, branchId: string, options?: IMoneyAccountOptions): Promise<boolean>;

  abstract findMethods(restaurantId: string, options?: IMoneyAccountOptions): Promise<IPaymentMethodConfig[]>;
  abstract findMethod(id: string, restaurantId: string, options?: IMoneyAccountOptions): Promise<IPaymentMethodConfig | null>;
  abstract findMethodsNamed(
    restaurantId: string,
    name: string,
    exceptId?: string,
    options?: IMoneyAccountOptions
  ): Promise<IPaymentMethodConfig[]>;
  abstract createMethod(data: IPaymentMethodConfigCreate, options?: IMoneyAccountOptions): Promise<IPaymentMethodConfig>;
  abstract updateMethod(
    id: string,
    data: Partial<
      Pick<IPaymentMethodConfig, "name" | "accountId" | "allowAccountOverride" | "enabled" | "sortOrder" | "qrImageUrl" | "archivedAt">
    >,
    options?: IMoneyAccountOptions
  ): Promise<IPaymentMethodConfig>;

  /** Every method that pays into this account, archived ones included: the database keeps the link either way. */
  abstract countAllMethodsUsing(accountId: string, options?: IMoneyAccountOptions): Promise<number>;
  /** Collections and refunds that landed in or left from this account. */
  abstract countPaymentsIntoAccount(accountId: string, options?: IMoneyAccountOptions): Promise<number>;
  /** Writes the method's name onto the collections and refunds taken with it, so they still say how they were taken once it is deleted. */
  abstract snapshotMethodName(methodId: string, name: string, options?: IMoneyAccountOptions): Promise<void>;
  /** Delivered orders still waiting to be settled that recorded this method: settling resolves it, so it has to stay until they are. */
  abstract countUnsettledDeliveriesWithMethod(methodId: string, options?: IMoneyAccountOptions): Promise<number>;
  abstract deleteMethod(id: string, options?: IMoneyAccountOptions): Promise<void>;
  abstract deleteAccount(id: string, options?: IMoneyAccountOptions): Promise<void>;
  /** Records an account's starting balance on the branch's latest cash-up, if one exists, so the cash book shows its balance right away. */
  abstract seedOpeningBalance(
    restaurantId: string,
    branchId: string,
    accountId: string,
    openingBalance: number,
    options?: IMoneyAccountOptions
  ): Promise<void>;
}
