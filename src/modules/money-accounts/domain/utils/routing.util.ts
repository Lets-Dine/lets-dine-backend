import { MoneyAccountType, PaymentMethod } from "@prisma/client";

/** Cash goes to a CASH account; everything else goes to a BANK or WALLET account. */
export const fitsAccountType = (type: MoneyAccountType, isCash: boolean): boolean =>
  isCash ? type === MoneyAccountType.CASH : type !== MoneyAccountType.CASH;

export const isCashMethod = (method: PaymentMethod): boolean => method === PaymentMethod.CASH;

/** Which account type a legacy method with no account of its own lands in by default. */
export const defaultTypeFor = (method: PaymentMethod): MoneyAccountType =>
  isCashMethod(method) ? MoneyAccountType.CASH : MoneyAccountType.BANK;
