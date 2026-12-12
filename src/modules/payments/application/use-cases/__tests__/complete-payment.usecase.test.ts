import { DishOffersService } from "../../../../dish-offers/application/dish-offers.service";
import { PaymentMethodResolver } from "../../../../money-accounts/application/payment-method-resolver.service";
import { Test, TestingModule } from "@nestjs/testing";
import { AuditAction, StaffRole } from "@prisma/client";
import { EventEmitter2 } from "@nestjs/event-emitter";
import { ConflictException, ForbiddenException, NotFoundException } from "../../../../../common/exceptions";
import { buildAuthEntity } from "../../../../../common/testing";
import { CustomerRepository } from "../../../../customers/domain/repositories/customer.repository";
import { AuditLogService } from "../../../../audit-logs/application/audit-log.service";
import { InventoryService } from "../../../../inventory/application/inventory.service";
import { DiningSessionService } from "../../../../dining-sessions/application/dining-session.service";
import { DiningSessionRepository } from "../../../../dining-sessions/domain/repositories/dining-session.repository";
import { AddOnRepository } from "../../../../add-ons/domain/repositories/add-on.repository";
import { DishVariantRepository } from "../../../../dish-variants/domain/repositories/dish-variant.repository";
import { DishRepository } from "../../../../dishes/domain/repositories/dish.repository";
import { LoyaltyService } from "../../../../loyalty/application/loyalty.service";
import { OrderRepository } from "../../../../orders/domain/repositories/order.repository";
import { RestaurantRepository } from "../../../../restaurants/domain/repositories/restaurant.repository";
import { PAYMENT_ERROR_MESSAGES } from "../../../domain/constants";
import { PaymentRepository } from "../../../domain/repositories/payment.repository";
import { PaymentApprovalService } from "../../payment-approval.service";
import { CompletePaymentUsecase } from "../complete-payment.usecase";

const authUser = buildAuthEntity();
const tx = { $queryRaw: jest.fn() } as any;
const session = { id: "session-1", restaurantId: authUser.restaurantId, branchId: authUser.branchId, tableId: "table-1", endedAt: null };
const restaurant = { id: authUser.restaurantId, serviceChargeRate: 0.1, taxRate: 0.13, currency: "NPR" };
const dish = { id: "dish-1", restaurantId: authUser.restaurantId, branchId: authUser.branchId, name: "Momo", price: 200 };
const requestItems = [{ dishId: "dish-1", addOnIds: [], quantity: 2 }];
const method = "CASH" as const;
const floorOrder = {
  id: "order-1",
  reference: "#1001",
  sessionId: "session-1",
  orderType: "DINE_IN",
  floorId: "floor-1",
  floorName: "3rd Floor",
  cancelledAt: null,
  paidAt: null,
  completedAt: null,
  status: "UNPAID",
  items: [{ status: "SERVED", addOns: [] }],
};

