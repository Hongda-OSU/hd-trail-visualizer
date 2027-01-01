// Shared text and layout styles for the generic controls in src/ui.
import * as stylex from "@stylexjs/stylex";
import { colors } from "../tokens.stylex";

export const ui = stylex.create({
  note: {
    margin: 0,
    color: colors.muted,
    fontSize: 12,
    lineHeight: 1.5,
  },
  error: {
    margin: 0,
    color: colors.danger,
    fontSize: 12,
    lineHeight: 1.5,
  },
  // A form's row: a short label, then its control.
  field: { display: "flex", alignItems: "center", gap: 12 },
  fieldLabel: { flexGrow: "0", flexShrink: "0", flexBasis: "28px", fontSize: 12, color: colors.muted },
  // A text box, and the buttons that stand in a row like one.
  control: {
    flexGrow: "1",
    flexShrink: "1",
    flexBasis: "0%",
    minWidth: 0,
    height: 30,
    margin: 0,
    paddingBlock: 0,
    paddingInline: 10,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: { default: colors.border, ":focus": colors.accentText },
    borderRadius: 7,
    outline: "none",
    backgroundColor: colors.surface,
    color: colors.text,
    fontFamily: "inherit",
    fontSize: 13,
    fontWeight: 400,
    "::placeholder": { color: colors.muted, opacity: 0.7 },
  },
  // The control whose menu or calendar is out.
  controlOpen: { borderColor: colors.accentText },
  textInput: {
    minWidth: 0,
    minHeight: 36,
    paddingInline: 12,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors.border,
    borderRadius: 8,
    backgroundColor: colors.surface,
    outline: {
      default: "none",
      ":focus": `2px solid ${colors.accentText}`,
    },
  },
  dialogBody: { display: "flex", flexDirection: "column", gap: 14 },
  dialogTitle: { margin: 0, fontSize: 17, fontWeight: 700 },
  dialogActions: { display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 4 },
  card: {
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.surface,
  },
});
