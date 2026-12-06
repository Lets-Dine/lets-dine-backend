import { Test, TestingModule } from "@nestjs/testing";
import { BadRequestException, NotFoundException } from "../../../../../common/exceptions";
import { IRestaurant } from "../../../../restaurants/domain/interfaces/restaurant.interface";
import { RestaurantRepository } from "../../../../restaurants/domain/repositories/restaurant.repository";
import { WeeklyHours } from "../../../../restaurants/domain/utils/opening-hours.util";
import { RESERVATION_ERROR_MESSAGES } from "../../../domain/constants";
import { ReservationRepository } from "../../../domain/repositories/reservation.repository";
import { CreateReservationUsecase } from "../create-reservation.usecase";

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

const allDay = [{ open: "00:00", close: "24:00" }];
const alwaysOpen: WeeklyHours = { sun: allDay, mon: allDay, tue: allDay, wed: allDay, thu: allDay, fri: allDay, sat: allDay };
const alwaysClosed: WeeklyHours = { sun: [], mon: [], tue: [], wed: [], thu: [], fri: [], sat: [] };

function buildRestaurant(overrides: Partial<IRestaurant> = {}): IRestaurant {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Newa Kitchen",
    legalName: "Newa Kitchen",
    slug: "newa-kitchen",
    tagline: "",
    description: "",
    coverImageUrl: null,
    logoUrl: null,
    currency: "NPR",
    timezone: "Asia/Kathmandu",
    serviceChargeRate: 0,
    taxRate: 0,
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
    reservationsEnabled: true,
    claimedAt: new Date(),
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function buildDto(startsAt: Date) {
  return { name: "Asha", phone: "9800000000", partySize: 2, startsAt, note: undefined };
}

describe("CreateReservationUsecase", () => {
  let usecase: CreateReservationUsecase;
  let restaurantRepository: jest.Mocked<RestaurantRepository>;
  let reservationRepository: jest.Mocked<ReservationRepository>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CreateReservationUsecase,
        { provide: RestaurantRepository, useValue: { findBySlug: jest.fn() } },
        { provide: ReservationRepository, useValue: { create: jest.fn() } },
      ],
    }).compile();

    usecase = module.get(CreateReservationUsecase);
    restaurantRepository = module.get(RestaurantRepository);
    reservationRepository = module.get(ReservationRepository);
  });

  it("rejects an unknown or inactive restaurant", async () => {
    restaurantRepository.findBySlug.mockResolvedValue(buildRestaurant({ isActive: false }));

    await expect(usecase.execute("newa-kitchen", buildDto(new Date(Date.now() + 2 * HOUR)))).rejects.toBeInstanceOf(NotFoundException);
    expect(reservationRepository.create).not.toHaveBeenCalled();
  });

  it("rejects when reservations are disabled", async () => {
    restaurantRepository.findBySlug.mockResolvedValue(buildRestaurant({ reservationsEnabled: false }));

    await expect(usecase.execute("newa-kitchen", buildDto(new Date(Date.now() + 2 * HOUR)))).rejects.toThrow(
      RESERVATION_ERROR_MESSAGES.DISABLED.message
    );
    expect(reservationRepository.create).not.toHaveBeenCalled();
  });

  it("rejects a slot with less than 30 minutes' notice", async () => {
    restaurantRepository.findBySlug.mockResolvedValue(buildRestaurant());

    await expect(usecase.execute("newa-kitchen", buildDto(new Date(Date.now() + 10 * 60_000)))).rejects.toThrow(
      RESERVATION_ERROR_MESSAGES.TOO_SOON.message
    );
  });

  it("rejects a slot more than 60 days out", async () => {
    restaurantRepository.findBySlug.mockResolvedValue(buildRestaurant());

    await expect(usecase.execute("newa-kitchen", buildDto(new Date(Date.now() + 61 * DAY)))).rejects.toThrow(
      RESERVATION_ERROR_MESSAGES.TOO_FAR.message
    );
  });

  it("rejects a slot outside the opening hours when hours are set", async () => {
    restaurantRepository.findBySlug.mockResolvedValue(buildRestaurant({ openingHours: alwaysClosed }));

    await expect(usecase.execute("newa-kitchen", buildDto(new Date(Date.now() + 2 * HOUR)))).rejects.toBeInstanceOf(BadRequestException);
    expect(reservationRepository.create).not.toHaveBeenCalled();
  });

  it("accepts a valid slot and stores it as pending for the restaurant", async () => {
    const startsAt = new Date(Date.now() + 2 * HOUR);
    restaurantRepository.findBySlug.mockResolvedValue(buildRestaurant({ openingHours: alwaysOpen }));
    reservationRepository.create.mockResolvedValue({
      id: "res-1",
      restaurantId: "11111111-1111-4111-8111-111111111111",
      name: "Asha",
      phone: "9800000000",
      partySize: 2,
      startsAt,
      note: "",
      status: "PENDING",
      token: "secret-token",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const result = await usecase.execute("newa-kitchen", buildDto(startsAt));

    expect(result.status).toBe("PENDING");
    expect(reservationRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ restaurantId: "11111111-1111-4111-8111-111111111111", partySize: 2, note: "" })
    );
  });

  it("generates an unguessable token per request", async () => {
    const startsAt = new Date(Date.now() + 2 * HOUR);
    restaurantRepository.findBySlug.mockResolvedValue(buildRestaurant());
    reservationRepository.create.mockImplementation(
      async data => ({ ...data, id: "res", status: "PENDING", createdAt: new Date(), updatedAt: new Date() }) as never
    );

    await usecase.execute("newa-kitchen", buildDto(startsAt));
    await usecase.execute("newa-kitchen", buildDto(startsAt));

    const [first, second] = reservationRepository.create.mock.calls.map(([data]) => data.token);
    expect(first).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(first).not.toBe(second);
  });
});
