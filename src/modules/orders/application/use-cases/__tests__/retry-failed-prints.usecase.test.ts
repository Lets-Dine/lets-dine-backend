import { KitchenStation, OrderStatus, OrderType } from "@prisma/client";
import { buildAuthEntity } from "../../../../../common/testing";
import { PRINT_QUEUED } from "../../kitchen-ticket.service";
import { RetryFailedPrintJobsUsecase } from "../print-jobs.usecases";

const authUser = buildAuthEntity();
const order = {
  id: "o1",
  branchId: authUser.branchId,
  restaurantId: authUser.restaurantId,
  tableId: "t1",
  floorId: null,
  orderType: OrderType.DINE_IN,
  status: OrderStatus.ACCEPTED,
};
const ticket = { id: "k1", station: KitchenStation.KITCHEN, printedAt: null, acknowledgedAt: null, readyAt: null };
const printer = { id: "p1", fullKot: true, stations: [], tableAssignment: false, tableIds: [], floorIds: [] };

function setup(over: { order?: unknown; tickets?: unknown[]; printers?: unknown[]; requeued?: string[]; carried?: string[] } = {}) {
  const createMany = jest.fn().mockResolvedValue(undefined);
  const emit = jest.fn();
  const retry = jest.fn().mockResolvedValue(over.requeued ?? []);
  const usecase = new RetryFailedPrintJobsUsecase(
    { findById: jest.fn().mockResolvedValue(over.order ?? order) } as never,
    {
      retryFailedByOrder: retry,
      unprintedTicketIdsByOrder: jest.fn().mockResolvedValue(over.carried ?? []),
      createMany,
    } as never,
    { findByOrder: jest.fn().mockResolvedValue(over.tickets ?? [ticket]), findManyByIds: jest.fn().mockResolvedValue([]) } as never,
    { findByBranch: jest.fn().mockResolvedValue(over.printers ?? [printer]) } as never,
    { emit } as never
  );
  return { usecase, createMany, emit, retry };
}

describe("RetryFailedPrintJobsUsecase", () => {
  it("routes a ticket no printer ever took to the printers as set up now, and wakes the printing PC", async () => {
    const { usecase, createMany, emit } = setup();
    await expect(usecase.execute("o1", authUser)).resolves.toEqual({ jobs: 1, held: 0 });
    expect(createMany).toHaveBeenCalledWith([{ printerId: "p1", ticketIds: ["k1"], branchId: authUser.branchId, orderId: "o1" }]);
    expect(emit).toHaveBeenCalledWith(PRINT_QUEUED, { branchId: authUser.branchId });
  });

  it("leaves a ticket a printer holds this minute to that printer, and says it is held", async () => {
    const { usecase, createMany, emit } = setup({ carried: ["k1"] });
    await expect(usecase.execute("o1", authUser)).resolves.toEqual({ jobs: 0, held: 1 });
    expect(createMany).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("does not print a ticket a kitchen screen already took", async () => {
    const { usecase, createMany } = setup({ tickets: [{ ...ticket, acknowledgedAt: new Date() }] });
    await usecase.execute("o1", authUser);
    expect(createMany).not.toHaveBeenCalled();
  });

  it("does not route slips for an order the kitchen is no longer working", async () => {
    const { usecase, createMany } = setup({ order: { ...order, status: OrderStatus.COMPLETED } });
    await expect(usecase.execute("o1", authUser)).resolves.toEqual({ jobs: 0, held: 0 });
    expect(createMany).not.toHaveBeenCalled();
  });

  it("queues nothing and says so when still no printer takes the ticket", async () => {
    const { usecase, createMany, emit } = setup({ printers: [] });
    await expect(usecase.execute("o1", authUser)).resolves.toEqual({ jobs: 0, held: 0 });
    expect(createMany).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("takes back a claim abandoned over a minute ago (a tab reloaded mid-print), not one a printer may still be on", async () => {
    const { usecase, retry } = setup();
    const before = Date.now();
    await usecase.execute("o1", authUser);
    const staleBefore = (retry.mock.calls[0] as [string, Date, Date])[2].getTime();
    expect(before - staleBefore).toBeGreaterThanOrEqual(60_000 - 50);
    expect(before - staleBefore).toBeLessThan(61_000);
  });

  it("re-queued jobs still count and wake the printing PC", async () => {
    const { usecase, emit } = setup({ requeued: ["k1"], carried: ["k1"] });
    await expect(usecase.execute("o1", authUser)).resolves.toEqual({ jobs: 1, held: 0 });
    expect(emit).toHaveBeenCalledWith(PRINT_QUEUED, { branchId: authUser.branchId });
  });
});
