import { Test, TestingModule } from "@nestjs/testing";
import { ReservationStatus } from "@prisma/client";
import { ConflictException, NotFoundException } from "../../../../../common/exceptions";
import { IReservationWithRestaurant } from "../../../domain/interfaces/reservation.interface";
import { ReservationRepository } from "../../../domain/repositories/reservation.repository";
import { CancelPublicReservationUsecase } from "../cancel-public-reservation.usecase";
import { FetchPublicReservationUsecase } from "../fetch-public-reservation.usecase";

const HOUR = 60 * 60_000;

function buildReservation(overrides: Partial<IReservationWithRestaurant> = {}): IReservationWithRestaurant {
  return {
    id: "res-1",
    restaurantId: "rest-1",
    name: "Asha",
    phone: "9800000000",
    partySize: 4,
    startsAt: new Date(Date.now() + 3 * HOUR),
    note: "window seat",
    status: "PENDING",
    token: "secret-token",
    createdAt: new Date(),
    updatedAt: new Date(),
    restaurant: { name: "Newa Kitchen", slug: "newa-kitchen", phone: "014000000", timezone: "Asia/Kathmandu" },
    ...overrides,
  };
}

describe("FetchPublicReservationUsecase", () => {
  let usecase: FetchPublicReservationUsecase;
  let reservationRepository: jest.Mocked<ReservationRepository>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FetchPublicReservationUsecase,
        { provide: ReservationRepository, useValue: { findByToken: jest.fn(), updateStatusIf: jest.fn() } },
      ],
    }).compile();

    usecase = module.get(FetchPublicReservationUsecase);
    reservationRepository = module.get(ReservationRepository);
  });

  it("returns NotFound for an unknown token", async () => {
    reservationRepository.findByToken.mockResolvedValue(null);

    await expect(usecase.execute("nope")).rejects.toBeInstanceOf(NotFoundException);
  });

  it("returns only the diner-facing view, with no ids, token or guest phone", async () => {
    reservationRepository.findByToken.mockResolvedValue(buildReservation());

    const view = await usecase.execute("secret-token");

    expect(view).toEqual({
      name: "Asha",
      partySize: 4,
      startsAt: expect.any(Date),
      note: "window seat",
      status: "PENDING",
      restaurant: { name: "Newa Kitchen", slug: "newa-kitchen", phone: "014000000", timezone: "Asia/Kathmandu" },
    });
    expect(view).not.toHaveProperty("id");
    expect(view).not.toHaveProperty("token");
    expect(view).not.toHaveProperty("phone");
  });
});

describe("CancelPublicReservationUsecase", () => {
  let usecase: CancelPublicReservationUsecase;
  let reservationRepository: jest.Mocked<ReservationRepository>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CancelPublicReservationUsecase,
        { provide: ReservationRepository, useValue: { findByToken: jest.fn(), updateStatusIf: jest.fn() } },
      ],
    }).compile();

    usecase = module.get(CancelPublicReservationUsecase);
    reservationRepository = module.get(ReservationRepository);
  });

  it.each(["PENDING", "CONFIRMED"] as const)("cancels a %s request", async status => {
    reservationRepository.findByToken.mockResolvedValue(buildReservation({ status }));
    reservationRepository.updateStatusIf.mockResolvedValue({ ...buildReservation({ status: "CANCELLED" }) });

    const view = await usecase.execute("secret-token");

    expect(reservationRepository.updateStatusIf).toHaveBeenCalledWith("res-1", status, ReservationStatus.CANCELLED);
    expect(view.status).toBe("CANCELLED");
  });

  it.each(["DECLINED", "CANCELLED"] as const)("refuses to cancel a %s request with a conflict", async status => {
    reservationRepository.findByToken.mockResolvedValue(buildReservation({ status }));

    await expect(usecase.execute("secret-token")).rejects.toBeInstanceOf(ConflictException);
    expect(reservationRepository.updateStatusIf).not.toHaveBeenCalled();
  });

  it("refuses with a conflict when staff changed the status between read and write", async () => {
    reservationRepository.findByToken.mockResolvedValue(buildReservation({ status: "PENDING" }));
    reservationRepository.updateStatusIf.mockResolvedValue(null);

    await expect(usecase.execute("secret-token")).rejects.toBeInstanceOf(ConflictException);
    expect(reservationRepository.updateStatusIf).toHaveBeenCalledWith("res-1", "PENDING", ReservationStatus.CANCELLED);
  });

  it("refuses to cancel a reservation whose time has already passed", async () => {
    reservationRepository.findByToken.mockResolvedValue(buildReservation({ startsAt: new Date(Date.now() - HOUR) }));

    await expect(usecase.execute("secret-token")).rejects.toBeInstanceOf(ConflictException);
    expect(reservationRepository.updateStatusIf).not.toHaveBeenCalled();
  });

  it("returns NotFound for an unknown token", async () => {
    reservationRepository.findByToken.mockResolvedValue(null);

    await expect(usecase.execute("nope")).rejects.toBeInstanceOf(NotFoundException);
  });
});
