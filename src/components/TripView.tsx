// One trip drawn over its park's map. Read-only for now; the editor
// grows out of this page.
import { useEffect, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { api, day, errorText, osmIdOf } from "../api";
import type { Parks } from "../hooks/useParks";
import type { Park, Trip } from "../map/types";
import { Button, Icon, ui } from "../ui";
import { DownloadStatus } from "./DownloadStatus";
import { MapCanvas } from "./MapCanvas";
import { mapPage } from "./ParkMap";

const styles = stylex.create({
  problem: { display: "flex", flexDirection: "column", alignItems: "center", gap: 12, maxWidth: 420 },
  status: { alignSelf: "stretch" },
});

export function TripView({ file, parks, onBack }: { file: string; parks: Parks; onBack: () => void }) {
  const [trip, setTrip] = useState<Trip | null>(null);
  const [tripError, setTripError] = useState<string | null>(null);
  const [park, setPark] = useState<Park | null>(null);
  const [parkError, setParkError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api.loadTrip(file).then(
      (t) => live && setTrip(t),
      (e) => live && setTripError(errorText(e)),
    );
    return () => {
      live = false;
    };
  }, [file]);

  const parkId = trip?.parkId;
  const revision = parkId ? (parks.revisions[parkId] ?? 0) : 0;
  // Loads again once a download has put the park file back.
  useEffect(() => {
    if (!parkId) return;
    let live = true;
    api.loadPark(parkId).then(
      (p) => live && (setPark(p), setParkError(null)),
      (e) => live && setParkError(errorText(e)),
    );
    return () => {
      live = false;
    };
  }, [parkId, revision]);

  const osmId = parkId && osmIdOf(parkId);
  const dl = osmId ? parks.downloads[osmId] : undefined;

  // What shows in place of the map until it can be drawn.
  let waiting;
  if (tripError) {
    waiting = <p {...stylex.props(ui.error)}>打不开这次出行：{tripError}</p>;
  } else if (trip && osmId && parkError) {
    waiting = (
      <div {...stylex.props(styles.problem)}>
        <p {...stylex.props(ui.error)}>
          打不开 {trip.parkName} 的公园文件：{parkError}。重新下载后就能看到这次出行。
        </p>
        <Button variant="accent" disabled={!!dl && !dl.error} onClick={() => parks.download(osmId, trip.parkName)}>
          <Icon name="download" />
          重新下载 {trip.parkName}
        </Button>
        {dl && (
          <div {...stylex.props(styles.status)}>
            <DownloadStatus download={dl} />
          </div>
        )}
      </div>
    );
  } else {
    waiting = <p {...stylex.props(ui.note)}>正在打开…</p>;
  }

  return (
    <div {...stylex.props(mapPage.root)}>
      <header data-tauri-drag-region {...stylex.props(mapPage.bar)}>
        <Button variant="ghost" onClick={onBack}>
          <Icon name="back" />
          出行
        </Button>
        <div data-tauri-drag-region {...stylex.props(mapPage.title)}>
          <span {...stylex.props(mapPage.name)}>{trip ? trip.title || "（没有标题）" : file}</span>
          {trip && (
            <span {...stylex.props(mapPage.meta)}>
              {trip.date} · {trip.parkName}
            </span>
          )}
        </div>
      </header>
      {trip && park ? <MapCanvas park={park} trip={trip} /> : <div {...stylex.props(mapPage.center)}>{waiting}</div>}
      <footer {...stylex.props(mapPage.footer)}>
        <span>{park ? `${park.name} · ${park.osmId} · OSM 数据 ${day(park.osmBase)}` : ""}</span>
        <span>© OpenStreetMap contributors</span>
      </footer>
    </div>
  );
}
