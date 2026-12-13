import { Children, type ButtonHTMLAttributes } from "react";
import * as stylex from "@stylexjs/stylex";
import { colors, shadows } from "../tokens.stylex";

const styles = stylex.create({
  base: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    minHeight: 32,
    paddingInline: 12,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors.border,
    borderRadius: 8,
    backgroundColor: {
      default: colors.surface,
      ":hover": colors.surface2,
    },
    boxShadow: shadows.raised,
    whiteSpace: "nowrap",
    cursor: "pointer",
  },
  primary: {
    borderColor: "transparent",
    backgroundColor: colors.ink,
    color: colors.onInk,
    fontWeight: 600,
    filter: {
      default: null,
      ":hover": "brightness(1.15)",
    },
  },
  accent: {
    borderColor: "transparent",
    backgroundColor: colors.accent,
    color: colors.onAccent,
    fontWeight: 600,
    filter: {
      default: null,
      ":hover": "brightness(1.08)",
    },
  },
  ghost: {
    borderColor: "transparent",
    backgroundColor: "transparent",
    boxShadow: "none",
  },
  // A borderless button never fills; under the pointer its words and icon
  // turn orange, like the trip cards and park names.
  ghostHover: {
    color: {
      default: null,
      ":hover": colors.accentText,
    },
    transitionProperty: "color",
    transitionDuration: "0.12s",
  },
  // The system font draws words half a pixel below the middle of their
  // line, so beside a centred icon they look low; lift them back.
  label: {
    position: "relative",
    top: -0.5,
  },
  disabled: {
    opacity: 0.45,
    cursor: "default",
    filter: null,
  },
});

type Variant = "default" | "primary" | "accent" | "ghost";

export function Button({
  variant = "default",
  disabled,
  children,
  ...rest
}: { variant?: Variant } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "style">) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled}
      {...stylex.props(
        styles.base,
        variant === "primary" && styles.primary,
        variant === "accent" && styles.accent,
        variant === "ghost" && styles.ghost,
        variant === "ghost" && !disabled && styles.ghostHover,
        disabled && styles.disabled,
      )}
    >
      {Children.map(children, (c) =>
        typeof c === "string" || typeof c === "number" ? <span {...stylex.props(styles.label)}>{c}</span> : c,
      )}
    </button>
  );
}
