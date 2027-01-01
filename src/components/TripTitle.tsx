// A trip's title in its page's toolbar, with its date and park under
// it. It reads as text; clicked, a small window opens under it with the
// title and the date to change, as a document's title does in a Mac
// window. The changes are made when the window closes: a press outside
// it or Enter keeps them, Esc drops them, and an empty title is not
// kept, since a trip always has one.
import { useEffect, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { DateField, Icon, ui, type Day } from "../ui";
import { colors, shadows } from "../tokens.stylex";
import { mapPage } from "./ParkMap";

const styles = stylex.create({
  root: { position: "relative" },
  // The title is a button that looks like the text it is. Under the
  // pointer it turns orange, as everything that can be clicked does.
  name: {
    alignSelf: "flex-start",
    display: "flex",
    alignItems: "center",
    gap: 3,
    maxWidth: "100%",
    margin: 0,
    padding: 0,
    borderWidth: 0,
    backgroundColor: "transparent",
    color: { default: colors.text, ":hover": colors.accentText },
    fontFamily: "inherit",
    textAlign: "left",
    cursor: "pointer",
  },
  open: { color: colors.accentText },
  words: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  // A trip made before titles were required may have none.
  untitled: { fontWeight: 400, color: { default: colors.muted, ":hover": "inherit" } },
  // Says the title opens something; it has its place at rest, so nothing moves when it shows.
  chevron: { flexShrink: "0", display: "flex", opacity: 0 },
  shown: { opacity: 1 },
  // Anything pressed outside the window closes it, and only that: the
  // press does not also draw on the map under it.
  away: { position: "fixed", inset: 0, zIndex: 9 },
  window: {
    position: "absolute",
    top: "calc(100% + 6px)",
    left: -16,
    zIndex: 10,
    width: 296,
    display: "flex",
    flexDirection: "column",
    gap: 10,
    padding: 14,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.bar,
    color: colors.text,
    boxShadow: shadows.lifted,
    fontSize: 13,
    fontWeight: 400,
  },
  // The window's corner that points at the title.
  notch: {
    position: "absolute",
    top: -6,
    left: 34,
    width: 10,
    height: 10,
    transform: "rotate(45deg)",
    backgroundColor: colors.bar,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors.border,
    borderLeftWidth: 1,
    borderLeftStyle: "solid",
    borderLeftColor: colors.border,
  },
});

/** What the window holds while it is open. */
interface Draft {
  title: string;
  date: Day;
}

export function TripTitle({
  title,
  date,
  parkName,
  onTitle,
  onDate,
}: {
  title: string;
  date: Day;
  parkName: string;
  onTitle: (title: string) => void;
  onDate: (date: Day) => void;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  // The pointer or the keyboard is on the title.
  const [hot, setHot] = useState(false);
  const name = useRef<HTMLButtonElement>(null);
  const titleBox = useRef<HTMLInputElement>(null);

  const open = !!draft;
  // The title is there to type over.
  useEffect(() => {
    if (open) titleBox.current?.select();
  }, [open]);

  const keep = () => {
    if (!draft) return;
    const named = draft.title.trim();
    if (named && named !== title) onTitle(named);
    if (draft.date !== date) onDate(draft.date);
    setDraft(null);
  };
  const drop = () => {
    setDraft(null);
    name.current?.focus();
  };

  return (
    <div data-tauri-drag-region {...stylex.props(mapPage.title, styles.root)}>
      <button
        ref={name}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        title="改标题和日期"
        onClick={() => (open ? keep() : setDraft({ title, date }))}
        onPointerEnter={() => setHot(true)}
        onPointerLeave={() => setHot(false)}
        onFocus={() => setHot(true)}
        onBlur={() => setHot(false)}
        {...stylex.props(mapPage.name, styles.name, open && styles.open)}
      >
        <span {...stylex.props(styles.words, !title && styles.untitled)}>{title || "没有标题"}</span>
        <span aria-hidden {...stylex.props(styles.chevron, (hot || open) && styles.shown)}>
          <Icon name="chevron" size={14} />
        </span>
      </button>
      <span data-tauri-drag-region {...stylex.props(mapPage.meta)}>
        {date} · {parkName}
      </span>

      {draft && (
        <>
          <div onMouseDown={keep} {...stylex.props(styles.away)} />
          <div
            role="dialog"
            aria-label="标题和日期"
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              drop();
              // The page's own Esc puts a tool down.
              e.stopPropagation();
            }}
            {...stylex.props(styles.window)}
          >
            <span aria-hidden {...stylex.props(styles.notch)} />
            <label {...stylex.props(ui.field)}>
              <span {...stylex.props(ui.fieldLabel)}>标题</span>
              <input
                ref={titleBox}
                value={draft.title}
                placeholder="给这次出行起个名字"
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                onKeyDown={(e) => {
                  // Not the Enter that picks a word while typing Chinese.
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) keep();
                }}
                {...stylex.props(ui.control)}
              />
            </label>
            <DateField label="日期" value={draft.date} onChange={(day) => setDraft({ ...draft, date: day })} />
          </div>
        </>
      )}
    </div>
  );
}
