import { EventEmitter2 } from "@nestjs/event-emitter";
import { Test, TestingModule } from "@nestjs/testing";
import { OrderStatus, OrderType } from "@prisma/client";
import { BadRequestException, ConflictException } from "../../../../../common/exceptions";
import { buildAuthEntity } from "../../../../../common/testing";
import { CustomerRepository } from "../../../../customers/domain/repositories/customer.repository";
import { OrderRepository } from "../../../domain/repositories/order.repository";
import { UpdateOrderCustomerUsecase } from "../update-order-customer.usecase";

const authUser = buildAuthEntity();
const guest = { name: "Sita", phone: "9800000000" };

function buildOrder(id: string, over: Record<string, unknown> = {}) {
  return {
    id,
    restaurantId: authUser.restaurantId,
    branchId: authUser.branchId,
    sessionId: "session-1",
    tableId: "table-1",
    floorId: null,
    orderType: OrderType.DINE_IN,
    status: OrderStatus.ACCEPTED,
    paidAt: null,
    customerId: null,
    ...over,
  } as any;
}

describe("UpdateOrderCustomerUsecase", () => {
  let usecase: UpdateOrderCustomerUsecase;
  let orders: jest.Mocked<OrderRepository>;
  let customers: jest.Mocked<CustomerRepository>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UpdateOrderCustomerUsecase,
        {
          provide: OrderRepository,
          useValue: {
            $transaction: jest.fn(fn => fn({})),
            findById: jest.fn(),
            findBySessionId: jest.fn(),
            lockTable: jest.fn(),
            hasBilledItems: jest.fn().mockResolvedValue(false),
            update: jest.fn(async (id: string, data: any) => buildOrder(id, data)),
          },
        },
        { provide: CustomerRepository, useValue: { upsert: jest.fn().mockResolvedValue({ id: "cust-1" }) } },
        { provide: EventEmitter2, useValue: { emit: jest.fn() } },
      ],
    }).compile();
    usecase = module.get(UpdateOrderCustomerUsecase);
    orders = module.get(OrderRepository);
    customers = module.get(CustomerRepository);
  });

  it("sets the customer on every open order of the table's visit, leaving paid ones alone", async () => {
    orders.findById.mockResolvedValue(buildOrder("a"));
    orders.findBySessionId.mockResolvedValue([buildOrder("a"), buildOrder("b"), buildOrder("c", { paidAt: new Date() })]);

    const result = await usecase.execute("a", { customer: guest }, authUser);

    expect(customers.upsert).toHaveBeenCalledTimes(1);
    expect(orders.update.mock.calls.map(c => c[0])).toEqual(["a", "b"]);
    expect(result.customerId).toBe("cust-1");
  });

  it("changes only the one order on a floor", async () => {
    orders.findById.mockResolvedValue(buildOrder("a", { tableId: null, floorId: "floor-1" }));

    await usecase.execute("a", { customer: null }, authUser);

    expect(orders.findBySessionId).not.toHaveBeenCalled();
    expect(orders.update).toHaveBeenCalledWith("a", { customerId: null }, expect.anything());
  });

  it.each([
    ["a delivery order", { orderType: OrderType.DELIVERY }],
    ["a paid order", { paidAt: new Date() }],
    ["a cancelled order", { status: OrderStatus.CANCELLED }],
  ])("refuses %s", async (_name, over) => {
    orders.findById.mockResolvedValue(buildOrder("a", over));
    await expect(usecase.execute("a", { customer: guest }, authUser)).rejects.toBeInstanceOf(BadRequestException);
    expect(orders.update).not.toHaveBeenCalled();
  });

  it("refuses once part of the bill is paid by item", async () => {
    orders.findById.mockResolvedValue(buildOrder("a"));
    orders.findBySessionId.mockResolvedValue([buildOrder("a")]);
    orders.hasBilledItems.mockResolvedValue(true);
    await expect(usecase.execute("a", { customer: guest }, authUser)).rejects.toBeInstanceOf(ConflictException);
  });
});
