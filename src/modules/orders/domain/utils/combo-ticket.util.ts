import { KitchenStation } from "@prisma/client";
import { comboPartLabel } from "../../../dishes/domain/utils/combo.util";
import { IKitchenTicket } from "../interfaces/kitchen-ticket.interface";
import { IOrderItem } from "../interfaces/order.interface";
import { CurrentItem } from "./ticket-delta.util";

/** The tickets that carry this line at one station, oldest first. */
const ticketsFor = (tickets: IKitchenTicket[], itemId: string, station?: KitchenStation) =>
  tickets
    .filter(ticket => (!station || ticket.station === station) && ticket.lines.some(line => line.orderItemId === itemId))
    .sort((a, b) => a.number - b.number);

/**
 * Whether a station has finished its share of a combo line: it has quantity outstanding (adds minus voids) and the newest
 * ticket that added to it is tapped Ready. Older tickets of a merged repeat don't count — tapping a station's latest ticket
 * finishes the whole line there.
 */
export function stationReady(tickets: IKitchenTicket[], itemId: string, station: KitchenStation): boolean {
  const mine = ticketsFor(tickets, itemId, station);
  const lines = (ticket: IKitchenTicket) => ticket.lines.filter(line => line.orderItemId === itemId);
  const net = mine.reduce((sum, ticket) => sum + lines(ticket).reduce((s, line) => s + line.qtyDelta, 0), 0);
  const latest = mine.filter(ticket => lines(ticket).some(line => line.qtyDelta > 0)).pop();
  return net > 0 && !!latest?.readyAt;
}

/** Whether any station that still has this line outstanding hasn't finished it. */
export function stationsWaiting(tickets: IKitchenTicket[], itemId: string): boolean {
  const stations = new Set(ticketsFor(tickets, itemId).map(ticket => ticket.station));
  return [...stations].some(station => {
    const mine = ticketsFor(tickets, itemId, station);
    const net = mine.reduce(
      (sum, ticket) => sum + ticket.lines.filter(l => l.orderItemId === itemId).reduce((s, l) => s + l.qtyDelta, 0),
      0
    );
    return net > 0 && !stationReady(tickets, itemId, station);
  });
}

/**
 * A combo line as the passes see it: one slice per station its parts are cooked at, titled with the combo
 * and listing that station's parts ("2× Momo") where add-ons would go. Quantity and status are the line's own;
 * `stationDone` marks a slice whose station already plated it, so cancelling the line never voids food that is cooked.
 */
export function comboSlices(item: IOrderItem, tickets: IKitchenTicket[] = []): CurrentItem[] {
  const byStation = new Map<KitchenStation, string[]>();
  for (const part of item.comboSnapshot ?? []) {
    const labels = byStation.get(part.station) ?? [];
    labels.push(comboPartLabel(part));
    byStation.set(part.station, labels);
  }
  return [...byStation].map(([station, addOnNames]) => ({
    id: item.id,
    quantity: item.quantity,
    status: item.status,
    station,
    perStation: true,
    stationDone: stationReady(tickets, item.id, station),
    dishNameSnapshot: item.dishNameSnapshot,
    variantNameSnapshot: null,
    addOnNames,
    notes: item.notes,
  }));
}
