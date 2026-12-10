// A trip over its park's map, open for editing: click the map to place
// points, add and delete steps, write notes, undo. It saves itself.
import { useEffect, useMemo, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { api, day, errorText, osmIdOf } from "../api";
import type { Parks } from "../hooks/useParks";
import { useTripEditor } from "../hooks/useTripEditor";
import { crayon } from "../map/styles";
import type { Park } from "../map/types";
import { drawable } from "../tripEdit";
import { Button, Icon, ui } from "../ui";
import { DownloadStatus } from "./DownloadStatus";
import { MapCanvas, type Mark } from "./MapCanvas";
import { mapPage } from "./ParkMap";
import { StepList } from "./StepList";

const styles = stylex.create({
  body: { flexGrow: "1", flexShrink: "1", flexBasis: "auto", minHeight: 0, display: "flex" },
  map: { flexGrow: "1", flexShrink: "1", flexBasis: "auto", minWidth: 0, display: "flex", flexDirection: "column" },
  problem: { display: "flex", flexDirection: "column", alignItems: "center", gap: 12, maxWidth: 420 },
  status: { alignSelf: "stretch" },
});

export function TripView({ file, parks, onBack }: { file: string; parks: Parks; onBack: () => void }) {
  const editor = useTripEditor(file);
  const { trip, steps, undo } = editor;
  const [park, setPark] = useState<Park | null>(null);
  const [parkError, setParkError] = useState<string | null>(null);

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

  // ⌘Z undoes an edit on the map; in a text box it undoes the typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.metaKey || e.shiftKey || e.key.toLowerCase() !== "z") return;
      if (e.target instanceof Element && e.target.closest("input, textarea, select")) return;
      e.preventDefault();
      undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo]);

  // A step without a line yet shows its points as dots.
  const marks = useMemo<Mark[]>(
    () =>
      steps.filter((s) => !drawable(s)).flatMap((s) => s.points.map((at) => ({ at, color: crayon[s.mode].stroke }))),
    [steps],
  );

  const back = async () => {
    await editor.flush();
    onBack();
  };

  // What shows in place of the map until it can be drawn.
  let waiting;
  if (editor.loadError) {
    waiting = <p {...stylex.props(ui.error)}>打不开这次出行：{editor.loadError}</p>;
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
        <Button variant="ghost" onClick={back}>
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
        <Button disabled={!editor.canUndo} title="撤销（⌘Z）" onClick={undo}>
          <Icon name="undo" />
          撤销
        </Button>
      </header>
      <div {...stylex.props(styles.body)}>
        {trip && park ? (
          <>
            <div {...stylex.props(styles.map)}>
              <MapCanvas
                park={park}
                trip={editor.drawing ?? undefined}
                marks={marks}
                onPick={editor.selected === null ? undefined : editor.addPoint}
              />
            </div>
            <StepList editor={editor} />
          </>
        ) : (
          <div {...stylex.props(mapPage.center)}>{waiting}</div>
        )}
      </div>
      <footer {...stylex.props(mapPage.footer)}>
        <span>{park ? `${park.name} · ${park.osmId} · OSM 数据 ${day(park.osmBase)}` : ""}</span>
        <span>© OpenStreetMap contributors</span>
      </footer>
    </div>
  );
}
