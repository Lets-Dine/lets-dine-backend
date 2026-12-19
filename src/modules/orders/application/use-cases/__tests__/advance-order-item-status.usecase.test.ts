import { OrderItemStatus, OrderStatus, OrderType } from "@prisma/client";
import { AdvanceOrderItemStatusUsecase } from "../advance-order-item-status.usecase";

const authEntity = { sub: "staff-1", restaurantId: "r1", branchId: "b1" } as any;

function setup(itemStatuses: OrderItemStatus[], orderStatus: OrderStatus, combo = false) {
  const build = (statuses: OrderItemStatus[]) => ({
    id: "o1",
    restaurantId: "r1",
    branchId: "b1",
    status: orderStatus,
    orderType: OrderType.DINE_IN,
    acceptedAt: new Date(),
    cancelledAt: null,
    paidAt: null,
    completedAt: null,
    items: statuses.map((status, i) => ({
      id: `i${i}`,
      status,
      dishNameSnapshot: "Momo",
      addOns: [],
      ...(combo && { comboSnapshot: [{ name: "Momo" }] }),
    })),
  });
  const before = build(itemStatuses);
  const after = build(itemStatuses.map((s, i) => (i === 0 ? OrderItemStatus.PENDING : s)));
  const orderRepository = {
    $transaction: jest.fn(async (fn: any) => fn({})),
    findById: jest.fn().mockResolvedValue(before),
    hasBilledItems: jest.fn().mockResolvedValue(false),
    updateItemStatus: jest.fn().mockResolvedValue(after),
    update: jest.fn().mockImplementation(async (_id: string, data: any) => ({ ...after, ...data })),
  };
  const inventoryService = { consumeForItem: jest.fn(), restoreForItem: jest.fn() };
  const eventEmitter = { emit: jest.fn(), emitAsync: jest.fn() };
  const ticketRepository = {
    findByOrder: jest.fn().mockResolvedValue([{ id: "t1", readyAt: null, lines: [{ orderItemId: "i0" }] }]),
    clearReady: jest.fn(),
    markReady: jest.fn(),
  };
  const usecase = new AdvanceOrderItemStatusUsecase(
    orderRepository as any,
    { record: jest.fn() } as any,
    inventoryService as any,
    eventEmitter as any,
    ticketRepository as any
  );
  return { usecase, orderRepository, inventoryService, eventEmitter, ticketRepository };
}

describe("AdvanceOrderItemStatusUsecase — undo a start", () => {
  it("should give the stock back and drop the order to ACCEPTED when nothing else is cooking", async () => {
    // Arrange
    const { usecase, orderRepository, inventoryService, eventEmitter } = setup(
      [OrderItemStatus.PREPARING, OrderItemStatus.PENDING],
      OrderStatus.PREPARING
    );

    // Act
    await usecase.execute("o1", "i0", { status: OrderItemStatus.PENDING }, authEntity);

    // Assert
    expect(orderRepository.updateItemStatus).toHaveBeenCalledWith(
      "i0",
      OrderItemStatus.PENDING,
      expect.objectContaining({ from: OrderItemStatus.PREPARING })
    );
    expect(inventoryService.restoreForItem).toHaveBeenCalledWith("i0", "b1", expect.anything());
    expect(orderRepository.update).toHaveBeenCalledWith("o1", expect.objectContaining({ status: OrderStatus.ACCEPTED }), expect.anything());
    expect(eventEmitter.emit).toHaveBeenCalledWith("kitchen.ticket.updated", expect.objectContaining({ id: "t1" }));
  });

  it("should keep the order PREPARING while another line is still cooking", async () => {
    // Arrange
    const { usecase, orderRepository } = setup([OrderItemStatus.PREPARING, OrderItemStatus.PREPARING], OrderStatus.PREPARING);

    // Act
    await usecase.execute("o1", "i0", { status: OrderItemStatus.PENDING }, authEntity);

    // Assert
    expect(orderRepository.update).not.toHaveBeenCalled();
  });

  it("should refuse to undo a line that is already plated", async () => {
    // Arrange
    const { usecase, inventoryService } = setup([OrderItemStatus.READY], OrderStatus.READY);

    // Act & Assert
    await expect(usecase.execute("o1", "i0", { status: OrderItemStatus.PENDING }, authEntity)).rejects.toBeDefined();
    expect(inventoryService.restoreForItem).not.toHaveBeenCalled();
  });

  it("staff marking a combo ready counts every station's ticket for it as done", async () => {
    const { usecase, ticketRepository } = setup([OrderItemStatus.PREPARING], OrderStatus.PREPARING, true);
    await usecase.execute("o1", "i0", { status: OrderItemStatus.READY }, authEntity);
    expect(ticketRepository.markReady).toHaveBeenCalledWith("t1", expect.any(Date), expect.anything());
  });

  it("should refuse to undo a paid or split-billed dish", async () => {
    const { usecase, orderRepository } = setup([OrderItemStatus.SERVED], OrderStatus.UNPAID);
    orderRepository.hasBilledItems.mockResolvedValue(true);
    await expect(usecase.execute("o1", "i0", { status: OrderItemStatus.READY }, authEntity)).rejects.toThrow(/paid/i);
    expect(orderRepository.updateItemStatus).not.toHaveBeenCalled();
  });
});
