import { DishKind } from "@prisma/client";
import { BadRequestException } from "../../../../common/exceptions";
import { IComboComponent, IDish } from "../../../dishes/domain/interfaces/dish.interface";
import { ComboChoice, ComboSnapshotPart, comboSnapshot, resolveCombo } from "../../../dishes/domain/utils/combo.util";
import { ORDER_ERROR_MESSAGES } from "../constants";

/**
 * What an order line freezes about a combo: the parts it contains, per one combo, with each slot of alternatives settled
 * by the diner's pick. Undefined for a plain dish. A combo is sold only while every part it contains can be made.
 */
export function comboLineSnapshot(
  dish: IDish,
  parts: IComboComponent[] | undefined,
  choices: ComboChoice[] = []
): ComboSnapshotPart[] | undefined {
  if (dish.kind !== DishKind.COMBO) return undefined;
  if (!parts?.length)
    throw new BadRequestException({ ...ORDER_ERROR_MESSAGES.DISH_UNAVAILABLE, detail: { dishId: dish.id, name: dish.name } });
  const resolved = resolveCombo(parts, choices);
  if (!resolved)
    throw new BadRequestException({ ...ORDER_ERROR_MESSAGES.COMBO_CHOICE_INVALID, detail: { dishId: dish.id, name: dish.name } });
  if (resolved.some(part => !part.isAvailable)) {
    throw new BadRequestException({ ...ORDER_ERROR_MESSAGES.DISH_UNAVAILABLE, detail: { dishId: dish.id, name: dish.name } });
  }
  return comboSnapshot(resolved);
}
