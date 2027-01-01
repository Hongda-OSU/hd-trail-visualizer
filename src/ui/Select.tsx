// A form's row for one choice out of a few: the choice, written in a
// button that opens a menu of them all under it, each with a quiet note
// at its right. The arrow keys move through the menu; Esc, or a press
// anywhere else, puts it away.
import { useEffect, useId, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { colors, shadows } from "../tokens.stylex";
import { Icon } from "./Icon";
import { ui } from "./styles";

export interface Option {
  value: string;
  label: string;
  /** Said quietly at the option's right in the menu. */
  note?: string;
}

const styles = stylex.create({
  root: { position: "relative", flexGrow: "1", flexShrink: "1", flexBasis: "0%", minWidth: 0, display: "flex" },
  button: { display: "flex", alignItems: "center", gap: 6, textAlign: "left", cursor: "pointer" },
  words: {
    flexGrow: "1",
    flexShrink: "1",
    flexBasis: "auto",
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  icon: { flexShrink: "0", display: "flex", color: colors.muted },
  // A press outside the menu closes it, and does only that.
  away: { position: "fixed", inset: 0, zIndex: 9 },
  menu: {
    position: "absolute",
    top: "calc(100% + 4px)",
    left: 0,
    right: 0,
    zIndex: 10,
    maxHeight: 250,
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    margin: 0,
    padding: 5,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors.border,
    borderRadius: 9,
    backgroundColor: colors.surface,
    boxShadow: shadows.lifted,
  },
  option: {
    flexShrink: "0",
    display: "flex",
    alignItems: "center",
    gap: 8,
    height: 30,
    paddingBlock: 0,
    paddingInline: 8,
    borderWidth: 0,
    borderRadius: 6,
    outline: "none",
    backgroundColor: { default: "transparent", ":hover": colors.surface2, ":focus": colors.surface2 },
    color: colors.text,
    fontFamily: "inherit",
    fontSize: 13,
    textAlign: "left",
    cursor: "pointer",
  },
  check: { flexGrow: "0", flexShrink: "0", flexBasis: "14px", display: "flex", color: colors.accentText },
  note: { flexShrink: "0", fontSize: 12, color: colors.muted, fontVariantNumeric: "tabular-nums" },
});

export function Select({
  value,
  options,
  onChange,
  label,
}: {
  value: string;
  options: Option[];
  onChange: (value: string) => void;
  label: string;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // The menu opens with the focus on the choice made.
  useEffect(() => {
    if (open) menu.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
  }, [open]);

  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  const chosen = options.find((o) => o.value === value);
  return (
    <div {...stylex.props(ui.field)}>
      <span id={`${id}-label`} {...stylex.props(ui.fieldLabel)}>
        {label}
      </span>
      <div {...stylex.props(styles.root)}>
        <button
          ref={button}
          type="button"
          aria-labelledby={`${id}-label ${id}-value`}
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          {...stylex.props(ui.control, styles.button, open && ui.controlOpen)}
        >
          <span id={`${id}-value`} {...stylex.props(styles.words)}>
            {chosen?.label}
          </span>
          <span aria-hidden {...stylex.props(styles.icon)}>
            <Icon name="chevron" size={15} />
          </span>
        </button>
        {open && (
          <>
            <div onMouseDown={() => setOpen(false)} {...stylex.props(styles.away)} />
            <div
              ref={menu}
              role="listbox"
              aria-labelledby={`${id}-label`}
              onKeyDown={(e) => {
                const at = document.activeElement;
                if (e.key === "Escape" || e.key === "Tab") close();
                else if (e.key === "ArrowDown") (at?.nextElementSibling as HTMLElement | null)?.focus();
                else if (e.key === "ArrowUp") (at?.previousElementSibling as HTMLElement | null)?.focus();
                else return;
                // Esc closes the menu, not the dialog the row may be in.
                e.preventDefault();
                e.stopPropagation();
              }}
              {...stylex.props(styles.menu)}
            >
              {options.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  role="option"
                  aria-selected={o.value === value}
                  onClick={() => {
                    onChange(o.value);
                    close();
                  }}
                  {...stylex.props(styles.option)}
                >
                  <span aria-hidden {...stylex.props(styles.check)}>
                    {o.value === value && <Icon name="check" size={14} />}
                  </span>
                  <span {...stylex.props(styles.words)}>{o.label}</span>
                  {o.note && <span {...stylex.props(styles.note)}>{o.note}</span>}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
