import { describe, expect, it } from "vitest";
import { monthWeeks, sameMonth, shiftDay, shiftMonth, weekday } from "./calendar";

describe("shiftDay", () => {
  it("crosses months, years and a leap day", () => {
    expect(shiftDay("2026-10-17", 1)).toBe("2026-10-18");
    expect(shiftDay("2026-10-31", 1)).toBe("2026-11-01");
    expect(shiftDay("2027-01-01", -1)).toBe("2026-12-31");
    expect(shiftDay("2028-02-28", 1)).toBe("2028-02-29");
    expect(shiftDay("2026-10-17", -7)).toBe("2026-10-10");
  });

  it("is not thrown by the hour a clock change drops", () => {
    // Clocks in the United States go forward on 2027-03-14.
    expect(shiftDay("2027-03-13", 1)).toBe("2027-03-14");
    expect(shiftDay("2027-03-14", 1)).toBe("2027-03-15");
  });
});

describe("shiftMonth", () => {
  it("gives the first day of a month before or after, across a year's end", () => {
    expect(shiftMonth("2026-10-17", 0)).toBe("2026-10-01");
    expect(shiftMonth("2026-10-31", 1)).toBe("2026-11-01");
    expect(shiftMonth("2026-12-10", 1)).toBe("2027-01-01");
    expect(shiftMonth("2027-01-31", -1)).toBe("2026-12-01");
  });
});

describe("monthWeeks", () => {
  it("shows whole weeks from Monday, with the days of the months beside it", () => {
    // October 2026 begins on a Thursday and ends on a Saturday.
    const weeks = monthWeeks("2026-10-17");
    expect(weeks).toHaveLength(5);
    expect(weeks[0]).toEqual([
      "2026-09-28",
      "2026-09-29",
      "2026-09-30",
      "2026-10-01",
      "2026-10-02",
      "2026-10-03",
      "2026-10-04",
    ]);
    expect(weeks[2][5]).toBe("2026-10-17");
    expect(weeks[4][6]).toBe("2026-11-01");
    expect(weeks.every((w) => w.length === 7)).toBe(true);
  });

  it("shows four weeks for a February that fills them, and six for a month that needs them", () => {
    // February 2027 runs from a Monday to a Sunday.
    const feb = monthWeeks("2027-02-10");
    expect(feb).toHaveLength(4);
    expect(feb[0][0]).toBe("2027-02-01");
    expect(feb[3][6]).toBe("2027-02-28");
    // August 2026 begins on a Saturday and has 31 days.
    const aug = monthWeeks("2026-08-01");
    expect(aug).toHaveLength(6);
    expect(aug[0][5]).toBe("2026-08-01");
    expect(aug[5][0]).toBe("2026-08-31");
  });
});

describe("sameMonth", () => {
  it("compares the year too", () => {
    expect(sameMonth("2026-10-01", "2026-10-31")).toBe(true);
    expect(sameMonth("2026-10-31", "2026-11-01")).toBe(false);
    expect(sameMonth("2026-10-17", "2027-10-17")).toBe(false);
  });
});

describe("weekday", () => {
  it("counts from Monday", () => {
    // 2026-10-17 was a Saturday.
    expect(weekday("2026-10-17")).toBe(5);
    expect(weekday("2026-10-18")).toBe(6);
    expect(weekday("2026-10-19")).toBe(0);
  });
});
