import { IComboComponent, IDish } from "../interfaces/dish.interface";

/** The parts of a combo as an order line freezes them: per one combo, so the line's quantity multiplies them. */
export type ComboSnapshotPart = {
  slot?: number;
  dishId: string;
  name: string;
  quantity: number;
  station: IComboComponent["station"];
  variantId?: string | null;
  variantName?: string | null;
  addOnIds?: string[];
  addOnNames?: string[];
};

export const comboSnapshot = (parts: IComboComponent[]): ComboSnapshotPart[] =>
  parts.map(({ slot, dishId, name, quantity, station, variantId, variantName, addOnIds, addOnNames }) => ({
    slot,
    dishId,
    name,
    quantity,
    station,
    variantId,
    variantName,
    addOnIds,
    addOnNames,
  }));

type Labelled = Pick<ComboSnapshotPart, "name" | "quantity" | "variantName" | "addOnNames">;

/** A diner's pick for one slot of alternatives. */
export type ComboChoice = { slot: number; dishId: string };

const bySlot = (parts: IComboComponent[]): Map<number, IComboComponent[]> => {
  const slots = new Map<number, IComboComponent[]>();
  for (const part of parts) slots.set(part.slot, [...(slots.get(part.slot) ?? []), part]);
  return slots;
};

/**
 * The parts an order of this combo actually contains: every fixed slot, and for each slot of alternatives the one the
 * diner picked. Null when a pick is missing, names something not in that slot, or is repeated.
 */
export function resolveCombo(parts: IComboComponent[], choices: ComboChoice[] = []): IComboComponent[] | null {
  const picked = new Map<number, string>();
  for (const choice of choices) {
    if (picked.has(choice.slot)) return null;
    picked.set(choice.slot, choice.dishId);
  }
  const resolved: IComboComponent[] = [];
  for (const [slot, options] of bySlot(parts)) {
    // Picks for a fixed slot are ignored: the bill and the till send what they know and the fixed part is the same either way.
    const chosen = options.length === 1 ? options[0] : options.find(option => option.dishId === picked.get(slot));
    if (!chosen) return null;
    resolved.push(chosen);
  }
  return resolved;
}

/** A combo can be sold while every slot has at least one option that can be made. */
export const comboAvailable = (parts: IComboComponent[] | undefined): boolean =>
  !!parts?.length && [...bySlot(parts).values()].every(options => options.some(option => option.isAvailable));

/** One part in words: "2× Momo (Chicken) + Extra cheese". */
export const comboPartLabel = (part: Labelled): string =>
  `${part.quantity}× ${part.name}${part.variantName ? ` (${part.variantName})` : ""}${part.addOnNames?.length ? ` + ${part.addOnNames.join(", ")}` : ""}`;

/** What a bill line says after the combo's name: " (2× Momo + 1× Coke)". Empty for a plain dish. */
export const comboSuffix = (parts: Labelled[] | null | undefined): string =>
  parts?.length ? ` (${parts.map(comboPartLabel).join(" + ")})` : "";

/** What a dish offers a combo part, for `validOptions`. */
export interface DishOptions {
  variants: { id: string; isAvailable: boolean }[];
  addOnIds: string[];
}

/**
 * Whether each part's choices make sense for its dish: a dish with live variants needs one of them picked (and available), a
 * dish without must not name one, and add-ons must be among those linked to that dish, each once.
 */
export function validOptions(
  parts: { dishId: string; variantId?: string | null; addOnIds?: string[] }[],
  options: Map<string, DishOptions>
): boolean {
  return parts.every(part => {
    const offered = options.get(part.dishId) ?? { variants: [], addOnIds: [] };
    const variantOk = offered.variants.length
      ? offered.variants.some(variant => variant.id === part.variantId && variant.isAvailable)
      : !part.variantId;
    const addOns = part.addOnIds ?? [];
    return variantOk && new Set(addOns).size === addOns.length && addOns.every(id => offered.addOnIds.includes(id));
  });
}

/**
 * Whether every requested part is something a combo may bundle: found, a live SINGLE dish of the
 * combo's own branch, and listed once. Nesting (a combo inside a combo) is refused here.
 */
export function validComponents(branchId: string, parts: { dishId: string }[], found: IDish[]): boolean {
  const ids = new Set(parts.map(part => part.dishId));
  return (
    ids.size === parts.length &&
    found.length === ids.size &&
    found.every(dish => dish.branchId === branchId && dish.kind === "SINGLE" && !dish.isArchived)
  );
}
