import { KitchenStation } from "@prisma/client";
import { IKitchenTicket } from "../../interfaces/kitchen-ticket.interface";
import { stationReady, stationsWaiting } from "../combo-ticket.util";

const ticket = (number: number, station: KitchenStation, qtyDelta: number, ready = false): IKitchenTicket =>
  ({
    id: `t${number}`,
    number,
    station,
    readyAt: ready ? new Date() : null,
    lines: [{ orderItemId: "i1", qtyDelta }],
  }) as unknown as IKitchenTicket;

describe("combo station readiness", () => {
  it("waits for a station that has not tapped Ready", () => {
    expect(stationsWaiting([ticket(1, KitchenStation.KITCHEN, 1, true), ticket(2, KitchenStation.BAR, 1)], "i1")).toBe(true);
  });

  it("is done once every station's newest ticket is ready", () => {
    expect(stationsWaiting([ticket(1, KitchenStation.KITCHEN, 1, true), ticket(2, KitchenStation.BAR, 1, true)], "i1")).toBe(false);
  });

  it("looks at the newest ticket, not older ones of a merged repeat", () => {
    const tickets = [ticket(1, KitchenStation.KITCHEN, 1), ticket(3, KitchenStation.KITCHEN, 1, true)];
    expect(stationReady(tickets, "i1", KitchenStation.KITCHEN)).toBe(true);
  });

  it("ignores a station whose plates were all voided", () => {
    const tickets = [ticket(1, KitchenStation.BAR, 1), ticket(2, KitchenStation.BAR, -1)];
    expect(stationsWaiting(tickets, "i1")).toBe(false);
  });
});
