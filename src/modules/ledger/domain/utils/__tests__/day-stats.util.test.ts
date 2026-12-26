import { busiestHour, orderMix, percentChange } from "../day-stats.util";

describe("day stats helpers", () => {
  it("rounds the change and gives null when there is nothing to compare with", () => {
    expect(percentChange(44, 40)).toBe(10);
    expect(percentChange(30, 40)).toBe(-25);
    expect(percentChange(5, 0)).toBeNull();
  });

  it("finds the busiest local hour across weekdays, earlier hour winning a tie, null when empty", () => {
    expect(
      busiestHour([
        { weekday: 0, hour: 13, orders: 5 },
        { weekday: 1, hour: 13, orders: 4 },
        { weekday: 0, hour: 19, orders: 8 },
      ])
    ).toEqual({ hour: 13, orders: 9 });
    expect(
      busiestHour([
        { weekday: 0, hour: 9, orders: 3 },
        { weekday: 0, hour: 20, orders: 3 },
      ])
    ).toEqual({ hour: 9, orders: 3 });
    expect(busiestHour([])).toBeNull();
  });

  it("names order types for the owner", () => {
    expect(orderMix([{ orderType: "PICKUP", orders: 2, total: 100 }])).toEqual([{ label: "Pick-up", orders: 2, total: 100 }]);
  });
});
