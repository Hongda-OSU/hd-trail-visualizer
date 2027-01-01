// A row of choices of which one is picked, like a macOS segmented control.
import * as stylex from "@stylexjs/stylex";
import { colors } from "../tokens.stylex";

const styles = stylex.create({
  // A sunken track as tall as a button.
  track: {
    display: "inline-flex",
    gap: 2,
    padding: 2,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors.border,
    borderRadius: 8,
    backgroundColor: colors.window,
  },
  // As the borderless buttons: no fill under the pointer, the words turn orange.
  option: {
    minHeight: 26,
    paddingBlock: 0,
    paddingInline: 10,
    borderWidth: 0,
    borderRadius: 6,
    backgroundColor: "transparent",
    color: { default: colors.muted, ":hover": colors.accentText },
    fontSize: 12,
    whiteSpace: "nowrap",
    cursor: "pointer",
  },
  picked: {
    backgroundColor: colors.surface2,
    color: colors.text,
    cursor: "default",
  },
});

export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  /** What is being chosen, for assistive technology. */
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} {...stylex.props(styles.track)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          {...stylex.props(styles.option, o.value === value && styles.picked)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
