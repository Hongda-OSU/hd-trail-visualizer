// A month's calendar to pick a day from: the arrows turn the month, the
// arrow keys move by a day or a week, and a button goes to today.
import { useEffect, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { colors } from "../tokens.stylex";
import { monthWeeks, sameMonth, shiftDay, shiftMonth, today, type Day } from "./calendar";
import { Icon } from "./Icon";

const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"];
/** How far each arrow key moves, in days. */
const STEP: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

const styles = stylex.create({
  root: { fontSize: 13, color: colors.text },
  month: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: 6,
    paddingLeft: 6,
    fontWeight: 600,
    fontVariantNumeric: "tabular-nums",
  },
  turn: {
    width: 26,
    height: 26,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 0,
    borderWidth: 0,
    borderRadius: 6,
    backgroundColor: { default: "transparent", ":hover": colors.hover },
    color: { default: colors.muted, ":hover": colors.text },
    cursor: "pointer",
  },
  grid: { width: "100%", borderCollapse: "collapse", tableLayout: "fixed", textAlign: "center" },
  weekday: { height: 22, padding: 0, fontSize: 11, fontWeight: 400, color: colors.muted },
  cell: { padding: 0 },
  day: {
    width: 30,
    height: 30,
    marginBlock: 1,
    marginInline: "auto",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 0,
    borderWidth: 0,
    borderRadius: "50%",
    backgroundColor: { default: "transparent", ":hover": colors.hover },
    color: colors.text,
    fontFamily: "inherit",
    fontSize: 12.5,
    fontVariantNumeric: "tabular-nums",
    cursor: "pointer",
  },
  // A day of the month before or after.
  beside: { color: colors.muted, opacity: 0.55 },
  now: { color: colors.accentText, fontWeight: 600 },
  picked: {
    backgroundColor: { default: colors.accent, ":hover": colors.accent },
    color: colors.onAccent,
    fontWeight: 600,
    opacity: 1,
  },
  foot: { display: "flex", justifyContent: "flex-end", paddingTop: 6 },
  today: {
    paddingBlock: 2,
    paddingInline: 6,
    borderWidth: 0,
    borderRadius: 6,
    backgroundColor: { default: "transparent", ":hover": colors.hover },
    color: colors.accentText,
    fontFamily: "inherit",
    fontSize: 12,
    cursor: "pointer",
  },
});

export function MonthCalendar({
  value,
  onChange,
  label,
}: {
  value: Day;
  onChange: (day: Day) => void;
  /** What the date is of, for assistive technology. */
  label: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  // The day the arrow keys are on; its month is the one shown.
  const [at, setAt] = useState<Day>(value);
  // The focus starts on the picked day and moves with the arrow keys.
  useEffect(() => {
    root.current?.querySelector<HTMLElement>(`[data-day="${at}"]`)?.focus();
  }, [at]);

  const now = today();
  return (
    <div
      ref={root}
      role="group"
      aria-label={`选${label}`}
      onKeyDown={(e) => {
        if (!(e.key in STEP)) return;
        setAt(shiftDay(at, STEP[e.key]));
        // The page's own arrow keys are not for this.
        e.preventDefault();
        e.stopPropagation();
      }}
      {...stylex.props(styles.root)}
    >
      <div {...stylex.props(styles.month)}>
        <span aria-live="polite">
          {Number(at.slice(0, 4))} 年 {Number(at.slice(5, 7))} 月
        </span>
        <span>
          <button
            type="button"
            aria-label="上个月"
            onClick={() => setAt(shiftMonth(at, -1))}
            {...stylex.props(styles.turn)}
          >
            <Icon name="back" size={15} />
          </button>
          <button
            type="button"
            aria-label="下个月"
            onClick={() => setAt(shiftMonth(at, 1))}
            {...stylex.props(styles.turn)}
          >
            <Icon name="forward" size={15} />
          </button>
        </span>
      </div>
      <table {...stylex.props(styles.grid)}>
        <thead>
          <tr>
            {WEEKDAYS.map((w) => (
              <th key={w} scope="col" abbr={`星期${w}`} {...stylex.props(styles.weekday)}>
                {w}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {monthWeeks(at).map((week) => (
            <tr key={week[0]}>
              {week.map((day) => (
                <td key={day} {...stylex.props(styles.cell)}>
                  <button
                    type="button"
                    data-day={day}
                    // One stop for Tab; the arrow keys move within the month.
                    tabIndex={day === at ? 0 : -1}
                    aria-label={day}
                    aria-pressed={day === value}
                    onClick={() => onChange(day)}
                    {...stylex.props(
                      styles.day,
                      !sameMonth(day, at) && styles.beside,
                      day === now && styles.now,
                      day === value && styles.picked,
                    )}
                  >
                    {Number(day.slice(8))}
                  </button>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div {...stylex.props(styles.foot)}>
        <button type="button" onClick={() => onChange(now)} {...stylex.props(styles.today)}>
          今天
        </button>
      </div>
    </div>
  );
}
