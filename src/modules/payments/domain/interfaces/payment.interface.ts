import { PaymentMethod, PaymentStatus, TenderStatus } from "@prisma/client";

export interface IPaymentItem {
  id: string;
  paymentId: string;
  dishId: string;
  /** The order line a split-by-item bill covers; null on a whole-table bill. */
  orderItemId: string | null;
  dishNameSnapshot: string;
  unitPrice: number;
  quantity: number;
  createdAt: Date;
}

/** One collection against a sale. Only SUCCEEDED ones are money received. */
export interface IPaymentTender {
  id: string;
  paymentId: string;
  amount: number;
  method: PaymentMethod;
  /** The configured payment method it was taken with; null for collections made before those existed. */
  paymentMethodConfigId: string | null;
  /** The method's name, kept after the method is deleted; null until then. */
  methodName: string | null;
  /** The money account it landed in; null for collections made before accounts existed. */
  accountId: string | null;
  status: TenderStatus;
  reference: string;
  paidAt: Date;
  createdByName: string | null;
}

export interface IPaymentRefund {
  id: string;
  paymentId: string;
  tenderId: string | null;
  amount: number;
  method: PaymentMethod;
  paymentMethodConfigId: string | null;
  /** The method's name, kept after the method is deleted; null until then. */
  methodName: string | null;
  accountId: string | null;
  reason: string;
  createdAt: Date;
  createdByName: string | null;
  /** Credit note identity ("2083/84", 7); null on refunds from before numbering. */
  fiscalYear: string | null;
  creditNoteNumber: number | null;
  /** The VAT inside `amount`. */
  taxReversed: number;
}

export interface IPayment {
  id: string;
  restaurantId: string;
  branchId: string;
  sessionId: string;
  /** Null for a delivery order settled individually — nothing to batch by table. */
  tableId: string | null;
  /** §16b — set only for a floor order's own bill, same reasoning as `Order.floorId`. */
  floorId: string | null;
  /** Who paid — the customer the settled orders were placed under, if any. */
  customerId: string | null;
  subtotal: number;
  serviceCharge: number;
  tax: number;
  discount: number;
  total: number;
  /** Collected so far; `total - paidAmount` is what the customer still owes. */
  paidAmount: number;
  refundedAmount: number;
  paymentStatus: PaymentStatus;
  dueDate: Date | null;
  method: PaymentMethod;
  currency: string;
  createdAt: Date;
  createdBy: string | null;
  createdByName: string | null;
  /** IRD invoice identity; null on bills issued before numbering existed. */
  fiscalYear: string | null;
  invoiceNumber: number | null;
  /** The VAT rate the bill was charged at. */
  taxRate: number;
  buyerName: string | null;
  buyerPan: string | null;
  printCount: number;
}

/** What both the receipt and any later lookup actually need: the charge and exactly what it was for. */
export interface IPaymentWithItems extends IPayment {
  items: IPaymentItem[];
  tenders: IPaymentTender[];
  refunds: IPaymentRefund[];
  /** The paying customer's name, joined in read-side for the receipt; null when no customer is linked. */
  customerName: string | null;
}

export interface IPaymentsSummary {
  count: number;
  sold: number;
  collected: number;
  refunded: number;
  /** `sold − collected`; a payment's collected amount never exceeds its total. */
  owed: number;
}

/** One line of IRD's sales register (an invoice) or sales-return register (a credit note), in minor units. */
export interface IRegisterRow {
  /** "2083/84-41". */
  number: string;
  /** Credit notes name the invoice they reverse. */
  against: string | null;
  issuedAt: Date;
  buyerName: string | null;
  buyerPan: string | null;
  total: number;
  /** The part of `total` that carried no VAT (a restaurant charging none, or a bill at a 0% rate). */
  exempt: number;
  taxable: number;
  vat: number;
}

export interface IPaymentRegister {
  sales: IRegisterRow[];
  returns: IRegisterRow[];
}
