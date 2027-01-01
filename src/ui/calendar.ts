// Calendar arithmetic for the month calendar, on days written "2026-10-17".

/** A calendar day, "2026-10-17". */
export type Day = string;

const pad = (n: number) => String(n).padStart(2, "0");

/** Counted in UTC, where every day is 24 hours long. */
const utc = (day: Day) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const dayOf = (at: Date): Day => `${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1)}-${pad(at.getUTCDate())}`;

/** Today where the user is. */
export function today(): Day {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The day `by` days after `day`; before it when negative. */
export function shiftDay(day: Day, by: number): Day {
  const at = utc(day);
  at.setUTCDate(at.getUTCDate() + by);
  return dayOf(at);
}

/** The first day of the month `by` months after the one `day` is in. */
export function shiftMonth(day: Day, by: number): Day {
  const at = utc(day);
  return dayOf(new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + by, 1)));
}

/** Where `day` is in its week: 0 on Monday, 6 on Sunday. */
export function weekday(day: Day): number {
  // Sunday is 0 there; a week here begins on Monday.
  return (utc(day).getUTCDay() + 6) % 7;
}

/** Whether two days are in the same month. */
export function sameMonth(a: Day, b: Day): boolean {
  return a.slice(0, 7) === b.slice(0, 7);
}

/**
 * The weeks a calendar shows for the month `day` is in, Monday first:
 * whole weeks, so the first and the last may begin or end in the
 * months beside it.
 */
export function monthWeeks(day: Day): Day[][] {
  const first = shiftMonth(day, 0);
  const lead = weekday(first);
  const weeks: Day[][] = [];
  for (let at = shiftDay(first, -lead); at < shiftMonth(day, 1); at = shiftDay(at, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => shiftDay(at, i)));
  }
  return weeks;
}
