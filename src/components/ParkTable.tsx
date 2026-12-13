// The 公园 page: the downloaded parks in a table that sorts by any
// column, with how often each was visited and what its map holds.
import { useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { day, km, type ParkSummary } from "../api";
import type { Parks } from "../hooks/useParks";
import { Button, Icon, nextSort, SortHeader, table, type Sort } from "../ui";
import { DownloadStatus } from "./DownloadStatus";

type Column = "name" | "trips" | "named" | "trail" | "lakes" | "osm";

const COLUMNS: { key: Column; label: string; numeric?: boolean }[] = [
  { key: "name", label: "公园" },
  { key: "trips", label: "出行", numeric: true },
  { key: "named", label: "有名字的步道", numeric: true },
  { key: "trail", label: "步道总长", numeric: true },
  { key: "lakes", label: "湖", numeric: true },
  { key: "osm", label: "OSM 数据" },
];

const styles = stylex.create({
  action: { width: 1, paddingRight: 6 },
  status: { height: "auto", paddingBottom: 8, whiteSpace: "normal" },
});

/** Whole kilometres, or one decimal under 10 km. */
function trailKm(m: number): string {
  return m < 10_000 ? km(m) : `${Math.round(m / 1000)} km`;
}

export function ParkTable({
  parks,
  visits,
  onOpen,
}: {
  parks: Parks;
  /** Trips per park id. */
  visits: Map<string, number>;
  onOpen: (p: ParkSummary) => void;
}) {
  const [sort, setSort] = useState<Sort<Column>>({ key: "trips", down: true });
  const value = (p: ParkSummary, c: Column): string | number => {
    if (c === "name") return p.name;
    if (c === "trips") return visits.get(p.id) ?? 0;
    if (c === "named") return p.namedTrails;
    if (c === "trail") return p.trailMeters;
    if (c === "lakes") return p.lakes;
    return p.osmBase;
  };
  // Ties go by name.
  const rows = [...parks.parks].sort((a, b) => {
    const x = value(a, sort.key);
    const y = value(b, sort.key);
    const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
    return (sort.down ? -c : c) || a.name.localeCompare(b.name);
  });
  const onSort = (c: Column) => setSort(nextSort(sort, c, c !== "name"));

  return (
    <div {...stylex.props(table.frame)}>
      <table aria-label="已下载的公园" {...stylex.props(table.table)}>
        <thead>
          <tr>
            {COLUMNS.map((c) => (
              <SortHeader key={c.key} label={c.label} column={c.key} sort={sort} numeric={c.numeric} onSort={onSort} />
            ))}
            <th aria-label="重新下载" {...stylex.props(table.th, styles.action)} />
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => {
            const dl = parks.downloads[p.osmId];
            const n = visits.get(p.id) ?? 0;
            return [
              <tr key={p.id} onClick={() => onOpen(p)} {...stylex.props(table.row)}>
                <td {...stylex.props(table.td, table.wide)}>
                  <button type="button" title={p.name} {...stylex.props(table.name)}>
                    {p.name}
                  </button>
                </td>
                <td {...stylex.props(table.td, table.num, !n && table.muted)}>{n ? `${n} 次` : "—"}</td>
                <td {...stylex.props(table.td, table.num, table.muted)}>
                  {p.namedTrails ? `${p.namedTrails} 条` : "—"}
                </td>
                <td {...stylex.props(table.td, table.num, table.muted)}>{trailKm(p.trailMeters)}</td>
                <td {...stylex.props(table.td, table.num, table.muted)}>{p.lakes || "—"}</td>
                <td {...stylex.props(table.td, table.muted)}>{day(p.osmBase)}</td>
                <td {...stylex.props(table.td, styles.action)}>
                  <Button
                    variant="ghost"
                    aria-label={`重新下载 ${p.name}`}
                    title="重新下载"
                    disabled={!!dl && !dl.error}
                    onClick={(e) => {
                      e.stopPropagation();
                      parks.download(p.osmId, p.name);
                    }}
                  >
                    <Icon name="refresh" />
                  </Button>
                </td>
              </tr>,
              dl && (
                <tr key={`${p.id}-download`}>
                  <td colSpan={COLUMNS.length + 1} {...stylex.props(table.td, styles.status)}>
                    <DownloadStatus download={dl} />
                  </td>
                </tr>
              ),
            ];
          })}
        </tbody>
      </table>
    </div>
  );
}
