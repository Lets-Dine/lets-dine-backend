import { KitchenStation, OrderItemStatus } from "@prisma/client";

interface LineSnapshot {
  dishNameSnapshot: string;
  variantNameSnapshot: string | null;
  addOnNames: string[];
  notes: string;
}

/** A line the pass has already been told about (from `KitchenTicketLine`, with its ticket's station). */
export interface SentLine extends LineSnapshot {
  orderItemId: string;
  qtyDelta: number;
  station: KitchenStation;
}

/** An order line as it stands now, with the station of its dish. */
export interface CurrentItem extends LineSnapshot {
  id: string;
  quantity: number;
  status: OrderItemStatus;
  station: KitchenStation;
  /** One slice of a combo line that spans stations: tracked per (line, station) instead of per line. */
  perStation?: boolean;
  /** That station already finished its slice: treated as cooked even while the line as a whole is not. */
  stationDone?: boolean;
}

export interface TicketLineDraft extends LineSnapshot {
  orderItemId: string;
  station: KitchenStation;
  qtyDelta: number;
}

/**
 * What the pass still has to be told so that what it has been sent matches the order:
 * +n for new or added quantity, -n for removed or cancelled quantity. Empty when nothing
 * changed, so it is safe to run after every order edit.
 *
 * A READY/SERVED line is already cooked — never voided. A line that no longer exists
 * (removed down to zero) is voided from its earlier lines' snapshots, on the station
 * that first received it.
 */
export function diffTicketLines(items: CurrentItem[], sent: SentLine[]): TicketLineDraft[] {
  // Keyed per (line, station). A plain line is looked up across stations, so a dish moved to the other pass stays where it started.
  const sentByKey = new Map<string, { qty: number; first: SentLine }>();
  for (const line of sent) {
    const key = `${line.orderItemId}|${line.station}`;
    const entry = sentByKey.get(key) ?? { qty: 0, first: line };
    entry.qty += line.qtyDelta;
    sentByKey.set(key, entry);
  }
  const keysOf = (item: CurrentItem) =>
    item.perStation ? [`${item.id}|${item.station}`] : [...sentByKey.keys()].filter(key => key.startsWith(`${item.id}|`));

  const drafts: TicketLineDraft[] = [];
  for (const item of items) {
    const keys = keysOf(item).filter(key => sentByKey.has(key));
    const prior = keys.length
      ? {
          qty: keys.reduce((sum, key) => sum + (sentByKey.get(key)?.qty ?? 0), 0),
          first: (sentByKey.get(keys[0]) as { first: SentLine }).first,
        }
      : undefined;
    const have = prior?.qty ?? 0;
    for (const key of keys) sentByKey.delete(key);
    const cooked = item.status === OrderItemStatus.READY || item.status === OrderItemStatus.SERVED || !!item.stationDone;
    const want = item.stationDone ? have : item.status === OrderItemStatus.CANCELLED ? 0 : cooked ? have : item.quantity;
    if (want === have) continue;
    drafts.push({
      orderItemId: item.id,
      // Stay on the pass that first got this line, even if the dish was reassigned since.
      station: prior?.first.station ?? item.station,
      qtyDelta: want - have,
      dishNameSnapshot: item.dishNameSnapshot,
      variantNameSnapshot: item.variantNameSnapshot,
      addOnNames: item.addOnNames,
      notes: item.notes,
    });
  }

  for (const { qty, first } of sentByKey.values()) {
    if (qty <= 0) continue;
    drafts.push({
      orderItemId: first.orderItemId,
      station: first.station,
      qtyDelta: -qty,
      dishNameSnapshot: first.dishNameSnapshot,
      variantNameSnapshot: first.variantNameSnapshot,
      addOnNames: first.addOnNames,
      notes: first.notes,
    });
  }
  return drafts;
}
