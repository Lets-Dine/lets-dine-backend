import { applyOffers, IOfferRule, nextScheduleChange, runningOffers } from "../offer-price.util";

const dish = { id: "d1", categoryId: "c1" };
const offer = (over: Partial<IOfferRule> = {}): IOfferRule => ({
  id: "o1",
  name: "Happy hour",
  dishIds: ["d1"],
  categoryId: null,
  percentOff: 20,
  days: [],
  startMinute: 0,
  endMinute: 1440,
  startsOn: null,
  endsOn: null,
  isActive: true,
  ...over,
});
// 2026-12-05 is a Saturday. 10:00 UTC is 15:45 in Kathmandu (UTC+5:45).
const at = new Date("2026-12-05T10:00:00Z");
const NPT = "Asia/Kathmandu";

describe("applyOffers", () => {
  it("takes the percentage off the base price in whole minor units", () => {
    expect(applyOffers(12345, dish, [offer()], at, NPT)).toEqual({ price: 9876, listPrice: 12345, offerId: "o1", percentOff: 20 });
  });

  it("matches any dish an offer lists", () => {
    const multi = [offer({ dishIds: ["x", "d1"] })];
    expect(applyOffers(1000, dish, multi, at, NPT).percentOff).toBe(20);
    expect(applyOffers(1000, { id: "y", categoryId: "c1" }, multi, at, NPT).offerId).toBeNull();
  });

  it("matches a category offer and picks the larger discount", () => {
    const best = applyOffers(
      10000,
      dish,
      [offer({ id: "a", percentOff: 10 }), offer({ id: "b", dishIds: [], categoryId: "c1", percentOff: 30 })],
      at,
      NPT
    );
    expect(best.offerId).toBe("b");
    expect(best.price).toBe(7000);
  });

  it("ignores other dishes, paused offers and wrong weekdays", () => {
    const none = [offer({ dishIds: ["other"] }), offer({ isActive: false }), offer({ days: [1] })];
    expect(applyOffers(10000, dish, none, at, NPT).offerId).toBeNull();
    expect(applyOffers(10000, dish, [offer({ days: [6] })], at, NPT).offerId).toBe("o1");
  });

  it("reads the hours on the restaurant's clock, end exclusive", () => {
    // 15:45 NPT = minute 945.
    expect(applyOffers(10000, dish, [offer({ startMinute: 900, endMinute: 946 })], at, NPT).offerId).toBe("o1");
    expect(applyOffers(10000, dish, [offer({ startMinute: 900, endMinute: 945 })], at, NPT).offerId).toBeNull();
    // The same instant in UTC is 10:00, outside a 15:00–16:00 window.
    expect(applyOffers(10000, dish, [offer({ startMinute: 900, endMinute: 960 })], at, "UTC").offerId).toBeNull();
  });

  it("uses the local calendar day for the date range", () => {
    // 20:00 UTC on the 5th is already the 6th in Kathmandu.
    const late = new Date("2026-12-05T20:00:00Z");
    expect(applyOffers(10000, dish, [offer({ endsOn: new Date("2026-12-05") })], late, NPT).offerId).toBeNull();
    expect(applyOffers(10000, dish, [offer({ startsOn: new Date("2026-12-06") })], late, NPT).offerId).toBe("o1");
  });
});

describe("runningOffers / nextOfferChange", () => {
  // 15:45 in Kathmandu is minute 945.
  it("lists what is running now, whatever it covers", () => {
    const offers = [offer({ id: "a" }), offer({ id: "b", dishIds: [], categoryId: "c9", startMinute: 1000 })];
    expect(runningOffers(offers, at, NPT).map(o => o.id)).toEqual(["a"]);
  });

  it("finds the minute a running offer ends, and the minute a waiting one starts", () => {
    // Ends at 16:00 Kathmandu = 10:15 UTC.
    expect(nextScheduleChange([offer({ startMinute: 900, endMinute: 960 })], at, NPT)).toEqual(new Date("2026-12-05T10:15:00Z"));
    // Starts at 17:00 Kathmandu = 11:15 UTC.
    expect(nextScheduleChange([offer({ startMinute: 1020, endMinute: 1080 })], at, NPT)).toEqual(new Date("2026-12-05T11:15:00Z"));
  });

  it("is null when nothing changes within a day", () => {
    expect(nextScheduleChange([offer()], at, NPT)).toBeNull();
    expect(nextScheduleChange([], at, NPT)).toBeNull();
  });
});
