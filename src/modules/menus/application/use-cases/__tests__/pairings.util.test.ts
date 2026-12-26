import { scorePairs } from "../../../domain/utils/pairings.util";

describe("scorePairs", () => {
  it("drops thin and no-better-than-chance pairs, and ranks by lift weighted by volume", () => {
    const total = 100;
    const out = scorePairs([
      { a: "momo", b: "coke", co: 40, na: 50, nb: 60, total }, // lift 1.33
      { a: "momo", b: "tea", co: 20, na: 50, nb: 25, total }, // lift 1.6 but fewer orders
      { a: "momo", b: "rare", co: 2, na: 50, nb: 2, total }, // below min co-orders
      { a: "momo", b: "water", co: 30, na: 50, nb: 90, total }, // lift 0.67, chance
    ]);
    expect(out.momo).toEqual(["coke", "tea"]);
  });

  it("caps the list per dish", () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ a: "a", b: `b${i}`, co: 5, na: 10, nb: 5, total: 100 }));
    expect(scorePairs(rows)["a"]).toHaveLength(8);
  });
});
