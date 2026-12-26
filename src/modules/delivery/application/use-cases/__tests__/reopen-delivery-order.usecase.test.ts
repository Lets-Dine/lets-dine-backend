import { ConflictException } from "../../../../../common/exceptions";
import { buildAuthEntity } from "../../../../../common/testing";
import { AuditLogService } from "../../../../audit-logs/application/audit-log.service";
import { LoyaltyService } from "../../../../loyalty/application/loyalty.service";
import { OrderRepository } from "../../../../orders/domain/repositories/order.repository";
import { PaymentRepository } from "../../../../payments/domain/repositories/payment.repository";
import { ReopenDeliveryOrderUsecase } from "../reopen-delivery-order.usecase";

const manager = buildAuthEntity();
const ORDER_ID = "55555555-5555-4555-8555-555555555555";
const order = {
  id: ORDER_ID,
  reference: "#1042",
  restaurantId: manager.restaurantId,
  branchId: manager.branchId,
  orderType: "DELIVERY",
  status: "COMPLETED",
  sessionId: "sess-1",
};
const payment = {
  id: "pay-1",
  restaurantId: manager.restaurantId,
  customerId: "cust-1",
  currency: "NPR",
  total: 64000,
  paidAmount: 64000,
  refundedAmount: 0,
  paymentStatus: "PAID",
  tenders: [{ id: "t-1", amount: 64000, method: "CASH", status: "SUCCEEDED", accountId: "acc-1", paymentMethodConfigId: null }],
};

function build(over: { order?: Record<string, unknown>; payment?: Record<string, unknown> | null } = {}) {
  const orderRepo = {
    $transaction: jest.fn(fn => fn({ $queryRaw: jest.fn() })),
    findById: jest.fn().mockResolvedValue({ ...order, ...over.order }),
    update: jest.fn().mockImplementation(async (id, patch) => ({ ...order, ...patch })),
  };
  const found = over.payment === null ? null : { ...payment, ...over.payment };
  const paymentRepo = {
    findBySessionId: jest.fn().mockResolvedValue(found),
    findById: jest.fn().mockResolvedValue(found),
    addRefund: jest.fn().mockResolvedValue({ id: "ref-1" }),
    retireKey: jest.fn(),
  };
  const loyalty = { reverseForPayment: jest.fn() };
  const audit = { record: jest.fn() };
  const usecase = new ReopenDeliveryOrderUsecase(
    orderRepo as unknown as OrderRepository,
    paymentRepo as unknown as PaymentRepository,
    loyalty as unknown as LoyaltyService,
    { resolve: jest.fn() } as never,
    audit as unknown as AuditLogService,
    { emit: jest.fn() } as never
  );
  return { orderRepo, paymentRepo, loyalty, usecase };
}

describe("ReopenDeliveryOrderUsecase", () => {
  it("should refund each collection in full, free the bill's key, take back the points and return the order to SETTLE", async () => {
    const { orderRepo, paymentRepo, loyalty, usecase } = build();
    const result = await usecase.execute(ORDER_ID, { reason: "missed discount" }, manager);
    expect(paymentRepo.addRefund).toHaveBeenCalledWith(
      "pay-1",
      expect.anything(),
      expect.objectContaining({ amount: 64000, tenderId: "t-1", accountId: "acc-1", idempotencyKey: "reopen:t-1" }),
      expect.anything()
    );
    expect(paymentRepo.retireKey).toHaveBeenCalledWith("pay-1", expect.anything());
    expect(loyalty.reverseForPayment).toHaveBeenCalled();
    expect(orderRepo.update).toHaveBeenCalledWith(ORDER_ID, { status: "SETTLE", paidAt: null, completedAt: null }, expect.anything());
    expect(result.status).toBe("SETTLE");
  });

  it("should refuse an order that is not settled, or whose bill is part-paid, on credit or already refunded", async () => {
    await expect(build({ order: { status: "SETTLE" } }).usecase.execute(ORDER_ID, { reason: "x y z" }, manager)).rejects.toThrow(
      ConflictException
    );
    await expect(build({ payment: null }).usecase.execute(ORDER_ID, { reason: "x y z" }, manager)).rejects.toThrow(ConflictException);
    await expect(
      build({ payment: { paidAmount: 30000, paymentStatus: "PARTIALLY_PAID" } }).usecase.execute(ORDER_ID, { reason: "x y z" }, manager)
    ).rejects.toThrow(ConflictException);
    await expect(build({ payment: { refundedAmount: 1000 } }).usecase.execute(ORDER_ID, { reason: "x y z" }, manager)).rejects.toThrow(
      ConflictException
    );
  });
});
