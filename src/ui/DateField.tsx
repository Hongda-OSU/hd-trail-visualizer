// A form's row for a date: the day and its weekday, written in a button
// that opens a month's calendar under the row to pick another day.
import { useId, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { colors } from "../tokens.stylex";
import { weekday, type Day } from "./calendar";
import { Icon } from "./Icon";
import { MonthCalendar } from "./MonthCalendar";
import { ui } from "./styles";

const WEEKDAYS = "一二三四五六日";

const styles = stylex.create({
  date: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    textAlign: "left",
    fontVariantNumeric: "tabular-nums",
    cursor: "pointer",
  },
  weekday: { fontSize: 12, color: colors.muted },
  icon: { marginLeft: "auto", display: "flex", color: colors.muted },
  calendar: { paddingTop: 2 },
});

export function DateField({ value, onChange, label }: { value: Day; onChange: (day: Day) => void; label: string }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  // Whether the calendar is out.
  const [picking, setPicking] = useState(false);
  return (
    <>
      <div {...stylex.props(ui.field)}>
        <span id={`${id}-label`} {...stylex.props(ui.fieldLabel)}>
          {label}
        </span>
        <button
          ref={button}
          type="button"
          aria-labelledby={`${id}-label ${id}-value`}
          aria-expanded={picking}
          onClick={() => setPicking(!picking)}
          {...stylex.props(ui.control, styles.date, picking && ui.controlOpen)}
        >
          <span id={`${id}-value`}>{value}</span>
          <span {...stylex.props(styles.weekday)}>周{WEEKDAYS[weekday(value)]}</span>
          <span aria-hidden {...stylex.props(styles.icon)}>
            <Icon name="calendar" size={15} />
          </span>
        </button>
      </div>
      {picking && (
        <div {...stylex.props(styles.calendar)}>
          <MonthCalendar
            value={value}
            label={label}
            onChange={(day) => {
              onChange(day);
              setPicking(false);
              button.current?.focus();
            }}
          />
        </div>
      )}
    </>
  );
}
