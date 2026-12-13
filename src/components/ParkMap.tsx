// A downloaded park: its map, opening on the waymarked routes, with the
// park's figures, routes and trips in a panel beside it.
import { useEffect, useMemo, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { api, day, errorText, type ParkSummary, type TripEntry } from "../api";
import type { Parks } from "../hooks/useParks";
import { useRecent } from "../hooks/useRecent";
import { useTrips } from "../hooks/useTrips";
import { parkRoutes, routesBBox } from "../map/routes";
import type { Park } from "../map/types";
import { Button, Icon, ui } from "../ui";
import { colors, layout } from "../tokens.stylex";
import { DownloadStatus } from "./DownloadStatus";
import { MapCanvas } from "./MapCanvas";
import { ParkInfo } from "./ParkInfo";

type Trip = Exclude<TripEntry, { error: string }>;

/** Room round the routes when the map opens on them. */
const ROUTE_MARGIN_M = 300;

/** The layout a map page shares: a toolbar, the map, an attribution footer. */
export const mapPage = stylex.create({
  root: {
    height: "100%",
    display: "flex",
    flexDirection: "column",
    backgroundColor: colors.window,
    color: colors.text,
  },
  bar: {
    display: "flex",
    alignItems: "center",
    gap: 16,
    minHeight: layout.toolbarHeight,
    paddingLeft: layout.trafficLights,
    paddingRight: 16,
    backgroundColor: colors.bar,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors.border,
  },
  title: { display: "flex", flexDirection: "column", minWidth: 0, flexGrow: "1", flexShrink: "1", flexBasis: "auto" },
  name: { fontWeight: 600, fontSize: 15 },
  meta: { fontSize: 12, color: colors.muted },
  center: {
    flexGrow: "1",
    flexShrink: "1",
    flexBasis: "auto",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  footer: {
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: 8,
    paddingBlock: 6,
    paddingInline: 16,
    fontSize: 12,
    color: colors.muted,
    backgroundColor: colors.bar,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors.border,
  },
});

const styles = stylex.create({
  status: { flexGrow: "0", flexShrink: "1", flexBasis: "380px", minWidth: 0 },
  // The name and the data's date on one line, as on the home page's toolbar.
  title: {
    display: "flex",
    alignItems: "baseline",
    gap: 8,
    minWidth: 0,
    flexGrow: "1",
    flexShrink: "1",
    flexBasis: "auto",
  },
  name: {
    margin: 0,
    fontSize: 15,
    fontWeight: 700,
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  date: { fontSize: 13, color: colors.muted, whiteSpace: "nowrap" },
  body: { flexGrow: "1", flexShrink: "1", flexBasis: 0, minHeight: 0, display: "flex" },
});

export function ParkMap({
  summary,
  parks,
  back,
  onBack,
  onOpenTrip,
}: {
  summary: ParkSummary;
  parks: Parks;
  /** The page going back leads to, for the back button. */
  back: string;
  onBack: () => void;
  onOpenTrip: (file: string) => void;
}) {
  const [park, setPark] = useState<Park | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The ways of the route under the pointer in the panel.
  const [lit, setLit] = useState<string[] | null>(null);
  const { trips } = useTrips();
  const recent = useRecent();
  const revision = parks.revisions[summary.id] ?? 0;
  const dl = parks.downloads[summary.osmId];

  // Reload after a fresh download replaced the park file.
  useEffect(() => {
    let live = true;
    api.loadPark(summary.id).then(
      (p) => live && (setPark(p), setError(null)),
      (e) => live && setError(errorText(e)),
    );
    return () => {
      live = false;
    };
  }, [summary.id, revision]);

  const routes = useMemo(() => (park ? parkRoutes(park) : []), [park]);
  // The map opens on the waymarked routes, ⌘0 shows the whole park.
  const focus = useMemo(() => (park && routesBBox(park, routes, ROUTE_MARGIN_M)) ?? undefined, [park, routes]);
  const here = trips
    .filter((t): t is Trip => !("error" in t) && t.parkId === summary.id)
    .sort((a, b) => b.date.localeCompare(a.date));
  const current = park ?? summary;
  return (
    <div {...stylex.props(mapPage.root)}>
      <header data-tauri-drag-region {...stylex.props(mapPage.bar)}>
        <Button variant="ghost" onClick={onBack}>
          <Icon name="back" />
          {back}
        </Button>
        <div data-tauri-drag-region {...stylex.props(styles.title)}>
          <h1 title={current.osmId} {...stylex.props(styles.name)}>
            {current.name}
          </h1>
          <span {...stylex.props(styles.date)}>OSM 数据 {day(current.osmBase)}</span>
        </div>
        {dl && (
          <div {...stylex.props(styles.status)}>
            <DownloadStatus download={dl} oneLine />
          </div>
        )}
        <Button
          variant="ghost"
          disabled={!!dl && !dl.error}
          onClick={() => parks.download(summary.osmId, summary.name)}
        >
          <Icon name="refresh" />
          重新下载
        </Button>
      </header>
      {park ? (
        <div {...stylex.props(styles.body)}>
          <MapCanvas park={park} focus={focus} credit highlight={lit ?? undefined} />
          <ParkInfo
            summary={summary}
            routes={routes}
            trips={here}
            onHighlight={setLit}
            onOpenTrip={(t) => {
              recent.add(t.id);
              onOpenTrip(t.file);
            }}
          />
        </div>
      ) : (
        <div {...stylex.props(mapPage.center)}>
          {error ? (
            <p {...stylex.props(ui.error)}>打不开这个公园：{error}。可以点右上角「重新下载」。</p>
          ) : (
            <p {...stylex.props(ui.note)}>正在打开…</p>
          )}
        </div>
      )}
    </div>
  );
}
