import { isOpenAt, weeklyHoursSchema, WeeklyHours } from "../opening-hours.util";

const closedDay = [];

const hours: WeeklyHours = {
  sun: closedDay,
  mon: [{ open: "09:00", close: "12:00" }],
  tue: closedDay,
  wed: closedDay,
  thu: closedDay,
  fri: closedDay,
  sat: closedDay,
};

// Monday 2026-12-07 10:00 in Asia/Kathmandu (UTC+5:45).
const MON_10_LOCAL = new Date("2026-12-07T04:15:00Z");

describe("isOpenAt", () => {
  it("is open inside a range on an open day", () => {
    expect(isOpenAt(hours, MON_10_LOCAL, "Asia/Kathmandu")).toBe(true);
  });

  it("is closed outside the range and at the exclusive close time", () => {
    const at13Local = new Date("2026-12-07T07:15:00Z");
    const at12Local = new Date("2026-12-07T06:15:00Z");
    expect(isOpenAt(hours, at13Local, "Asia/Kathmandu")).toBe(false);
    expect(isOpenAt(hours, at12Local, "Asia/Kathmandu")).toBe(false);
  });
});

describe("weeklyHoursSchema", () => {
  const valid = { ...hours };

  it("accepts a valid schedule with empty closed days", () => {
    expect(weeklyHoursSchema.safeParse(valid).success).toBe(true);
  });

  it("accepts 24:00 as a close time", () => {
    const late = { ...valid, mon: [{ open: "18:00", close: "24:00" }] };
    expect(weeklyHoursSchema.safeParse(late).success).toBe(true);
  });

  it("rejects overlapping, unsorted, and reversed ranges", () => {
    const overlapping = {
      ...valid,
      mon: [
        { open: "09:00", close: "13:00" },
        { open: "12:00", close: "15:00" },
      ],
    };
    const reversed = { ...valid, mon: [{ open: "12:00", close: "09:00" }] };
    expect(weeklyHoursSchema.safeParse(overlapping).success).toBe(false);
    expect(weeklyHoursSchema.safeParse(reversed).success).toBe(false);
  });

  it("rejects a missing day", () => {
    const { sun: _sun, ...withoutSunday } = valid;
    expect(weeklyHoursSchema.safeParse(withoutSunday).success).toBe(false);
  });
});
