// A downloaded park: its map, opening on the waymarked routes, with the
// park's figures, routes and trips in a panel beside it. A park nobody
// has mapped routes for lists its places instead, by how far each is
// from the visitor centre, as such a park's own map does.
import { useEffect, useMemo, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { api, errorText, type ParkSummary, type Places, type TripEntry } from "../api";
import type { Parks } from "../hooks/useParks";
import { useRecent } from "../hooks/useRecent";
import { useTrips } from "../hooks/useTrips";
import { linesBBox, parkRoutes, routesBBox } from "../map/routes";
import type { LngLat, Park } from "../map/types";
import { Button, Icon, ui } from "../ui";
import { colors, layout } from "../tokens.stylex";
import { DownloadStatus } from "./DownloadStatus";
import { LookSwitch } from "./LookSwitch";
import { MapCanvas, type Dot } from "./MapCanvas";
import { ParkInfo } from "./ParkInfo";

type Trip = Exclude<TripEntry, { error: string }>;

/** Room round the routes when the map opens on them. */
const ROUTE_MARGIN_M = 300;

/** The layout a map page shares: a toolbar over the map, which carries its own attribution. */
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
});

const styles = stylex.create({
  status: { flexGrow: "0", flexShrink: "1", flexBasis: "380px", minWidth: 0 },
  // The park's name, as on the home page's toolbar.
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
  body: { flexGrow: "1", flexShrink: "1", flexBasis: 0, minHeight: 0, display: "flex" },
  // Positioned, for the look switch that floats over the map's corner.
  map: {
    position: "relative",
    flexGrow: "1",
    flexShrink: "1",
    flexBasis: "auto",
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
  },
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
  // The ways of the route under the pointer in the panel, or the way to the place under it.
  const [lit, setLit] = useState<string[] | null>(null);
  const [trace, setTrace] = useState<LngLat[] | null>(null);
  // The places found for a park, kept with the park they were found for.
  const [found, setFound] = useState<{ park: Park; places: Places | null } | null>(null);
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

  // Only a park with no mapped routes lists places.
  useEffect(() => {
    if (!park || park.routes.length > 0) return;
    let live = true;
    api.places(park.id).then(
      (places) => live && setFound({ park, places }),
      () => live && setFound({ park, places: null }),
    );
    return () => {
      live = false;
    };
  }, [park]);
  const places = park && park.routes.length === 0 && found?.park === park ? found.places : null;
  // Until its places are found the map does not know where to open, and would jump.
  const finding = !!park && park.routes.length === 0 && found?.park !== park;

  const routes = useMemo(() => (park ? parkRoutes(park) : []), [park]);
  // The map opens on the waymarked routes, or the ways to the places; ⌘0 shows the whole park.
  const focus = useMemo(() => {
    if (!park) return undefined;
    const box = places
      ? linesBBox(
          places.places.map((p) => p.path),
          ROUTE_MARGIN_M,
        )
      : routesBBox(park, routes, ROUTE_MARGIN_M);
    return box ?? undefined;
  }, [park, routes, places]);
  // Each place on the map under the number the panel lists it by.
  const dots = useMemo(
    (): Dot[] => (places?.places ?? []).map((p, i) => ({ at: p.at, label: String(i + 1), lit: p.path === trace })),
    [places, trace],
  );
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
      {park && !finding ? (
        <div {...stylex.props(styles.body)}>
          <div {...stylex.props(styles.map)}>
            <MapCanvas
              park={park}
              focus={focus}
              credit
              highlight={lit ?? undefined}
              trace={trace ?? undefined}
              dots={dots}
            />
            <LookSwitch />
          </div>
          <ParkInfo
            summary={summary}
            osmBase={current.osmBase}
            routes={routes}
            places={places}
            trips={here}
            onHighlight={setLit}
            onTrace={setTrace}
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
