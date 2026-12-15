// A plain table for a list that sorts by any column: a header of sort
// buttons over rows split by thin lines. Nothing here knows what the
// rows are.
import * as stylex from "@stylexjs/stylex";
import { colors, shadows } from "../tokens.stylex";
import { Icon } from "./Icon";

/** Which column the rows sort by, and whether biggest or newest first. */
export interface Sort<K extends string> {
  key: K;
  down: boolean;
}

/** The sort after clicking `column`: the same column flips; another starts `down` or not. */
export function nextSort<K extends string>(sort: Sort<K>, column: K, down: boolean): Sort<K> {
  return sort.key === column ? { key: column, down: !sort.down } : { key: column, down };
}

export const table = stylex.create({
  frame: {
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.surface,
    boxShadow: shadows.raised,
    overflow: "hidden",
  },
  // The last row's line tucks under the frame's own border.
  table: { width: "100%", borderCollapse: "collapse", marginBottom: -1 },
  th: {
    height: 32,
    paddingBlock: 0,
    paddingInline: 14,
    textAlign: "left",
    whiteSpace: "nowrap",
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors.border,
  },
  td: {
    height: 38,
    paddingBlock: 0,
    paddingInline: 14,
    whiteSpace: "nowrap",
    fontVariantNumeric: "tabular-nums",
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors.surface2,
  },
  num: { textAlign: "right" },
  muted: { color: colors.muted },
  // The column that takes the room left over, cut short with an ellipsis.
  wide: { width: "100%", maxWidth: 0, overflow: "hidden", textOverflow: "ellipsis" },
  row: {
    backgroundColor: { default: "transparent", ":hover": colors.hover },
    cursor: "pointer",
  },
  // A row's name: a button for the keyboard; a click on it opens the row.
  name: {
    padding: 0,
    borderWidth: 0,
    fontWeight: 600,
    textAlign: "left",
    backgroundColor: "transparent",
    color: colors.text,
    cursor: "pointer",
  },
  // A heading row inside the table, such as a year, on a darker band
  // like the section headings in Music and Mail.
  group: {
    height: 34,
    paddingBlock: 0,
    paddingInline: 14,
    fontSize: 12,
    color: colors.muted,
    backgroundColor: colors.window,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors.surface2,
  },
  groupName: { marginRight: 10, fontSize: 13, fontWeight: 700, color: colors.text },
  // A heading that folds its rows away: a chevron, then its name.
  groupToggle: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    padding: 0,
    borderWidth: 0,
    backgroundColor: "transparent",
    color: colors.muted,
    cursor: "pointer",
  },
  groupChevron: { display: "flex", transitionProperty: "transform", transitionDuration: "0.15s" },
  groupFolded: { transform: "rotate(-90deg)" },
  // A row under a heading that folds, indented past the heading's chevron.
  child: { paddingLeft: 32 },
  sort: {
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    padding: 0,
    borderWidth: 0,
    fontSize: 12,
    fontWeight: 600,
    backgroundColor: "transparent",
    color: { default: colors.muted, ":hover": colors.text },
    cursor: "pointer",
  },
  sortOn: { color: colors.text },
  arrow: { display: "flex" },
  up: { transform: "rotate(180deg)" },
});

/** A column's header: click to sort by it, again to flip. */
export function SortHeader<K extends string>({
  label,
  column,
  sort,
  numeric = false,
  onSort,
}: {
  label: string;
  column: K;
  sort: Sort<K>;
  numeric?: boolean;
  onSort: (column: K) => void;
}) {
  const on = sort.key === column;
  return (
    <th
      aria-sort={on ? (sort.down ? "descending" : "ascending") : undefined}
      {...stylex.props(table.th, numeric && table.num)}
    >
      <button type="button" onClick={() => onSort(column)} {...stylex.props(table.sort, on && table.sortOn)}>
        {label}
        {on && (
          <span {...stylex.props(table.arrow, !sort.down && table.up)}>
            <Icon name="chevron" size={12} />
          </span>
        )}
      </button>
    </th>
  );
}
