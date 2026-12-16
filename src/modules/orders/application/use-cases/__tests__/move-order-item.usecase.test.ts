import { KitchenStation, OrderItemStatus, OrderStatus, OrderType, StaffRole } from "@prisma/client";
import { ConflictException, ForbiddenException } from "../../../../../common/exceptions";
import { buildAuthEntity } from "../../../../../common/testing";
import { MoveOrderItemUsecase } from "../move-order-item.usecase";

const manager = buildAuthEntity({ role: StaffRole.MANAGER, restaurantId: "r1", branchId: "b1" });
const waiter = buildAuthEntity({ role: StaffRole.STAFF, restaurantId: "r1", branchId: "b1" });

const makeTable = (id: string, name: string, currentSessionId: string | null = null) => ({
  id,
  restaurantId: "r1",
  branchId: "b1",
  name,
  capacity: 4,
  sortOrder: 0,
  isActive: true,
  currentSessionId,
});

const makeItem = (overrides: Record<string, unknown> = {}) => ({
  id: "item-1",
  orderId: "ord-1",
  dishId: "dish-1",
  dishNameSnapshot: "Momo",
  imageUrlSnapshot: null,
  variantId: null,
  variantNameSnapshot: null,
  variantPriceSnapshot: null,
  unitPrice: 20000,
  comboSnapshot: null,
  quantity: 2,
  notes: "",
  status: OrderItemStatus.PENDING,
  statusUpdatedAt: new Date("2026-12-16T10:00:00Z"),
  preparingAt: null,
  readyAt: null,
  servedAt: null,
  createdAt: new Date("2026-12-16T10:00:00Z"),
  addOns: [],
  ...overrides,
});

const makeOrder = (overrides: Record<string, unknown> = {}) => ({
  id: "ord-1",
  reference: "#1001",
  restaurantId: "r1",
  branchId: "b1",
  tableId: "t-b",
  tableName: "Table 2",
  sessionId: "sess-1",
  orderType: OrderType.DINE_IN,
  customerId: null,
  status: OrderStatus.ACCEPTED as OrderStatus,
  subtotal: 40000,
  serviceCharge: 0,
  tax: 0,
  discount: 0,
  deliveryFee: 0,
  total: 40000,
  currency: "NPR",
  acceptedAt: new Date("2026-12-16T10:01:00Z"),
  cancelledAt: null,
  cancelReason: null,
  paidAt: null,
  completedAt: null,
  createdAt: new Date("2026-12-16T10:00:00Z"),
  items: [makeItem()],
  ...overrides,
});

function harness() {
  const lockOrder: string[] = [];
  const orderRepository = {
    $transaction: jest.fn((fn: (tx: unknown) => Promise<unknown>) => fn({})),
    findById: jest.fn(),
    findLatestByTableId: jest.fn(),
    create: jest.fn(),
    update: jest.fn((_id: string, data: Record<string, unknown>) => Promise.resolve({ ...makeOrder(), ...data })),
    hasBilledItems: jest.fn().mockResolvedValue(false),
    hasWholeTablePayment: jest.fn().mockResolvedValue(false),
    reparentItem: jest.fn().mockResolvedValue(undefined),
    splitPendingItem: jest.fn().mockResolvedValue(undefined),
  };
  const diningTableRepository = {
    findById: jest.fn((id: string) =>
      Promise.resolve(id === "t-b" ? makeTable("t-b", "Table 2", "sess-1") : makeTable("t-a", "Table 1", "sess-2"))
    ),
    lockById: jest.fn((id: string) => {
      lockOrder.push(id);
      return Promise.resolve();
    }),
    update: jest.fn((id: string, data: Record<string, unknown>) => Promise.resolve({ ...makeTable(id, "Table 1"), ...data })),
  };
  const diningSessionRepository = {
    findOpenByTableId: jest.fn((id: string) =>
      Promise.resolve(id === "t-b" ? { id: "sess-1", tableId: "t-b" } : { id: "sess-2", tableId: "t-a" })
    ),
    create: jest.fn().mockResolvedValue({ id: "sess-new", tableId: "t-a" }),
  };
  const restaurantRepository = {
    findByIdForBranch: jest.fn().mockResolvedValue({ id: "r1", currency: "NPR", serviceChargeRate: 0, taxRate: 0 }),
  };
  const dishRepository = {
    findManyByIds: jest.fn().mockResolvedValue([{ id: "dish-1", station: KitchenStation.KITCHEN }]),
  };
  const kitchenTicketRepository = {
    findByOrder: jest.fn().mockResolvedValue([]),
    create: jest.fn().mockResolvedValue({ id: "kt-new" }),
  };
  const kitchenTicketService = {
    reconcile: jest.fn().mockResolvedValue([]),
    detachItem: jest.fn().mockResolvedValue(undefined),
    announce: jest.fn(),
  };
  const auditLogService = { record: jest.fn().mockResolvedValue(undefined) };
  const eventEmitter = { emit: jest.fn() };

  const usecase = new MoveOrderItemUsecase(
    orderRepository as any,
    diningTableRepository as any,
    diningSessionRepository as any,
    restaurantRepository as any,
    dishRepository as any,
    kitchenTicketRepository as any,
    kitchenTicketService as any,
    auditLogService as any,
    eventEmitter as any
  );

  return {
    usecase,
    lockOrder,
    orderRepository,
    diningTableRepository,
    diningSessionRepository,
    kitchenTicketRepository,
    kitchenTicketService,
    eventEmitter,
  };
}

