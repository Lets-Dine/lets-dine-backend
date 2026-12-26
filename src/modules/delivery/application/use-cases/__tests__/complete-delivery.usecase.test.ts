import { buildAuthEntity } from "../../../../../common/testing";
import { DeliveryRepository } from "../../../domain/repositories/delivery.repository";
import { CompleteDeliveryUsecase } from "../complete-delivery.usecase";

const authUser = buildAuthEntity();
const ORDER_ID = "55555555-5555-4555-8555-555555555555";

describe("CompleteDeliveryUsecase", () => {
  describe("execute", () => {
    it("should close the open run with the cash that came back", async () => {
      // Arrange
      const repo = {
        findOpenAssignment: jest.fn().mockResolvedValue({ id: "run-1" }),
        completeAssignment: jest.fn().mockResolvedValue({ id: "run-1", status: "DELIVERED", cashCollected: 90000 }),
      };
      const usecase = new CompleteDeliveryUsecase(repo as unknown as DeliveryRepository);

      // Act
      const result = await usecase.execute(ORDER_ID, { cashCollected: 90000 }, authUser);

      // Assert
      expect(repo.findOpenAssignment).toHaveBeenCalledWith({ restaurantId: authUser.restaurantId, branchId: authUser.branchId }, ORDER_ID);
      expect(repo.completeAssignment).toHaveBeenCalledWith("run-1", 90000, authUser.sub, undefined, undefined, undefined);
      expect(result).toMatchObject({ status: "DELIVERED" });
    });

    it("should answer null when the order was sent out with no courier recorded", async () => {
      // Arrange
      const repo = { findOpenAssignment: jest.fn().mockResolvedValue(null), completeAssignment: jest.fn() };
      const usecase = new CompleteDeliveryUsecase(repo as unknown as DeliveryRepository);

      // Act
      const result = await usecase.execute(ORDER_ID, { cashCollected: 0 }, authUser);

      // Assert
      expect(result).toBeNull();
      expect(repo.completeAssignment).not.toHaveBeenCalled();
    });

    it("should keep what was paid the restaurant directly, beside the courier's cash", async () => {
      // Arrange
      const repo = {
        findOpenAssignment: jest.fn().mockResolvedValue({ id: "run-1", cashToCollect: 100000 }),
        completeAssignment: jest.fn().mockResolvedValue({ id: "run-1", status: "DELIVERED" }),
      };
      const usecase = new CompleteDeliveryUsecase(repo as unknown as DeliveryRepository);
      const tenders = [{ paymentMethodConfigId: "55555555-5555-4555-8555-555555555556", amount: 40000 }];

      // Act
      await usecase.execute(ORDER_ID, { cashCollected: 60000, tenders }, authUser);

      // Assert
      expect(repo.completeAssignment).toHaveBeenCalledWith("run-1", 60000, authUser.sub, undefined, undefined, tenders);
    });

    it("should refuse payments that add up to more than was due at the door", async () => {
      // Arrange
      const repo = {
        findOpenAssignment: jest.fn().mockResolvedValue({ id: "run-1", cashToCollect: 100000 }),
        completeAssignment: jest.fn(),
      };
      const usecase = new CompleteDeliveryUsecase(repo as unknown as DeliveryRepository);

      // Act + Assert
      await expect(usecase.execute(ORDER_ID, { cashCollected: 80000, tenders: [{ amount: 40000 }] }, authUser)).rejects.toThrow();
      expect(repo.completeAssignment).not.toHaveBeenCalled();
    });
  });
});
