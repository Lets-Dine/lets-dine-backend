import { PaymentMethod, PaymentStatus } from "@prisma/client";
import { IPaginationOptions, PaginatedResponse } from "../../../../common/interfaces";
import { PrismaTransaction } from "../../../../common/prisma";
import { IPaymentRegister, IPaymentRefund, IPaymentsSummary, IPaymentTender, IPaymentWithItems } from "../interfaces/payment.interface";

export interface IPaymentItemCreate {
  dishId: string;
  orderItemId?: string | null;
  dishNameSnapshot: string;
  unitPrice: number;
  quantity: number;
}

export interface IPaymentCreate {
  restaurantId: string;
  branchId: string;
  sessionId: string;
  tableId: string | null;
  floorId?: string | null;
  customerId?: string | null;
  subtotal: number;
  serviceCharge: number;
  tax: number;
  discount: number;
  /** The part of `discount` that redeemed points paid for. */
  loyaltyDiscount?: number;
  total: number;
  /** What the first tenders already cover; `paymentStatus` is derived from it by the use case. */
  paidAmount: number;
  paymentStatus: PaymentStatus;
  dueDate?: Date | null;
  idempotencyKey?: string | null;
  method: PaymentMethod;
  currency: string;
  createdBy?: string | null;
  createdByName?: string | null;
  /** Who the invoice is made out to. */
  buyerName?: string | null;
  buyerPan?: string | null;
  items: IPaymentItemCreate[];
  tenders: ITenderCreate[];
}

export interface ITenderCreate {
  amount: number;
  method: PaymentMethod;
  /** The configured payment method it was taken with, when one was chosen. */
  paymentMethodConfigId?: string | null;
  /** The money account it landed in. Always set by the money-accounts resolver. */
  accountId?: string | null;
  reference?: string;
  idempotencyKey?: string | null;
}

export interface IActor {
  restaurantId: string;
  branchId: string;
  createdBy?: string | null;
  createdByName?: string | null;
}

export interface IRefundCreate {
  amount: number;
  method: PaymentMethod;
  paymentMethodConfigId?: string | null;
  /** The money account the refund is paid out of. */
  accountId?: string | null;
  tenderId?: string | null;
  reason: string;
  idempotencyKey?: string | null;
}

export interface IPaymentsFetchQuery {
  restaurantId: string;
  branchId: string;
  tableId?: string;
  paymentStatus?: PaymentStatus;
  method?: PaymentMethod;
  customerId?: string;
  sessionId?: string;
  from?: Date;
  to?: Date;
}

export interface IPaymentsFetchOptions extends IPaginationOptions {
  tx?: PrismaTransaction;
}

export abstract class PaymentRepository {
  abstract $transaction<T>(fn: (tx: PrismaTransaction) => Promise<T>): Promise<T>;
  abstract create(data: IPaymentCreate, options?: { tx?: PrismaTransaction }): Promise<IPaymentWithItems>;
  abstract summarize(query: IPaymentsFetchQuery): Promise<IPaymentsSummary>;
  abstract fetchAll(query: IPaymentsFetchQuery, options?: IPaymentsFetchOptions): Promise<PaginatedResponse<IPaymentWithItems>>;
  abstract findById(
    id: string,
    restaurantId: string,
    branchId: string,
    options?: { tx?: PrismaTransaction }
  ): Promise<IPaymentWithItems | null>;
  abstract findByIdempotencyKey(restaurantId: string, key: string, options?: { tx?: PrismaTransaction }): Promise<IPaymentWithItems | null>;
  /**
   * Adds a collection and moves `paidAmount`/`paymentStatus` in one conditional UPDATE, so two requests
   * settling the same balance cannot both fit. Returns null when `amount` is more than is still owed.
   */
  abstract addTender(
    paymentId: string,
    actor: IActor,
    tender: ITenderCreate,
    options: { tx: PrismaTransaction }
  ): Promise<IPaymentTender | null>;
  abstract findTenderByKey(restaurantId: string, key: string, options?: { tx?: PrismaTransaction }): Promise<IPaymentTender | null>;
  /**
   * Records a refund and its cash-book outflow together. Returns null when it would refund more than
   * has been collected. The original payment and tenders are never edited.
   */
  abstract addRefund(
    paymentId: string,
    actor: IActor,
    refund: IRefundCreate,
    options: { tx: PrismaTransaction }
  ): Promise<IPaymentRefund | null>;
  abstract findRefundByKey(restaurantId: string, key: string, options?: { tx?: PrismaTransaction }): Promise<IPaymentRefund | null>;
  /**
   * What this session's bills already cover, per order line. `orderItemId` is null for a line charged on a
   * whole-table bill, which names no order line — its presence means the session was not billed by item.
   */
  /** Counts one more print of the invoice and returns the new count (1 = the original), or null when it isn't this branch's. */
  abstract recordPrint(paymentId: string, restaurantId: string, branchId: string): Promise<number | null>;
  /** Every invoice and credit note of a fiscal year across the restaurant's branches, in number order, for the books. Defaults to the current fiscal year. */
  abstract register(restaurantId: string, fiscalYear?: string): Promise<IPaymentRegister>;
  abstract billedItems(
    sessionId: string,
    options?: { tx?: PrismaTransaction }
  ): Promise<{ orderItemId: string | null; quantity: number }[]>;
  abstract findBySessionId(sessionId: string): Promise<IPaymentWithItems | null>;
  /** Frees a reversed bill's retry key (a delivery's dispatch key) so the order can be billed afresh. */
  abstract retireKey(paymentId: string, options: { tx: PrismaTransaction }): Promise<void>;
}
