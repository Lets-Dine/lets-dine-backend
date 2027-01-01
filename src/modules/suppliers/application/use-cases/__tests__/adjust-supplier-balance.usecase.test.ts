import { Test, TestingModule } from "@nestjs/testing";
import { BadRequestException } from "../../../../../common/exceptions";
import { buildAuthEntity } from "../../../../../common/testing";
import { AuditLogService } from "../../../../audit-logs/application/audit-log.service";
import { SuppliersRepository } from "../../../domain/repositories/suppliers.repository";
import { AdjustSupplierBalanceUsecase } from "../adjust-supplier-balance.usecase";

const authUser = buildAuthEntity();
const input = (over = {}) => ({ supplier: "ram traders", balance: 0, note: "Opening balance", ...over });

describe("AdjustSupplierBalanceUsecase", () => {
  let usecase: AdjustSupplierBalanceUsecase;
  let repo: jest.Mocked<SuppliersRepository>;
  let audit: { record: jest.Mock };

  beforeEach(async () => {
    audit = { record: jest.fn() };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdjustSupplierBalanceUsecase,
        { provide: AuditLogService, useValue: audit },
        {
          provide: SuppliersRepository,
          useValue: {
            findSupplierByName: jest.fn().mockResolvedValue(null),
            // Owed 3000: 5000 on credit, 2000 paid.
            findDeliveryStats: jest
              .fn()
              .mockResolvedValue(
                new Map([["ram traders", { name: "Ram Traders", deliveries: 2, spent: 9000, credit: 5000, lastDeliveryAt: null }]])
              ),
            findPaidTotals: jest.fn().mockResolvedValue(new Map([["ram traders", 2000]])),
            transaction: jest.fn((fn: (tx: unknown) => unknown) => fn("tx")),
            createAdjustment: jest.fn().mockResolvedValue({ id: "a1" }),
            createPayment: jest.fn(),
          },
        },
      ],
    }).compile();
    usecase = module.get(AdjustSupplierBalanceUsecase);
    repo = module.get(SuppliersRepository);
  });

  // Balance is 3000 to pay throughout (5000 on credit, 2000 paid); `amount` is what comes off it.
  it("resets to zero, audited, with no cash-book payment", async () => {
    await usecase.execute(input({ balance: 0 }), authUser);
    expect(repo.createAdjustment).toHaveBeenCalledWith(expect.objectContaining({ supplier: "Ram Traders", amount: 3000 }), "tx");
    expect(repo.createPayment).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: "supplier_balance_adjusted", detail: expect.stringContaining("to pay to nothing") }),
      authUser,
      "tx"
    );
  });

  it("sets an exact amount to pay, up or down", async () => {
    await usecase.execute(input({ balance: 50000 }), authUser);
    expect(repo.createAdjustment).toHaveBeenCalledWith(expect.objectContaining({ amount: -47000 }), "tx");
  });

  it("sets an amount to collect, past zero", async () => {
    await usecase.execute(input({ balance: -1000 }), authUser);
    expect(repo.createAdjustment).toHaveBeenCalledWith(expect.objectContaining({ amount: 4000 }), "tx");
  });

  it("moves from the real balance when the supplier already owes us", async () => {
    // 5000 on credit, 5500 paid: 500 to collect. Setting 200 to pay adds 700.
    repo.findPaidTotals.mockResolvedValue(new Map([["ram traders", 5500]]));
    await usecase.execute(input({ balance: 200 }), authUser);
    expect(repo.createAdjustment).toHaveBeenCalledWith(expect.objectContaining({ amount: -700 }), "tx");
  });

  it("refuses to set the balance it already has", async () => {
    await expect(usecase.execute(input({ balance: 3000 }), authUser)).rejects.toThrow(BadRequestException);
    expect(repo.createAdjustment).not.toHaveBeenCalled();
  });
});
