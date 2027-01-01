// A modal dialog that opens when it mounts. Esc, or close() on the ref,
// closes it and calls onClose; unmounting removes it. Opening focuses
// the control marked data-autofocus, or else the first one.
import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import * as stylex from "@stylexjs/stylex";
import { colors, shadows } from "../tokens.stylex";

const styles = stylex.create({
  dialog: {
    width: 380,
    maxWidth: "calc(100vw - 48px)",
    padding: 20,
    // A menu that opens in the dialog may reach past its edge.
    overflow: "visible",
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.bar,
    color: colors.text,
    boxShadow: shadows.lifted,
    "::backdrop": { backgroundColor: "rgba(0, 0, 0, 0.45)" },
  },
});

export function Dialog({
  ref,
  labelledBy,
  onClose,
  children,
}: {
  ref?: RefObject<HTMLDialogElement | null>;
  /** The id of the dialog's heading. */
  labelledBy: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const own = useRef<HTMLDialogElement>(null);
  const dialog = ref ?? own;
  useEffect(() => {
    const d = dialog.current;
    if (!d || d.open) return;
    // React's autoFocus runs before this, and showModal would move it.
    d.showModal();
    d.querySelector<HTMLElement>("[data-autofocus]")?.focus();
  }, [dialog]);
  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby={labelledBy} {...stylex.props(styles.dialog)}>
      {children}
    </dialog>
  );
}
