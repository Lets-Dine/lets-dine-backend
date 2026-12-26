import { ConflictException } from "../../../../../common/exceptions";
import { buildAuthEntity } from "../../../../../common/testing";
import { AuditLogService } from "../../../../audit-logs/application/audit-log.service";
import { OrderRepository } from "../../../../orders/domain/repositories/order.repository";
import { DeliveryRepository } from "../../../domain/repositories/delivery.repository";
import { StepBackDeliveryUsecase } from "../step-back-delivery.usecase";

const owner = buildAuthEntity();
const ORDER_ID = "55555555-5555-4555-8555-555555555555";
const base = {
  id: ORDER_ID,
  reference: "#1042",
  restaurantId: owner.restaurantId,
  branchId: owner.branchId,
  orderType: "DELIVERY",
  paidAt: null,
};

function build(order: Record<string, unknown>) {
  const orderRepo = {
    $transaction: jest.fn(fn => fn({ $queryRaw: jest.fn() })),
    findById: jest.fn().mockResolvedValue({ ...base, ...order }),
    update: jest.fn().mockImplementation(async (id, patch) => ({ ...base, ...order, ...patch })),
    markServedItemsReady: jest.fn(),
  };
  const deliveryRepo = {
    findDeliveredAssignment: jest.fn().mockResolvedValue({ id: "run-1" }),
    reopenAssignment: jest.fn(),
    deleteOpenAssignments: jest.fn(),
  };
  const usecase = new StepBackDeliveryUsecase(
    orderRepo as unknown as OrderRepository,
    deliveryRepo as unknown as DeliveryRepository,
    { record: jest.fn() } as unknown as AuditLogService,
    { emit: jest.fn() } as never
  );
  return { orderRepo, deliveryRepo, usecase };
}

describe("StepBackDeliveryUsecase", () => {
  it("should take a delivered order back out: dishes ready again, the courier's run reopened", async () => {
    const { orderRepo, deliveryRepo, usecase } = build({ status: "SETTLE" });
    const result = await usecase.execute(ORDER_ID, owner);
    expect(result.status).toBe("OUT_FOR_DELIVERY");
    expect(orderRepo.markServedItemsReady).toHaveBeenCalledWith(ORDER_ID, expect.anything());
    expect(deliveryRepo.reopenAssignment).toHaveBeenCalledWith("run-1", owner.sub, expect.anything());
  });

  it("should bring an order out for delivery back to ready and drop the courier's run, leaving the bill alone", async () => {
    const { deliveryRepo, usecase } = build({ status: "OUT_FOR_DELIVERY" });
    const result = await usecase.execute(ORDER_ID, owner);
    expect(result.status).toBe("READY");
    expect(deliveryRepo.deleteOpenAssignments).toHaveBeenCalled();
    expect(deliveryRepo.reopenAssignment).not.toHaveBeenCalled();
  });

  it("should refuse once the order is settled, or from a step that has no step back", async () => {
    await expect(build({ status: "COMPLETED", paidAt: new Date() }).usecase.execute(ORDER_ID, owner)).rejects.toThrow(ConflictException);
    await expect(build({ status: "READY" }).usecase.execute(ORDER_ID, owner)).rejects.toThrow(ConflictException);
  });
});
