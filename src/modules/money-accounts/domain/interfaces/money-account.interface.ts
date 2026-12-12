import { MoneyAccountType, PaymentMethodKind } from "@prisma/client";

export interface IMoneyAccount {
  id: string;
  restaurantId: string;
  /** Null = shared by every branch. */
  branchId: string | null;
  name: string;
  type: MoneyAccountType;
  isDefault: boolean;
  openingBalance: number;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface IPaymentMethodConfig {
  id: string;
  restaurantId: string;
  name: string;
  kind: PaymentMethodKind;
  accountId: string;
  /** The account's name, so a list reads without a second request. */
  accountName: string;
  allowAccountOverride: boolean;
  enabled: boolean;
  sortOrder: number;
  qrImageUrl: string | null;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
