import { MoneyAccountType, PaymentMethodKind, PaymentMethod } from "@prisma/client";

/**
 * What every restaurant starts with: one drawer, one bank account, and the four payment methods the app always had,
 * routed as before. Owners rename and re-route them afterwards.
 */
export const DEFAULT_MONEY_ACCOUNTS: { name: string; type: MoneyAccountType }[] = [
  { name: "Drawer", type: MoneyAccountType.CASH },
  { name: "Bank", type: MoneyAccountType.BANK },
];

/** `account` names one of `DEFAULT_MONEY_ACCOUNTS` by its name. */
export const DEFAULT_PAYMENT_METHODS: { name: string; kind: PaymentMethodKind; account: string; sortOrder: number }[] = [
  { name: "Cash", kind: PaymentMethodKind.CASH, account: "Drawer", sortOrder: 0 },
  { name: "Card", kind: PaymentMethodKind.MANUAL, account: "Bank", sortOrder: 1 },
  { name: "Static QR", kind: PaymentMethodKind.STATIC_QR, account: "Bank", sortOrder: 2 },
  { name: "Fonepay QR", kind: PaymentMethodKind.DYNAMIC_QR, account: "Bank", sortOrder: 3 },
];

/** The cash book's own four-way split, which the configured methods still report into until the books move over. */
export const legacyMethodOf = (kind: PaymentMethodKind): PaymentMethod => {
  switch (kind) {
    case PaymentMethodKind.CASH:
      return PaymentMethod.CASH;
    case PaymentMethodKind.DYNAMIC_QR:
    case PaymentMethodKind.STATIC_QR:
      return PaymentMethod.QR;
    case PaymentMethodKind.MANUAL:
      return PaymentMethod.CARD;
  }
};
