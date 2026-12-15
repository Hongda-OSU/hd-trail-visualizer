// The 出行 page: every trip in one table that sorts by any column.
// Sorted by date, the rows fall into years, each under a heading that
// folds it away, as in Finder's list view.
import { useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { km, shortPark, type TripEntry } from "../api";
import { Icon, nextSort, SortHeader, table, ui, type Sort } from "../ui";

type Trip = Exclude<TripEntry, { error: string }>;
type Bad = Extract<TripEntry, { error: string }>;
type Column = "title" | "park" | "date" | "steps" | "walk" | "drive";

const COLUMNS: { key: Column; label: string; numeric?: boolean }[] = [
  { key: "title", label: "标题" },
  { key: "park", label: "公园" },
  { key: "date", label: "日期" },
  { key: "steps", label: "段", numeric: true },
  { key: "walk", label: "步行", numeric: true },
  { key: "drive", label: "开车", numeric: true },
];

function value(t: Trip, c: Column): string | number {
  if (c === "title") return t.title;
  if (c === "park") return t.parkName;
  if (c === "date") return t.date;
  if (c === "steps") return t.steps;
  return c === "walk" ? t.walkMeters : t.driveMeters;
}

/** Sorted by `s`; ties go newest first. */
function sorted(trips: Trip[], s: Sort<Column>): Trip[] {
  return [...trips].sort((a, b) => {
    const x = value(a, s.key);
    const y = value(b, s.key);
    const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "zh");
    return (s.down ? -c : c) || b.date.localeCompare(a.date);
  });
}

/** Runs of trips in the same year, in the order given. */
function byYear(trips: Trip[]): { year: string; trips: Trip[] }[] {
  const groups: { year: string; trips: Trip[] }[] = [];
  for (const t of trips) {
    const year = t.date.slice(0, 4);
    const last = groups[groups.length - 1];
    if (last?.year === year) last.trips.push(t);
    else groups.push({ year, trips: [t] });
  }
  return groups;
}

/** Where the folded years are kept, so they stay folded. */
const FOLDED_YEARS = "foldedYears";

function readFolded(): string[] {
  try {
    const years: unknown = JSON.parse(localStorage.getItem(FOLDED_YEARS) ?? "[]");
    return Array.isArray(years) ? years.filter((y): y is string => typeof y === "string") : [];
  } catch {
    return [];
  }
}

export function TripTable({ trips, onOpen }: { trips: TripEntry[]; onOpen: (t: Trip) => void }) {
  const [sort, setSort] = useState<Sort<Column>>({ key: "date", down: true });
  const [folded, setFolded] = useState(readFolded);
  const toggle = (year: string) => {
    const next = folded.includes(year) ? folded.filter((y) => y !== year) : [...folded, year];
    localStorage.setItem(FOLDED_YEARS, JSON.stringify(next));
    setFolded(next);
  };
  const good = trips.filter((t): t is Trip => !("error" in t));
  const bad = trips.filter((t): t is Bad => "error" in t);
  const rows = sorted(good, sort);
  const groups = sort.key === "date" ? byYear(rows) : [{ year: "", trips: rows }];
  const onSort = (c: Column) => setSort(nextSort(sort, c, c !== "title" && c !== "park"));

  return (
    <div {...stylex.props(table.frame)}>
      <table {...stylex.props(table.table)}>
        <thead>
          <tr>
            {COLUMNS.map((c) => (
              <SortHeader key={c.key} label={c.label} column={c.key} sort={sort} numeric={c.numeric} onSort={onSort} />
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => [
            g.year && (
              <tr key={g.year}>
                <td colSpan={COLUMNS.length} {...stylex.props(table.group)}>
                  <button
                    type="button"
                    aria-expanded={!folded.includes(g.year)}
                    onClick={() => toggle(g.year)}
                    {...stylex.props(table.groupToggle)}
                  >
                    <span {...stylex.props(table.groupChevron, folded.includes(g.year) && table.groupFolded)}>
                      <Icon name="chevron" size={12} />
                    </span>
                    <span {...stylex.props(table.groupName)}>{g.year} 年</span>
                  </button>
                </td>
              </tr>
            ),
            ...(folded.includes(g.year) ? [] : g.trips).map((t) => (
              <tr key={t.file} onClick={() => onOpen(t)} {...stylex.props(table.row)}>
                <td {...stylex.props(table.td, table.wide, !!g.year && table.child)}>
                  <button type="button" title={t.title} {...stylex.props(table.name)}>
                    {t.title || "（没有标题）"}
                  </button>
                </td>
                <td {...stylex.props(table.td, table.muted)}>
                  {shortPark(t.parkName)}
                  {t.parkMissing && <span {...stylex.props(ui.error)}> · 公园文件不在</span>}
                </td>
                <td {...stylex.props(table.td, table.muted)}>{t.date}</td>
                <td {...stylex.props(table.td, table.num, table.muted)}>{t.steps || "—"}</td>
                <td {...stylex.props(table.td, table.num)}>{t.steps ? km(t.walkMeters) : "—"}</td>
                <td {...stylex.props(table.td, table.num, table.muted)}>{t.driveMeters ? km(t.driveMeters) : "—"}</td>
              </tr>
            )),
          ])}
          {bad.length > 0 && (
            <tr>
              <td colSpan={COLUMNS.length} {...stylex.props(table.group)}>
                <span {...stylex.props(table.groupName)}>读不了的文件</span>
              </td>
            </tr>
          )}
          {bad.map((b) => (
            <tr key={b.file}>
              <td {...stylex.props(table.td, table.muted)}>{b.file}</td>
              <td colSpan={COLUMNS.length - 1} {...stylex.props(table.td, table.wide, ui.error)}>
                {b.error}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
