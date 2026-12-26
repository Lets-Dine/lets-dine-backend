import { buildDeadHours, buildLapsedRegulars, buildLowQrUse, buildOrdersWithoutCustomer } from "../build-behaviour-insights.util";

describe("buildDeadHours", () => {
  it("finds a quiet stretch inside the trading band and ignores too little data", () => {
    // Arrange: Tuesday trades 12–19; 15–17 are empty, the rest take 10 orders an hour.
    const cells = [12, 13, 14, 17, 18, 19].map(hour => ({ weekday: 2, hour, orders: 10 }));

    // Act / Assert
    expect(buildDeadHours(cells.slice(0, 2))).toBeNull();
    const insight = buildDeadHours(cells)!;
    expect(insight.items).toHaveLength(1);
    expect(insight.items[0].name).toBe("Tuesday, 3 pm – 5 pm");
  });
});

describe("buildDeadHours with opening hours", () => {
  it("says getting orders is the job, and points at the best slots, when nearly every open hour is quiet", () => {
    // Arrange: open Thursday 8–22 (ISO weekday 4); 24 orders in the 4 weeks, all at 9 and 10.
    const cells = [
      { weekday: 4, hour: 9, orders: 14 },
      { weekday: 4, hour: 10, orders: 10 },
    ];

    // Act
    const insight = buildDeadHours(cells, { thu: [{ open: "08:00", close: "22:00" }] })!;

    // Assert
    expect(insight.severity).toBe("high");
    expect(insight.message).toContain("86% of your open hours (12 of 14)");
    expect(insight.items.map(item => item.name)).toEqual(["Thursday, 9 am – 10 am", "Thursday, 10 am – 11 am"]);
  });

  it("lists the quiet stretches when only part of the day is quiet", () => {
    // Arrange: open Tuesday 8–14; busy 8–10 and 12–13, empty 10–12 and 13.
    const cells = [8, 9, 12].map(hour => ({ weekday: 2, hour, orders: 10 }));

    // Act
    const insight = buildDeadHours(cells, { tue: [{ open: "08:00", close: "14:00" }] })!;

    // Assert
    expect(insight.severity).toBe("medium");
    expect(insight.items.map(item => item.name)).toEqual(["Tuesday, 10 am – 12 pm"]);
  });

  it("says nothing below 20 orders", () => {
    expect(buildDeadHours([{ weekday: 4, hour: 9, orders: 19 }], { thu: [{ open: "08:00", close: "22:00" }] })).toBeNull();
  });
});

describe("buildLapsedRegulars", () => {
  it("counts every match, not just the rows returned", () => {
    // Arrange
    const now = new Date("2026-03-20T00:00:00Z");
    const row = {
      customerId: "c1",
      name: "Asha",
      orders: 6,
      spent: 9000,
      lastOrderAt: new Date("2026-02-01T00:00:00Z"),
      totalMatching: 14,
    };

    // Act
    const insight = buildLapsedRegulars([row], now)!;

    // Assert
    expect(insight).toMatchObject({ id: "lapsed-regulars", severity: "high", count: 14 });
    expect(insight.items[0].detail).toBe("6 orders, last 47 days ago");
    expect(buildLapsedRegulars([], now)).toBeNull();
  });
});

describe("buildOrdersWithoutCustomer", () => {
  it("stays quiet on a small sample and flags a high share", () => {
    expect(buildOrdersWithoutCustomer([{ orderType: "DINE_IN", orders: 10, withCustomer: 0 }])).toBeNull();
    const insight = buildOrdersWithoutCustomer([
      { orderType: "DINE_IN", orders: 80, withCustomer: 10 },
      { orderType: "DELIVERY", orders: 20, withCustomer: 20 },
    ])!;
    expect(insight).toMatchObject({ severity: "high", count: 70 });
    expect(insight.items.map(item => item.name)).toEqual(["Dine-in"]);
  });
});

describe("buildLowQrUse", () => {
  it("lists only busy tables with no QR orders, and is silent when QR is common", () => {
    // Arrange
    const tables = [
      { tableId: "t1", name: "T1", orders: 12, qrOrders: 0 },
      { tableId: "t2", name: "T2", orders: 3, qrOrders: 0 },
      { tableId: "t3", name: "T3", orders: 15, qrOrders: 12 },
    ];

    // Act
    const insight = buildLowQrUse(tables)!;

    // Assert
    expect(insight.severity).toBe("medium");
    expect(insight.items.map(item => item.id)).toEqual(["t1"]);
    expect(buildLowQrUse([{ tableId: "t", name: "T", orders: 30, qrOrders: 20 }])).toBeNull();
  });
});
