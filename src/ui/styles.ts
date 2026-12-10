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
