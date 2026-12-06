import { Test, TestingModule } from "@nestjs/testing";
import { AuditAction, ReservationStatus } from "@prisma/client";
import { ConflictException, NotFoundException } from "../../../../../common/exceptions";
import { buildAuthEntity } from "../../../../../common/testing";
import { AuditLogService } from "../../../../audit-logs/application/audit-log.service";
import { IReservation } from "../../../domain/interfaces/reservation.interface";
import { ReservationRepository } from "../../../domain/repositories/reservation.repository";
import { UpdateReservationStatusUsecase } from "../update-reservation-status.usecase";

const authUser = buildAuthEntity();

function buildReservation(status: ReservationStatus): IReservation {
  return {
    id: "res-1",
    restaurantId: authUser.restaurantId,
    name: "Asha",
    phone: "9800000000",
    partySize: 4,
    startsAt: new Date(Date.now() + 3 * 60 * 60_000),
    note: "",
    status,
    token: "secret-token",
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

describe("UpdateReservationStatusUsecase", () => {
  let usecase: UpdateReservationStatusUsecase;
  let reservationRepository: jest.Mocked<ReservationRepository>;
  let auditLogService: jest.Mocked<AuditLogService>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UpdateReservationStatusUsecase,
        { provide: ReservationRepository, useValue: { findById: jest.fn(), updateStatusIf: jest.fn() } },
        { provide: AuditLogService, useValue: { record: jest.fn() } },
      ],
    }).compile();

    usecase = module.get(UpdateReservationStatusUsecase);
    reservationRepository = module.get(ReservationRepository);
    auditLogService = module.get(AuditLogService);
  });

  it("confirms a pending request and records the change", async () => {
    reservationRepository.findById.mockResolvedValue(buildReservation("PENDING"));
    reservationRepository.updateStatusIf.mockResolvedValue(buildReservation("CONFIRMED"));

    const result = await usecase.execute("res-1", { status: "CONFIRMED" }, authUser);

    expect(result.status).toBe("CONFIRMED");
    expect(result).not.toHaveProperty("token");
    expect(auditLogService.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: AuditAction.reservation_status_changed, detail: "status: PENDING → CONFIRMED" }),
      authUser
    );
  });

  it("allows a cancellation from confirmed", async () => {
    reservationRepository.findById.mockResolvedValue(buildReservation("CONFIRMED"));
    reservationRepository.updateStatusIf.mockResolvedValue(buildReservation("CANCELLED"));

    await expect(usecase.execute("res-1", { status: "CANCELLED" }, authUser)).resolves.toMatchObject({ status: "CANCELLED" });
  });

  it.each([
    ["CONFIRMED", "DECLINED"],
    ["DECLINED", "CONFIRMED"],
    ["CANCELLED", "CONFIRMED"],
  ] as const)("refuses %s -> %s with a conflict and changes nothing", async (from, to) => {
    reservationRepository.findById.mockResolvedValue(buildReservation(from));

    await expect(usecase.execute("res-1", { status: to }, authUser)).rejects.toBeInstanceOf(ConflictException);
    expect(reservationRepository.updateStatusIf).not.toHaveBeenCalled();
    expect(auditLogService.record).not.toHaveBeenCalled();
  });

  it("refuses a change that lost a race with another write, and records nothing", async () => {
    reservationRepository.findById.mockResolvedValue(buildReservation("PENDING"));
    reservationRepository.updateStatusIf.mockResolvedValue(null);

    await expect(usecase.execute("res-1", { status: "DECLINED" }, authUser)).rejects.toBeInstanceOf(ConflictException);
    expect(auditLogService.record).not.toHaveBeenCalled();
  });

  it("does not find a reservation from another restaurant", async () => {
    reservationRepository.findById.mockResolvedValue(null);

    await expect(usecase.execute("res-1", { status: "CONFIRMED" }, authUser)).rejects.toBeInstanceOf(NotFoundException);
  });
});
