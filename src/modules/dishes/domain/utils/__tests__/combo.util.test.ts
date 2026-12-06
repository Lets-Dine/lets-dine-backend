import { IComboComponent } from "../../interfaces/dish.interface";
import { comboAvailable, comboPartLabel, comboSuffix, resolveCombo, validOptions } from "../combo.util";

describe("comboSuffix", () => {
  it("lists each part with its quantity after the combo's name", () => {
    expect(
      comboSuffix([
        { name: "Momo", quantity: 2 },
        { name: "Coke", quantity: 1 },
      ])
    ).toBe(" (2× Momo + 1× Coke)");
  });

  it("adds nothing for a plain dish", () => {
    expect(comboSuffix(undefined)).toBe("");
    expect(comboSuffix([])).toBe("");
  });
});

describe("comboPartLabel", () => {
  it("names the chosen variant and add-ons", () => {
    expect(comboPartLabel({ name: "Momo", quantity: 2, variantName: "Chicken", addOnNames: ["Extra cheese", "Achar"] })).toBe(
      "2× Momo (Chicken) + Extra cheese, Achar"
    );
  });

  it("is just quantity and name for a plain part", () => {
    expect(comboPartLabel({ name: "Coke", quantity: 1 })).toBe("1× Coke");
  });
});

describe("validOptions", () => {
  const options = new Map([
    [
      "momo",
      {
        variants: [
          { id: "veg", isAvailable: true },
          { id: "buff", isAvailable: false },
        ],
        addOnIds: ["cheese"],
      },
    ],
    ["coke", { variants: [], addOnIds: [] }],
  ]);

  it("needs an available variant for a dish that has them", () => {
    expect(validOptions([{ dishId: "momo" }], options)).toBe(false);
    expect(validOptions([{ dishId: "momo", variantId: "buff" }], options)).toBe(false);
    expect(validOptions([{ dishId: "momo", variantId: "veg" }], options)).toBe(true);
  });

  it("refuses a variant on a dish without any", () => {
    expect(validOptions([{ dishId: "coke", variantId: "veg" }], options)).toBe(false);
    expect(validOptions([{ dishId: "coke" }], options)).toBe(true);
  });

  it("only accepts add-ons the dish offers, once each", () => {
    expect(validOptions([{ dishId: "momo", variantId: "veg", addOnIds: ["cheese"] }], options)).toBe(true);
    expect(validOptions([{ dishId: "momo", variantId: "veg", addOnIds: ["salsa"] }], options)).toBe(false);
    expect(validOptions([{ dishId: "momo", variantId: "veg", addOnIds: ["cheese", "cheese"] }], options)).toBe(false);
  });
});

describe("combo choice slots", () => {
  const part = (slot: number, dishId: string, isAvailable = true) => ({ slot, dishId, isAvailable }) as unknown as IComboComponent;
  // Momo is fixed; Coke or Fanta is a slot of alternatives.
  const parts = [part(0, "momo"), part(1, "coke"), part(1, "fanta")];

  it("keeps the fixed parts and the option the diner picked", () => {
    expect(resolveCombo(parts, [{ slot: 1, dishId: "fanta" }])?.map(p => p.dishId)).toEqual(["momo", "fanta"]);
  });

  it("refuses a missing, foreign or repeated pick", () => {
    expect(resolveCombo(parts, [])).toBeNull();
    expect(resolveCombo(parts, [{ slot: 1, dishId: "sprite" }])).toBeNull();
    expect(
      resolveCombo(parts, [
        { slot: 1, dishId: "coke" },
        { slot: 1, dishId: "fanta" },
      ])
    ).toBeNull();
  });

  it("is sellable while each slot has an option that can be made", () => {
    expect(comboAvailable([part(0, "momo"), part(1, "coke", false), part(1, "fanta")])).toBe(true);
    expect(comboAvailable([part(0, "momo"), part(1, "coke", false), part(1, "fanta", false)])).toBe(false);
    expect(comboAvailable([])).toBe(false);
  });
});