describe("MoveOrderItemUsecase", () => {
  it("locks both tables in sorted order, reparents whole line, and cancels empty source order", async () => {
    const h = harness();
    const sourceOrder = makeOrder();
    const targetOrder = makeOrder({ id: "ord-2", tableId: "t-a", sessionId: "sess-2", items: [] });

    h.orderRepository.findById
      .mockResolvedValueOnce(sourceOrder) // initial
      .mockResolvedValueOnce(sourceOrder) // inside tx
      .mockResolvedValueOnce({ ...sourceOrder, items: [] }) // fresh source
      .mockResolvedValueOnce({ ...targetOrder, items: [makeItem({ orderId: "ord-2" })] }); // fresh target
    h.orderRepository.findLatestByTableId.mockResolvedValue(targetOrder);
    h.orderRepository.update
      .mockResolvedValueOnce({ ...sourceOrder, items: [], status: OrderStatus.CANCELLED })
      .mockResolvedValueOnce({ ...targetOrder, items: [makeItem({ orderId: "ord-2" })] });

    await h.usecase.execute("ord-1", "item-1", { targetTableId: "t-a" }, manager);

    expect(h.lockOrder).toEqual(["t-a", "t-b"]);
    expect(h.orderRepository.reparentItem).toHaveBeenCalledWith("item-1", "ord-2", expect.any(Object));
    expect(h.orderRepository.update).toHaveBeenNthCalledWith(
      1,
      "ord-1",
      expect.objectContaining({ status: OrderStatus.CANCELLED, cancelReason: "All items moved to Table 1" }),
      expect.any(Object)
    );
    expect(h.eventEmitter.emit).toHaveBeenCalledTimes(2);
  });

  it("blocks moving an item covered by a split bill", async () => {
    const h = harness();
    h.orderRepository.findById.mockResolvedValue(makeOrder());
    h.orderRepository.hasBilledItems.mockResolvedValue(true);

    await expect(h.usecase.execute("ord-1", "item-1", { targetTableId: "t-a" }, manager)).rejects.toThrow(ConflictException);
  });

  it("blocks moving when either session already has a whole-table payment", async () => {
    const h = harness();
    h.orderRepository.findById.mockResolvedValue(makeOrder());
    h.orderRepository.hasWholeTablePayment.mockResolvedValueOnce(false).mockResolvedValueOnce(true);

    await expect(h.usecase.execute("ord-1", "item-1", { targetTableId: "t-a" }, manager)).rejects.toThrow(ConflictException);
  });

  it("blocks non-managers from moving started items and blocks partial splits of started items", async () => {
    const h = harness();
    const preparingOrder = makeOrder({ items: [makeItem({ status: OrderItemStatus.PREPARING })] });
    h.orderRepository.findById.mockResolvedValue(preparingOrder);

    await expect(h.usecase.execute("ord-1", "item-1", { targetTableId: "t-a" }, waiter)).rejects.toThrow(ForbiddenException);
    await expect(h.usecase.execute("ord-1", "item-1", { targetTableId: "t-a", quantity: 1 }, manager)).rejects.toThrow(
      ConflictException
    );
  });

  it("detaches PREPARING item from source ticket without voiding and creates pre-acknowledged tracking ticket on target", async () => {
    const h = harness();
    const preparingItem = makeItem({ status: OrderItemStatus.PREPARING, preparingAt: new Date("2026-12-16T10:03:00Z") });
    const sourceOrder = makeOrder({ items: [preparingItem] });
    const targetOrder = makeOrder({ id: "ord-2", tableId: "t-a", sessionId: "sess-2", items: [] });

    h.orderRepository.findById
      .mockResolvedValueOnce(sourceOrder)
      .mockResolvedValueOnce(sourceOrder)
      .mockResolvedValueOnce({ ...sourceOrder, items: [] })
      .mockResolvedValueOnce({ ...targetOrder, items: [{ ...preparingItem, orderId: "ord-2" }] });
    h.orderRepository.findLatestByTableId.mockResolvedValue(targetOrder);
    h.orderRepository.update
      .mockResolvedValueOnce({ ...sourceOrder, items: [], status: OrderStatus.CANCELLED })
      .mockResolvedValueOnce({ ...targetOrder, items: [{ ...preparingItem, orderId: "ord-2" }] });

    await h.usecase.execute("ord-1", "item-1", { targetTableId: "t-a" }, manager);

    expect(h.kitchenTicketService.detachItem).toHaveBeenCalledWith("item-1", expect.any(Object));
    expect(h.kitchenTicketService.reconcile).not.toHaveBeenCalled();
    expect(h.kitchenTicketService.announce).not.toHaveBeenCalled();
    expect(h.kitchenTicketRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: "ord-2",
        station: KitchenStation.KITCHEN,
        acknowledgedAt: expect.any(Date),
      }),
      expect.any(Object)
    );
  });
});
