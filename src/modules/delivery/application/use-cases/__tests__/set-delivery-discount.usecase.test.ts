import { StaffRole } from "@prisma/client";
import { BadRequestException, ConflictException, ForbiddenException } from "../../../../../common/exceptions";
import { buildAuthEntity } from "../../../../../common/testing";
import { AuditLogService } from "../../../../audit-logs/application/audit-log.service";
import { OrderRepository } from "../../../../orders/domain/repositories/order.repository";
import { PaymentApprovalService } from "../../../../payments/application/payment-approval.service";
import { PaymentRepository } from "../../../../payments/domain/repositories/payment.repository";
import { RestaurantRepository } from "../../../../restaurants/domain/repositories/restaurant.repository";
import { DeliveryRepository } from "../../../domain/repositories/delivery.repository";
import { SetDeliveryDiscountUsecase } from "../set-delivery-discount.usecase";

const owner = buildAuthEntity();
const staff = buildAuthEntity({ role: StaffRole.STAFF });
const ORDER_ID = "55555555-5555-4555-8555-555555555555";

const order = {
  id: ORDER_ID,
  reference: "#1042",
  restaurantId: owner.restaurantId,
  branchId: owner.branchId,
  orderType: "DELIVERY",
  status: "PREPARING",
  discount: 0,
  deliveryFee: 10000,
  total: 100000,
  items: [
    { unitPrice: 45000, quantity: 2, status: "PREPARING" },
    { unitPrice: 19000, quantity: 1, status: "CANCELLED" },
  ],
};

function build(over: { order?: unknown; assigned?: boolean; dispatched?: boolean } = {}) {
  const orderRepo = {
    $transaction: jest.fn(fn => fn({ $queryRaw: jest.fn() })),
    findById: jest.fn().mockResolvedValue(over.order ?? order),
    update: jest.fn().mockImplementation(async (id, patch) => ({ ...order, id, ...patch })),
  };
  const deliveryRepo = {
    findOpenAssignment: jest.fn().mockResolvedValue(over.assigned ? { id: "run-1" } : null),
    findDeliveredAssignment: jest.fn().mockResolvedValue(null),
  };
  const payments = { findByIdempotencyKey: jest.fn().mockResolvedValue(over.dispatched ? { id: "pay-1" } : null) };
  const restaurants = { findByIdForBranch: jest.fn().mockResolvedValue({ serviceChargeRate: 0.1, taxRate: 0.13, currency: "NPR" }) };
  const approvals = { verify: jest.fn().mockResolvedValue({ id: "mgr-1", name: "Manager" }) };
  const audit = { record: jest.fn() };
  const usecase = new SetDeliveryDiscountUsecase(
    orderRepo as unknown as OrderRepository,
    deliveryRepo as unknown as DeliveryRepository,
    payments as unknown as PaymentRepository,
    restaurants as unknown as RestaurantRepository,
    approvals as unknown as PaymentApprovalService,
    audit as unknown as AuditLogService,
    { emit: jest.fn() } as never
  );
  return { orderRepo, approvals, usecase };
}

describe("SetDeliveryDiscountUsecase", () => {
  it("should recompute the totals off the discounted, uncancelled subtotal and keep the delivery fee", async () => {
    const { orderRepo, usecase } = build();

    await usecase.execute(ORDER_ID, { discount: 10000 }, owner);

    // 90,000 billable − 10,000 = 80,000; service 10% = 8,000; tax 13% of 88,000 = 11,440; plus the 10,000 fee.
    expect(orderRepo.update).toHaveBeenCalledWith(
      ORDER_ID,
      expect.objectContaining({ subtotal: 90000, discount: 10000, serviceCharge: 8000, tax: 11440, deliveryFee: 10000, total: 109440 }),
      expect.anything()
    );
  });

  it("should ask for a manager when staff without the discount permission give one, and accept it with their PIN", async () => {
    const refused = build();
    await expect(refused.usecase.execute(ORDER_ID, { discount: 5000 }, staff)).rejects.toThrow(ForbiddenException);
    expect(refused.orderRepo.update).not.toHaveBeenCalled();

    const approved = build();
    await approved.usecase.execute(
      ORDER_ID,
      { discount: 5000, approval: { memberId: "77777777-7777-4777-8777-777777777777", pin: "1234" } },
      staff
    );
    expect(approved.approvals.verify).toHaveBeenCalled();
    expect(approved.orderRepo.update).toHaveBeenCalled();
  });

  it("should let staff lower a discount without a manager", async () => {
    const { orderRepo, approvals, usecase } = build({ order: { ...order, discount: 5000 } });
    await usecase.execute(ORDER_ID, { discount: 0 }, staff);
    expect(approvals.verify).not.toHaveBeenCalled();
    expect(orderRepo.update).toHaveBeenCalled();
  });

  it("should refuse once a courier is assigned, once the order is out, or more than the items", async () => {
    await expect(build({ assigned: true }).usecase.execute(ORDER_ID, { discount: 1000 }, owner)).rejects.toThrow(ConflictException);
    await expect(
      build({ order: { ...order, status: "OUT_FOR_DELIVERY" } }).usecase.execute(ORDER_ID, { discount: 1000 }, owner)
    ).rejects.toThrow(ConflictException);
    await expect(build().usecase.execute(ORDER_ID, { discount: 90001 }, owner)).rejects.toThrow(BadRequestException);
    // Pulled back to READY by an item moved back, but its cash bill was already opened at dispatch.
    await expect(build({ dispatched: true }).usecase.execute(ORDER_ID, { discount: 1000 }, owner)).rejects.toThrow(ConflictException);
  });
});