describe("CompletePaymentUsecase", () => {
  let usecase: CompletePaymentUsecase;
  let paymentRepository: jest.Mocked<PaymentRepository>;
  let diningSessionRepository: jest.Mocked<DiningSessionRepository>;
  let diningSessionService: jest.Mocked<DiningSessionService>;
  let dishRepository: jest.Mocked<DishRepository>;
  let dishVariantRepository: jest.Mocked<DishVariantRepository>;
  let addOnRepository: jest.Mocked<AddOnRepository>;
  let orderRepository: jest.Mocked<OrderRepository>;
  let restaurantRepository: jest.Mocked<RestaurantRepository>;
  let auditLogService: jest.Mocked<AuditLogService>;
  let eventEmitter: jest.Mocked<EventEmitter2>;
  let loyaltyService: jest.Mocked<LoyaltyService>;
  let customerRepository: jest.Mocked<CustomerRepository>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CompletePaymentUsecase,
        {
          provide: PaymentRepository,
          useValue: { $transaction: jest.fn(fn => fn(tx)), create: jest.fn(), billedItems: jest.fn().mockResolvedValue([]) },
        },
        { provide: DiningSessionRepository, useValue: { findById: jest.fn() } },
        { provide: DiningSessionService, useValue: { endSession: jest.fn() } },
        { provide: DishRepository, useValue: { findManyByIds: jest.fn() } },
        { provide: DishVariantRepository, useValue: { findById: jest.fn() } },
        { provide: AddOnRepository, useValue: { findManyByIds: jest.fn() } },
        {
          provide: OrderRepository,
          useValue: {
            findById: jest.fn(),
            findBySessionId: jest.fn().mockResolvedValue([]),
            update: jest.fn(),
            updateItemStatus: jest.fn(),
          },
        },
        { provide: RestaurantRepository, useValue: { findByIdForBranch: jest.fn() } },
        { provide: AuditLogService, useValue: { record: jest.fn() } },
        { provide: EventEmitter2, useValue: { emit: jest.fn() } },
        { provide: LoyaltyService, useValue: { earnForPayment: jest.fn(), planRedemption: jest.fn(), recordRedemption: jest.fn() } },
        { provide: CustomerRepository, useValue: { findById: jest.fn() } },
        { provide: PaymentApprovalService, useValue: { verify: jest.fn() } },
        {
          provide: DishOffersService,
          useValue: { pricer: jest.fn().mockResolvedValue((price: number) => ({ price, listPrice: price, offerId: null })) },
        },
        { provide: InventoryService, useValue: { consumeForItem: jest.fn() } },
        {
          provide: PaymentMethodResolver,
          useValue: {
            resolve: jest.fn(async (input: any) => ({ method: input.method, paymentMethodConfigId: null, accountId: "drawer" })),
          },
        },
      ],
    }).compile();

    usecase = module.get(CompletePaymentUsecase);
    paymentRepository = module.get(PaymentRepository);
    diningSessionRepository = module.get(DiningSessionRepository);
    diningSessionService = module.get(DiningSessionService);
    dishRepository = module.get(DishRepository);
    dishVariantRepository = module.get(DishVariantRepository);
    addOnRepository = module.get(AddOnRepository);
    orderRepository = module.get(OrderRepository);
    restaurantRepository = module.get(RestaurantRepository);
    auditLogService = module.get(AuditLogService);
    eventEmitter = module.get(EventEmitter2);
    loyaltyService = module.get(LoyaltyService);
    customerRepository = module.get(CustomerRepository);

    diningSessionRepository.findById.mockResolvedValue(session as any);
    restaurantRepository.findByIdForBranch.mockResolvedValue(restaurant as any);
    dishRepository.findManyByIds.mockResolvedValue([dish] as any);
  });

  describe("execute", () => {
    it("should charge for exactly the items the cashier sent, priced fresh off the dish", async () => {
      // Arrange
      const payment = { id: "payment-1", total: 452, currency: "NPR" };
      paymentRepository.create.mockResolvedValue(payment as any);

      // Act
      const result = await usecase.execute({ sessionId: "session-1", items: requestItems, method }, authUser);

      // Assert
      expect(result).toBe(payment);
      const [createArgs] = paymentRepository.create.mock.calls[0];
      expect(createArgs.sessionId).toBe("session-1");
      expect(createArgs.tableId).toBe("table-1");
      expect(createArgs.subtotal).toBe(400);
      expect(createArgs.items).toEqual([{ dishId: "dish-1", dishNameSnapshot: "Momo", unitPrice: 200, quantity: 2 }]);
      expect(auditLogService.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: AuditAction.payment_completed, subject: "Session session-1" }),
        authUser,
        tx
      );
      expect(diningSessionService.endSession).not.toHaveBeenCalled();
    });

    it("should earn loyalty points on the new payment inside the same transaction", async () => {
      // Arrange
      const payment = { id: "payment-1", total: 452, currency: "NPR" };
      paymentRepository.create.mockResolvedValue(payment as any);

      // Act
      await usecase.execute({ sessionId: "session-1", items: requestItems, method }, authUser);

      // Assert
      expect(loyaltyService.earnForPayment).toHaveBeenCalledWith({ ...payment, loyaltyDiscount: 0, orderId: null }, tx);
    });

    describe("who the invoice is made out to", () => {
      beforeEach(() => {
        paymentRepository.create.mockResolvedValue({ id: "payment-1" } as any);
        orderRepository.findBySessionId.mockResolvedValue([{ customerId: "customer-1", status: "UNPAID", items: [] }] as any);
        customerRepository.findById.mockResolvedValue({ id: "customer-1", name: "Sita Rai" } as any);
      });

      it("should default the buyer to the customer on the bill, with no PAN", async () => {
        await usecase.execute({ sessionId: "session-1", items: requestItems, method }, authUser);

        const [createArgs] = paymentRepository.create.mock.calls[0];
        expect(createArgs.buyerName).toBe("Sita Rai");
        expect(createArgs.buyerPan).toBeNull();
      });

      it("should keep the buyer the cashier typed instead of the customer", async () => {
        await usecase.execute(
          { sessionId: "session-1", items: requestItems, method, buyerName: "Himal Traders", buyerPan: "123456789" },
          authUser
        );

        const [createArgs] = paymentRepository.create.mock.calls[0];
        expect(createArgs.buyerName).toBe("Himal Traders");
        expect(createArgs.buyerPan).toBe("123456789");
      });
    });

    describe("variants and add-ons", () => {
      const large = { id: "variant-large", dishId: "dish-1", name: "Large", price: 350 };
      const cheese = { id: "addon-cheese", branchId: authUser.branchId, name: "Extra cheese", price: 40 };

      beforeEach(() => {
        paymentRepository.create.mockResolvedValue({ id: "payment-1" } as any);
        dishVariantRepository.findById.mockResolvedValue(large as any);
        addOnRepository.findManyByIds.mockResolvedValue([cheese] as any);
      });

      it("should charge the variant's own price instead of the dish's base price", async () => {
        await usecase.execute(
          { sessionId: "session-1", items: [{ dishId: "dish-1", variantId: "variant-large", addOnIds: [], quantity: 2 }], method },
          authUser
        );

        const [createArgs] = paymentRepository.create.mock.calls[0];
        expect(createArgs.items).toEqual([{ dishId: "dish-1", dishNameSnapshot: "Momo · Large", unitPrice: 350, quantity: 2 }]);
        expect(createArgs.subtotal).toBe(700);
      });

      it("should add each add-on's price on top of the dish", async () => {
        await usecase.execute(
          { sessionId: "session-1", items: [{ dishId: "dish-1", addOnIds: ["addon-cheese"], quantity: 1 }], method },
          authUser
        );

        const [createArgs] = paymentRepository.create.mock.calls[0];
        expect(createArgs.items).toEqual([{ dishId: "dish-1", dishNameSnapshot: "Momo + Extra cheese", unitPrice: 240, quantity: 1 }]);
      });

      it("should stack variant and add-ons, and keep the same dish with different choices as separate lines", async () => {
        await usecase.execute(
          {
            sessionId: "session-1",
            items: [
              { dishId: "dish-1", variantId: "variant-large", addOnIds: ["addon-cheese"], quantity: 1 },
              { dishId: "dish-1", addOnIds: [], quantity: 1 },
            ],
            method,
          },
          authUser
        );

        const [createArgs] = paymentRepository.create.mock.calls[0];
        expect(createArgs.items.map(item => item.unitPrice)).toEqual([390, 200]);
        expect(createArgs.subtotal).toBe(590);
      });

      it("should refuse a variant that belongs to a different dish", async () => {
        dishVariantRepository.findById.mockResolvedValue({ ...large, dishId: "dish-2" } as any);

        await expect(
          usecase.execute(
            { sessionId: "session-1", items: [{ dishId: "dish-1", variantId: "variant-large", addOnIds: [], quantity: 1 }], method },
            authUser
          )
        ).rejects.toBeInstanceOf(NotFoundException);
        expect(paymentRepository.create).not.toHaveBeenCalled();
      });

      it("should refuse an add-on from another branch", async () => {
        addOnRepository.findManyByIds.mockResolvedValue([{ ...cheese, branchId: "other-branch" }] as any);

        await expect(
          usecase.execute(
            { sessionId: "session-1", items: [{ dishId: "dish-1", addOnIds: ["addon-cheese"], quantity: 1 }], method },
            authUser
          )
        ).rejects.toBeInstanceOf(NotFoundException);
      });
    });

    it("should charge a table payment to the customer its session's orders were placed under", async () => {
      // Arrange
      orderRepository.findBySessionId.mockResolvedValue([
        { customerId: null, items: [] },
        { customerId: "customer-1", items: [] },
      ] as any);
      paymentRepository.create.mockResolvedValue({ id: "payment-1" } as any);

      // Act
      await usecase.execute({ sessionId: "session-1", items: requestItems, method }, authUser);

      // Assert
      expect(paymentRepository.create.mock.calls[0][0].customerId).toBe("customer-1");
    });

    describe("choosing the customer (customerId)", () => {
      const customerUuid = "7f2c1a52-5c2c-4a0b-9d0e-0d6f6a7b8c9d";

      it("should charge the picked customer instead of the one the orders were placed under, and say so in the audit log", async () => {
        orderRepository.findBySessionId.mockResolvedValue([{ customerId: "customer-1", items: [] }] as any);
        customerRepository.findById.mockResolvedValue({ id: customerUuid, name: "Anita" } as any);
        paymentRepository.create.mockResolvedValue({ id: "payment-1", total: 1, currency: "NPR", method } as any);

        await usecase.execute({ sessionId: "session-1", items: requestItems, method, customerId: customerUuid }, authUser);

        expect(customerRepository.findById).toHaveBeenCalledWith(customerUuid, authUser.restaurantId, { tx });
        expect(paymentRepository.create.mock.calls[0][0].customerId).toBe(customerUuid);
        expect(auditLogService.record.mock.calls[0][0].detail).toContain("customer changed to Anita");
      });

      it("should spend points for the picked customer, not the one on the orders", async () => {
        orderRepository.findBySessionId.mockResolvedValue([{ customerId: "customer-1", items: [] }] as any);
        customerRepository.findById.mockResolvedValue({ id: customerUuid, name: "Anita" } as any);
        loyaltyService.planRedemption.mockResolvedValue(100);
        paymentRepository.create.mockResolvedValue({ id: "payment-1", total: 1, currency: "NPR", method } as any);

        await usecase.execute(
          { sessionId: "session-1", items: requestItems, method, customerId: customerUuid, redeemPoints: 10 },
          authUser
        );

        expect(loyaltyService.planRedemption.mock.calls[0][0].customerId).toBe(customerUuid);
        expect(loyaltyService.recordRedemption.mock.calls[0][0].customerId).toBe(customerUuid);
      });

      it("should take the bill off its customer when null is sent", async () => {
        orderRepository.findBySessionId.mockResolvedValue([{ customerId: "customer-1", items: [] }] as any);
        paymentRepository.create.mockResolvedValue({ id: "payment-1", total: 1, currency: "NPR", method } as any);

        await usecase.execute({ sessionId: "session-1", items: requestItems, method, customerId: null }, authUser);

        expect(customerRepository.findById).not.toHaveBeenCalled();
        expect(paymentRepository.create.mock.calls[0][0].customerId).toBeNull();
      });

      it("should refuse a customer that isn't this restaurant's, before charging anything", async () => {
        customerRepository.findById.mockResolvedValue(null);

        await expect(
          usecase.execute({ sessionId: "session-1", items: requestItems, method, customerId: customerUuid }, authUser)
        ).rejects.toThrow(NotFoundException);
        expect(paymentRepository.create).not.toHaveBeenCalled();
      });
    });

    it("should leave the payment's customer null when nobody on the visit gave a number", async () => {
      paymentRepository.create.mockResolvedValue({ id: "payment-1" } as any);

      await usecase.execute({ sessionId: "session-1", items: requestItems, method }, authUser);

      expect(paymentRepository.create.mock.calls[0][0].customerId).toBeNull();
    });

    it("should hand the session off to the shared end-session service when asked", async () => {
      // Arrange
      paymentRepository.create.mockResolvedValue({ id: "payment-1", total: 452, currency: "NPR" } as any);

      // Act
      await usecase.execute({ sessionId: "session-1", items: requestItems, method, endSession: true }, authUser);

      // Assert
      expect(diningSessionService.endSession).toHaveBeenCalledWith(session, authUser, tx, { paid: true });
    });

    it("should throw NotFoundException when the session isn't this restaurant's", async () => {
      // Arrange
      diningSessionRepository.findById.mockResolvedValue(null);

      // Act & Assert
      await expect(usecase.execute({ sessionId: "session-1", items: requestItems, method }, authUser)).rejects.toThrow(
        new NotFoundException(PAYMENT_ERROR_MESSAGES.SESSION_NOT_FOUND)
      );
    });

    it("should throw ConflictException when the session has already ended", async () => {
      // Arrange
      diningSessionRepository.findById.mockResolvedValue({ ...session, endedAt: new Date() } as any);

      // Act & Assert
      await expect(usecase.execute({ sessionId: "session-1", items: requestItems, method }, authUser)).rejects.toThrow(
        new ConflictException(PAYMENT_ERROR_MESSAGES.SESSION_ALREADY_ENDED)
      );
    });

    it("should throw NotFoundException when a charged dish isn't on this restaurant's menu", async () => {
      // Arrange
      dishRepository.findManyByIds.mockResolvedValue([]);

      // Act & Assert
      await expect(usecase.execute({ sessionId: "session-1", items: requestItems, method }, authUser)).rejects.toThrow(NotFoundException);
    });

    it("should persist the method and pass the discount through to the totals", async () => {
      // Arrange
      paymentRepository.create.mockResolvedValue({ id: "payment-1", total: 402, currency: "NPR" } as any);

      // Act
      await usecase.execute({ sessionId: "session-1", items: requestItems, method: "CARD", discount: 50 }, authUser);

      // Assert — the discount comes off the subtotal (400 - 50 = 350) before service (35) and tax (50) are computed.
      const [createArgs] = paymentRepository.create.mock.calls[0];
      expect(createArgs.method).toBe("CARD");
      expect(createArgs.discount).toBe(50);
      expect(createArgs.total).toBe(350 + 35 + 50);
    });

    it("should ask for a manager's approval when a role without payments:discount tries to discount", async () => {
      // Arrange
      const staffUser = buildAuthEntity({ role: StaffRole.STAFF });
      orderRepository.findBySessionId.mockResolvedValue([
        { status: "PENDING", items: [{ dishId: "dish-1", variantId: null, addOns: [], quantity: 2, status: "PENDING" }] },
      ] as any);

      // Act & Assert
      await expect(usecase.execute({ sessionId: "session-1", items: requestItems, method, discount: 50 }, staffUser)).rejects.toThrow(
        new ForbiddenException({ ...PAYMENT_ERROR_MESSAGES.APPROVAL_REQUIRED, detail: { reasons: ["discount"], sessionId: "session-1" } })
      );
    });

    it("should throw ConflictException when the discount exceeds the bill", async () => {
      // Act & Assert
      await expect(usecase.execute({ sessionId: "session-1", items: requestItems, method, discount: 100000 }, authUser)).rejects.toThrow(
        new ConflictException(PAYMENT_ERROR_MESSAGES.DISCOUNT_EXCEEDS_TOTAL)
      );
    });

    describe("redeeming loyalty points (redeemPoints)", () => {
      const CUSTOMER_ID = "customer-1";

      beforeEach(() => {
        paymentRepository.create.mockResolvedValue({ id: "payment-1" } as any);
        // The order's own lines match what is charged, so plain staff are not asked to get anyone's approval for it.
        orderRepository.findBySessionId.mockResolvedValue([
          {
            customerId: CUSTOMER_ID,
            status: "PENDING",
            items: [{ dishId: "dish-1", variantId: null, addOns: [], quantity: 2, unitPrice: 200, status: "PENDING" }],
          },
        ] as any);
        loyaltyService.planRedemption.mockResolvedValue(100);
      });

      it("should let plain staff redeem: points are not a manual discount, so payments:discount is not needed", async () => {
        // Arrange
        const staffUser = buildAuthEntity({ role: StaffRole.STAFF });

        // Act
        await usecase.execute({ sessionId: "session-1", items: requestItems, method, redeemPoints: 200 }, staffUser);

        // Assert
        expect(loyaltyService.planRedemption).toHaveBeenCalledWith(
          { restaurantId: staffUser.restaurantId, customerId: CUSTOMER_ID, points: 200, discountableBase: 400 },
          tx
        );
      });

      it("should take the points' value off the bill, snapshot it and record the spend after the payment exists", async () => {
        // Act
        await usecase.execute({ sessionId: "session-1", items: requestItems, method, redeemPoints: 200 }, authUser);

        // Assert — 400 subtotal less 100 from points = 300, then service (30) and tax (42.9 → 43).
        const [createArgs] = paymentRepository.create.mock.calls[0];
        expect(createArgs.discount).toBe(100);
        expect(createArgs.loyaltyDiscount).toBe(100);
        expect(createArgs.customerId).toBe(CUSTOMER_ID);
        expect(loyaltyService.recordRedemption).toHaveBeenCalledWith(
          expect.objectContaining({ paymentId: "payment-1", customerId: CUSTOMER_ID, points: 200 }),
          tx
        );
        expect(loyaltyService.earnForPayment).toHaveBeenCalledWith(expect.objectContaining({ loyaltyDiscount: 100 }), tx);
      });

      it("should add points to a manual discount and cap against the subtotal left after that discount", async () => {
        // Act
        await usecase.execute({ sessionId: "session-1", items: requestItems, method, discount: 50, redeemPoints: 200 }, authUser);

        // Assert
        expect(loyaltyService.planRedemption).toHaveBeenCalledWith(expect.objectContaining({ discountableBase: 350 }), tx);
        const [createArgs] = paymentRepository.create.mock.calls[0];
        expect(createArgs.discount).toBe(150);
        expect(createArgs.loyaltyDiscount).toBe(100);
      });

      it("should not redeem or record anything when no points are sent", async () => {
        // Act
        await usecase.execute({ sessionId: "session-1", items: requestItems, method }, authUser);

        // Assert
        expect(loyaltyService.planRedemption).not.toHaveBeenCalled();
        expect(loyaltyService.recordRedemption).not.toHaveBeenCalled();
        expect(paymentRepository.create.mock.calls[0][0].loyaltyDiscount).toBe(0);
      });

      it("should charge nothing when the service refuses the redemption", async () => {
        // Arrange
        loyaltyService.planRedemption.mockRejectedValue(new ConflictException({ key: "X", message: "over the cap" }));

        // Act & Assert
        await expect(
          usecase.execute({ sessionId: "session-1", items: requestItems, method, redeemPoints: 9999 }, authUser)
        ).rejects.toThrow(ConflictException);
        expect(paymentRepository.create).not.toHaveBeenCalled();
        expect(loyaltyService.recordRedemption).not.toHaveBeenCalled();
      });
    });

    describe("a floor order's own bill (orderId)", () => {
      beforeEach(() => {
        orderRepository.findById.mockResolvedValue(floorOrder as any);
        paymentRepository.create.mockResolvedValue({ id: "payment-1", total: 452, currency: "NPR" } as any);
      });

      it("should mark exactly that order paid and completed, never the whole session", async () => {
        // Arrange
        orderRepository.update.mockResolvedValue({ ...floorOrder, status: "COMPLETED", paidAt: new Date() } as any);

        // Act
        await usecase.execute({ sessionId: "session-1", orderId: "order-1", items: requestItems, method }, authUser);

        // Assert
        const [orderId, patch] = orderRepository.update.mock.calls[0];
        expect(orderId).toBe("order-1");
        expect(patch).toEqual(expect.objectContaining({ status: "COMPLETED", paidAt: expect.any(Date), completedAt: expect.any(Date) }));
        expect(eventEmitter.emit).toHaveBeenCalledWith("order.updated", expect.objectContaining({ status: "COMPLETED" }));
        expect(diningSessionService.endSession).not.toHaveBeenCalled();
      });

      it("should tell loyalty which order the bill was for, so the diner can be shown what it earned", async () => {
        // Arrange
        orderRepository.update.mockResolvedValue({ ...floorOrder, status: "COMPLETED", paidAt: new Date() } as any);

        // Act
        await usecase.execute({ sessionId: "session-1", orderId: "order-1", items: requestItems, method }, authUser);

        // Assert
        expect(loyaltyService.earnForPayment).toHaveBeenCalledWith(expect.objectContaining({ id: "payment-1", orderId: "order-1" }), tx);
      });

      it("should charge a floor payment to that order's own customer", async () => {
        orderRepository.findById.mockResolvedValue({ ...floorOrder, customerId: "customer-2" } as any);
        orderRepository.update.mockResolvedValue({ ...floorOrder, status: "COMPLETED", paidAt: new Date() } as any);

        await usecase.execute({ sessionId: "session-1", orderId: "order-1", items: requestItems, method }, authUser);

        expect(paymentRepository.create.mock.calls[0][0].customerId).toBe("customer-2");
      });

      it("should ignore endSession when scoped to one order — a floor order never fast-forwards its siblings", async () => {
        // Arrange
        orderRepository.update.mockResolvedValue({ ...floorOrder, status: "COMPLETED", paidAt: new Date() } as any);

        // Act
        await usecase.execute({ sessionId: "session-1", orderId: "order-1", items: requestItems, method, endSession: true }, authUser);

        // Assert
        expect(diningSessionService.endSession).not.toHaveBeenCalled();
      });

      it("should not complete the order yet when paying ahead of the kitchen", async () => {
        // Arrange — only one of two items has been served so far.
        const halfServed = {
          ...floorOrder,
          items: [
            { status: "SERVED", addOns: [] },
            { status: "PREPARING", addOns: [] },
          ],
        };
        orderRepository.findById.mockResolvedValue(halfServed as any);
        orderRepository.update.mockResolvedValue({ ...halfServed, paidAt: new Date() } as any);

        // Act
        await usecase.execute({ sessionId: "session-1", orderId: "order-1", items: requestItems, method }, authUser);

        // Assert — paidAt is set, but status/completedAt stay put until the kitchen actually finishes.
        const [, patch] = orderRepository.update.mock.calls[0];
        expect(patch).toEqual(expect.objectContaining({ status: "PREPARING", paidAt: expect.any(Date), completedAt: null }));
      });

      it("should hand a paid pickup's unfinished lines over and complete it", async () => {
        // Arrange — a pickup paid while its one line is still pending in the kitchen.
        const pickup = { ...floorOrder, orderType: "PICKUP", items: [{ id: "item-1", status: "PENDING", addOns: [] }] };
        orderRepository.findById.mockResolvedValue(pickup as any);
        orderRepository.updateItemStatus.mockResolvedValue({ ...pickup, items: [{ id: "item-1", status: "SERVED" }] } as any);
        orderRepository.update.mockImplementation(async (_id, patch) => ({ ...pickup, ...patch }) as any);

        // Act
        await usecase.execute({ sessionId: "session-1", orderId: "order-1", items: requestItems, method }, authUser);

        // Assert
        expect(orderRepository.updateItemStatus).toHaveBeenCalledWith("item-1", "SERVED", { tx });
        const [, patch] = orderRepository.update.mock.calls[0];
        expect(patch).toEqual(expect.objectContaining({ status: "COMPLETED", paidAt: expect.any(Date), completedAt: expect.any(Date) }));
      });

      it("should refuse a delivery here — its money is taken when the courier run is settled", async () => {
        orderRepository.findById.mockResolvedValue({ ...floorOrder, orderType: "DELIVERY" } as any);

        await expect(
          usecase.execute({ sessionId: "session-1", orderId: "order-1", items: requestItems, method }, authUser)
        ).rejects.toBeInstanceOf(ConflictException);
        expect(paymentRepository.create).not.toHaveBeenCalled();
      });

      it("should throw NotFoundException when the order isn't on this session", async () => {
        // Arrange
        orderRepository.findById.mockResolvedValue({ ...floorOrder, sessionId: "some-other-session" } as any);

        // Act & Assert
        await expect(
          usecase.execute({ sessionId: "session-1", orderId: "order-1", items: requestItems, method }, authUser)
        ).rejects.toThrow(new NotFoundException(PAYMENT_ERROR_MESSAGES.ORDER_NOT_FOUND));
      });

      it("should throw ConflictException when the order is a table order and the table is still open, which settles with its table", async () => {
        // Arrange
        orderRepository.findById.mockResolvedValue({ ...floorOrder, floorId: null, floorName: null, tableId: "table-1" } as any);

        // Act & Assert
        await expect(
          usecase.execute({ sessionId: "session-1", orderId: "order-1", items: requestItems, method }, authUser)
        ).rejects.toThrow(new ConflictException(PAYMENT_ERROR_MESSAGES.ORDER_NOT_FLOOR));
      });

      it("should bill a quick sale with no table or floor on its own, the same as a floor order", async () => {
        // Arrange
        orderRepository.findById.mockResolvedValue({ ...floorOrder, floorId: null, floorName: null, tableId: null } as any);

        // Act & Assert
        await expect(
          usecase.execute({ sessionId: "session-1", orderId: "order-1", items: requestItems, method }, authUser)
        ).resolves.toBeDefined();
      });

      it("should throw ConflictException when the order is already paid", async () => {
        // Arrange
        orderRepository.findById.mockResolvedValue({ ...floorOrder, paidAt: new Date() } as any);

        // Act & Assert
        await expect(
          usecase.execute({ sessionId: "session-1", orderId: "order-1", items: requestItems, method }, authUser)
        ).rejects.toThrow(new ConflictException(PAYMENT_ERROR_MESSAGES.ORDER_ALREADY_PAID));
      });
    });
  });
});
