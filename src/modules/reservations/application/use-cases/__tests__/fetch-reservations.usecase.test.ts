import { Test, TestingModule } from "@nestjs/testing";
import { buildAuthEntity } from "../../../../../common/testing";
import { IReservation } from "../../../domain/interfaces/reservation.interface";
import { ReservationRepository } from "../../../domain/repositories/reservation.repository";
import { FetchReservationsUsecase } from "../fetch-reservations.usecase";

const authUser = buildAuthEntity();

describe("FetchReservationsUsecase", () => {
  let usecase: FetchReservationsUsecase;
  let reservationRepository: jest.Mocked<ReservationRepository>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [FetchReservationsUsecase, { provide: ReservationRepository, useValue: { fetchAll: jest.fn() } }],
    }).compile();

    usecase = module.get(FetchReservationsUsecase);
    reservationRepository = module.get(ReservationRepository);
  });

  it("strips the diner's token from every row", async () => {
    const row: IReservation = {
      id: "res-1",
      restaurantId: authUser.restaurantId,
      name: "Asha",
      phone: "9800000000",
      partySize: 2,
      startsAt: new Date(Date.now() + 3 * 60 * 60_000),
      note: "",
      status: "PENDING",
      token: "secret-token",
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    reservationRepository.fetchAll.mockResolvedValue({ rows: [row], count: 1 });

    const result = await usecase.execute({ returnData: true, returnCount: true }, authUser);

    expect(result.count).toBe(1);
    expect(result.rows[0]).not.toHaveProperty("token");
    expect(result.rows[0].id).toBe("res-1");
  });
});
