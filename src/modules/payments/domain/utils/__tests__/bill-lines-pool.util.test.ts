import { claimOrderedPrices, orderedPricePool } from "../bill-lines.util";

const momo = { dishId: "momo", variantId: null, addOnIds: [] };

describe("claimOrderedPrices", () => {
  it("bills each unit at the price it was ordered at, oldest first, and leaves the unordered rest to the menu", () => {
    const pool = orderedPricePool([
      { ...momo, quantity: 2, unitPrice: 800 },
      { ...momo, quantity: 1, unitPrice: 1000 },
    ]);
    expect(claimOrderedPrices(pool, momo, 4)).toEqual({
      chunks: [
        { unitPrice: 800, quantity: 2 },
        { unitPrice: 1000, quantity: 1 },
      ],
      rest: 1,
    });
  });

  it("does not hand the same ordered unit out twice", () => {
    const pool = orderedPricePool([{ ...momo, quantity: 2, unitPrice: 800 }]);
    claimOrderedPrices(pool, momo, 2);
    expect(claimOrderedPrices(pool, momo, 1)).toEqual({ chunks: [], rest: 1 });
  });

  it("keeps a large and a small of one dish apart", () => {
    const pool = orderedPricePool([{ ...momo, variantId: "large", quantity: 1, unitPrice: 1200 }]);
    expect(claimOrderedPrices(pool, momo, 1)).toEqual({ chunks: [], rest: 1 });
  });
});
