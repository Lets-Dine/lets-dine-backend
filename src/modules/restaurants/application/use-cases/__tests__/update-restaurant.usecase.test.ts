import { Test, TestingModule } from "@nestjs/testing";
import { AuditAction } from "@prisma/client";
import { BadRequestException, NotFoundException } from "../../../../../common/exceptions";
import { buildAuthEntity } from "../../../../../common/testing";
import { AuditLogService } from "../../../../audit-logs/application/audit-log.service";
import { RESTAURANT_ERROR_MESSAGES } from "../../../domain/constants";
import { IRestaurant } from "../../../domain/interfaces/restaurant.interface";
import { RestaurantRepository } from "../../../domain/repositories/restaurant.repository";
import { UpdateRestaurantUsecase } from "../update-restaurant.usecase";

const authUser = buildAuthEntity();

function buildRestaurant(overrides: Partial<IRestaurant> = {}): IRestaurant {
  return {
    id: authUser.restaurantId,
    name: "Newa Kitchen",
    legalName: "Newa Kitchen",
    slug: "newa-kitchen",
    tagline: "",
    description: "",
    coverImageUrl: null,
    logoUrl: null,
    currency: "NPR",
    timezone: "Asia/Kathmandu",
    serviceChargeRate: 0.1,
    taxRate: 0.13,
    deliveryFeeAmount: null,
    deliveryEnabled: true,
    pickupEnabled: false,
    deliveryChannel: "APP",
    whatsappNumber: null,
    autoConsumeStock: true,
    vatPanNumber: null,
    vatRegistered: false,
    addressName: null,
    latitude: null,
    longitude: null,
    googleUrl: null,
    phone: null,
    instagramUrl: null,
    facebookUrl: null,
    tiktokUrl: null,
    websiteUrl: null,
    openingHours: null,
    reservationsEnabled: false,
    claimedAt: new Date(),
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe("UpdateRestaurantUsecase", () => {
  let usecase: UpdateRestaurantUsecase;
  let restaurantRepository: jest.Mocked<RestaurantRepository>;
  let auditLogService: jest.Mocked<AuditLogService>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UpdateRestaurantUsecase,
        { provide: RestaurantRepository, useValue: { findById: jest.fn(), update: jest.fn() } },
        { provide: AuditLogService, useValue: { record: jest.fn() } },
      ],
    }).compile();

    usecase = module.get(UpdateRestaurantUsecase);
    restaurantRepository = module.get(RestaurantRepository);
    auditLogService = module.get(AuditLogService);
  });

  describe("execute", () => {
    it("should update the restaurant and record what changed", async () => {
      // Arrange
      restaurantRepository.findById.mockResolvedValue(buildRestaurant());
      restaurantRepository.update.mockResolvedValue(buildRestaurant({ serviceChargeRate: 0.05 }));

      // Act
      const result = await usecase.execute({ serviceChargeRate: 0.05 }, authUser);

      // Assert
      expect(result.serviceChargeRate).toBe(0.05);
      expect(auditLogService.record).toHaveBeenCalledWith(
        { action: AuditAction.settings_updated, subject: "Newa Kitchen", detail: "serviceChargeRate: 0.1 → 0.05" },
        authUser
      );
    });

    it("should update the delivery fee and record the change", async () => {
      // Arrange
      restaurantRepository.findById.mockResolvedValue(buildRestaurant());
      restaurantRepository.update.mockResolvedValue(buildRestaurant({ deliveryFeeAmount: 5000 }));

      // Act
      const result = await usecase.execute({ deliveryFeeAmount: 5000 }, authUser);

      // Assert
      expect(result.deliveryFeeAmount).toBe(5000);
      expect(auditLogService.record).toHaveBeenCalledWith(
        { action: AuditAction.settings_updated, subject: "Newa Kitchen", detail: "deliveryFeeAmount: — → 5000" },
        authUser
      );
    });

    it("should refuse the WhatsApp channel until a WhatsApp number is on file", async () => {
      // Arrange
      restaurantRepository.findById.mockResolvedValue(buildRestaurant());

      // Act & Assert
      await expect(usecase.execute({ deliveryChannel: "WHATSAPP" }, authUser)).rejects.toThrow(
        new BadRequestException(RESTAURANT_ERROR_MESSAGES.WHATSAPP_NUMBER_REQUIRED)
      );
      expect(restaurantRepository.update).not.toHaveBeenCalled();
    });

    it("should not record an audit entry when nothing actually changed", async () => {
      // Arrange
      restaurantRepository.findById.mockResolvedValue(buildRestaurant());
      restaurantRepository.update.mockResolvedValue(buildRestaurant());

      // Act
      await usecase.execute({ name: "Newa Kitchen" }, authUser);

      // Assert
      expect(auditLogService.record).not.toHaveBeenCalled();
    });

    it("should throw NotFoundException when the restaurant on the token is gone", async () => {
      // Arrange
      restaurantRepository.findById.mockResolvedValue(null);

      // Act & Assert
      await expect(usecase.execute({ name: "Whatever" }, authUser)).rejects.toThrow(
        new NotFoundException(RESTAURANT_ERROR_MESSAGES.NOT_FOUND)
      );
      expect(restaurantRepository.update).not.toHaveBeenCalled();
    });
  });
});
