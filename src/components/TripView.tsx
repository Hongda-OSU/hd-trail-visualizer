// A trip over its park's map, open for editing: trace walks or place
// points, drag them, add, split, rub out and delete steps, add pins and
// photos, write notes, undo, change its title or date from its title in
// the toolbar; and from there, its export page.
// It saves itself, and asks first when going back, closing the window
// or quitting would lose something.
import { useEffect, useMemo, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { api, errorText, osmIdOf } from "../api";
import type { Parks } from "../hooks/useParks";
import { useLook } from "../hooks/useLook";
import { usePhotoPictures } from "../hooks/usePhotoPictures";
import { useTripEditor } from "../hooks/useTripEditor";
import { finishedSteps } from "../map/export";
import { parkFrame } from "../map/projection";
import type { LngLat, Park } from "../map/types";
import { canPlace, canTrace, drawable } from "../tripEdit";
import { placed } from "../tripPhotos";
import { Button, Dialog, Icon, ui } from "../ui";
import { DownloadStatus } from "./DownloadStatus";
import { ExportView } from "./ExportView";
import { LookSwitch } from "./LookSwitch";
import { MapCanvas, type Handle, type Mark } from "./MapCanvas";
import { mapPage } from "./ParkMap";
import { StepList } from "./StepList";
import { TripTitle } from "./TripTitle";

const styles = stylex.create({
  body: { flexGrow: "1", flexShrink: "1", flexBasis: "auto", minHeight: 0, display: "flex" },
  // The undo icon has its own room round it, so it stands nearer the export button than the bar's gap.
  actions: { display: "flex", alignItems: "center", gap: 4 },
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
  problem: { display: "flex", flexDirection: "column", alignItems: "center", gap: 12, maxWidth: 420 },
  status: { alignSelf: "stretch" },
  lost: { margin: 0, lineHeight: 1.5 },
});

/** How long pins and photos must stay as they are before the map draws them again, so typing a name redraws once. */
const PIN_REDRAW_MS = 300;

export function TripView({
  file,
  parks,
  back: backTo,
  onBack,
}: {
  file: string;
  parks: Parks;
  /** The page going back leads to, for the back button. */
  back: string;
  onBack: () => void;
}) {
  const editor = useTripEditor(file);
  // Handles and dots take the colours of the look the map is shown in.
  const [look] = useLook();
  const { trip, steps, undo, flush } = editor;
  const [park, setPark] = useState<Park | null>(null);
  const [parkError, setParkError] = useState<string | null>(null);
  /** What the confirm dialog would do on 仍然…, when it is open. */
  const [leaving, setLeaving] = useState<"back" | "quit" | null>(null);
  const [exporting, setExporting] = useState(false);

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

  // ⌘Z undoes an edit on the map, and Esc stops waiting for a click to
  // split a walk or place a pin, or puts away a tool; in a text box ⌘Z
  // undoes the typing, and under a dialog both wait. A text box nothing
  // was typed in has nothing to undo, so there ⌘Z undoes on the map: a
  // pin just placed has the focus in its empty name. On the export page
  // Esc goes back to editing.
  const { cancelPick } = editor;
  useEffect(() => {
    const typedIn = new WeakSet<Element>();
    const onInput = (e: Event) => {
      if (e.target instanceof Element) typedIn.add(e.target);
    };
    const onKey = (e: KeyboardEvent) => {
      const undoes = e.metaKey && !e.shiftKey && e.key.toLowerCase() === "z";
      const box = e.target instanceof Element ? e.target.closest("input, textarea, select, dialog") : null;
      const untouched = !!box?.matches("input, textarea") && !box.closest("dialog") && !typedIn.has(box);
      if (box && !(undoes && untouched)) return;
      if (exporting) return e.key === "Escape" ? setExporting(false) : undefined;
      if (e.key === "Escape") return cancelPick();
      if (!undoes) return;
      e.preventDefault();
      undo();
    };
    window.addEventListener("input", onInput);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("input", onInput);
      window.removeEventListener("keydown", onKey);
    };
  }, [undo, cancelPick, exporting]);

  // The selected step's placed points can be dragged, once it is no
  // longer a walk that could be traced: a stroke begins where the walk
  // starts, which would grab its first point instead.
  const current = steps.find((s) => s.key === editor.selected);
  const picking = editor.splitting || editor.erasing || editor.redrawing;
  const movable = !picking && current && canPlace(current) && !canTrace(current) ? current : undefined;
  const pin = editor.pins.find((p) => p.id === editor.selectedPin);
  const photo = editor.photos.find((p) => p.id === editor.selectedPhoto);
  // A photo with no place yet follows the pointer until a click gives it one.
  const unplaced = photo && !placed(photo) ? photo : undefined;
  // Where the selected pin is, or where the selected photo was taken: a dot to drag.
  const spot = pin?.lngLat ?? photo?.lngLat;
  const handles = useMemo<Handle[]>(() => {
    if (spot) return [{ at: spot, color: look.ink }];
    return movable?.points.map((at) => ({ at, color: look[movable.mode].stroke })) ?? [];
  }, [movable, spot, look]);
  const frame = useMemo(() => park && parkFrame(park.bbox), [park]);
  // A photo's place stays on the map: past its edges nothing is drawn.
  const onMap = useMemo(
    () =>
      ([lng, lat]: LngLat): LngLat =>
        frame ? [Math.max(frame[0], Math.min(frame[2], lng)), Math.max(frame[1], Math.min(frame[3], lat))] : [lng, lat],
    [frame],
  );
  const { dragPoint, dragPin, dragPhotoPlace, placePhoto } = editor;
  const onDragHandle = useMemo(() => {
    if (pin) return (_: number, at: LngLat, _snapM: number, done: boolean) => dragPin(at, done);
    if (photo) return (_: number, at: LngLat, _snapM: number, done: boolean) => dragPhotoPlace(onMap(at), done);
    return movable && dragPoint;
  }, [movable, pin, photo, dragPoint, dragPin, dragPhotoPlace, onMap]);
  // Other steps without a line yet show their placed points as dots, and
  // so does a placed walk being rubbed out; the map shows a stroke itself
  // until its line is drawn.
  const rubbing = editor.erasing ? current : undefined;
  const marks = useMemo<Mark[]>(
    () =>
      steps
        .filter((s) => s.input === "points" && ((!drawable(s) && s !== movable) || s === rubbing))
        .flatMap((s) => s.points.map((at) => ({ at, color: look[s.mode].stroke }))),
    [steps, movable, rubbing, look],
  );
  let onPick;
  if (unplaced) onPick = (at: LngLat) => placePhoto(onMap(at));
  else if (editor.placingPin) onPick = editor.addPin;
  else if (editor.splitting) onPick = editor.splitAt;
  else if (!picking && current && canPlace(current)) onPick = editor.addPoint;
  let onStroke;
  if (editor.redrawing) onStroke = editor.redrawAlong;
  else if (!picking && current && canTrace(current)) onStroke = editor.addStroke;

  // The map draws pins and photos a moment after they change; a dragged
  // pin's ring follows the pointer meanwhile, and a stamp stays where it
  // was dropped.
  const live = editor.drawing;
  const [pins, photos] = [live?.pins, live?.photos];
  const [settled, setSettled] = useState<{ pins: typeof pins; photos: typeof photos } | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setSettled({ pins, photos }), PIN_REDRAW_MS);
    return () => clearTimeout(timer);
  }, [pins, photos]);
  const drawing = useMemo(
    () => live && { ...live, pins: settled?.pins ?? live.pins, photos: settled ? settled.photos : live.photos },
    [live, settled],
  );

  const files = useMemo(() => editor.photos.map((p) => p.file), [editor.photos]);
  const pictures = usePhotoPictures(trip?.id, files);
  // A stamp takes a press unless the next click is for something else.
  const stampsLive = !picking && !editor.placingPin && !unplaced;

  const back = async () => {
    if (await flush()) onBack();
    else setLeaving("back");
  };
  const { asSaved } = editor;
  const canExport = !!asSaved && finishedSteps(asSaved.steps).length > 0;
  // The export page shows the trip as its file holds it, so save first.
  const openExport = async () => {
    await flush();
    setExporting(true);
  };

  // Rust asks the page before the window closes or the app quits.
  const unsaved = editor.unsaved !== null;
  useEffect(() => {
    void api.setUnsaved(unsaved);
  }, [unsaved]);
  useEffect(() => {
    let live = true;
    let stop: (() => void) | undefined;
    void api
      .onCloseRequest(async () => {
        if (await flush()) void api.quitAnyway();
        else setLeaving("quit");
      })
      .then((unlisten) => (live ? (stop = unlisten) : unlisten()));
    return () => {
      live = false;
      stop?.();
      void api.setUnsaved(false);
    };
  }, [flush]);

  const leaveDialog = leaving && (
    <Dialog labelledBy="leave-title" onClose={() => setLeaving(null)}>
      <div {...stylex.props(ui.dialogBody)}>
        <h2 id="leave-title" {...stylex.props(ui.dialogTitle)}>
          {leaving === "back" ? "离开这次出行？" : "退出 App？"}
        </h2>
        <p {...stylex.props(styles.lost)}>
          {editor.unsaved ?? "改动还没保存完。"}现在{leaving === "back" ? "离开" : "退出"}，这些会丢掉。
        </p>
        <div {...stylex.props(ui.dialogActions)}>
          <Button onClick={() => (leaving === "back" ? onBack() : void api.quitAnyway())}>
            {leaving === "back" ? "仍然离开" : "仍然退出"}
          </Button>
          <Button variant="primary" data-autofocus onClick={() => setLeaving(null)}>
            留下
          </Button>
        </div>
      </div>
    </Dialog>
  );

  if (exporting && trip && park && asSaved) {
    return (
      <>
        <ExportView
          file={editor.file}
          park={park}
          trip={asSaved}
          saveError={editor.saveError}
          onBack={() => setExporting(false)}
        />
        {leaveDialog}
      </>
    );
  }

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
          {backTo}
        </Button>
        {trip ? (
          <TripTitle
            title={trip.title}
            date={trip.date}
            parkName={trip.parkName}
            onTitle={editor.setTitle}
            onDate={editor.setDate}
          />
        ) : (
          <div data-tauri-drag-region {...stylex.props(mapPage.title)}>
            <span {...stylex.props(mapPage.name)}>{file}</span>
          </div>
        )}
        {/* Exporting is what the page leads to: the bar's one filled button. Undo is mostly ⌘Z, and only an icon. */}
        <div {...stylex.props(styles.actions)}>
          <Button variant="ghost" disabled={!editor.canUndo} aria-label="撤销" title="撤销（⌘Z）" onClick={undo}>
            <Icon name="undo" size={17} />
          </Button>
          <Button
            variant="accent"
            disabled={!canExport || !park}
            title={canExport ? "导出图片或 trip.json" : "还没有画完的路线"}
            onClick={openExport}
          >
            <Icon name="share" />
            导出
          </Button>
        </div>
      </header>
      <div {...stylex.props(styles.body)}>
        {trip && park && frame ? (
          <>
            <div {...stylex.props(styles.map)}>
              <MapCanvas
                park={park}
                trip={drawing ?? undefined}
                marks={marks}
                onPick={onPick}
                onStroke={onStroke}
                handles={handles}
                onDragHandle={onDragHandle}
                onErase={editor.erasing ? editor.eraseAlong : undefined}
                pictures={pictures}
                photo={editor.selectedPhoto}
                onPhoto={stampsLive ? editor.selectPhoto : undefined}
                onMoveStamp={stampsLive ? editor.moveStamp : undefined}
                following={unplaced}
                credit
              />
              <LookSwitch />
            </div>
            <StepList editor={editor} pictures={pictures} frame={frame} />
          </>
        ) : (
          <div {...stylex.props(mapPage.center)}>{waiting}</div>
        )}
      </div>
      {leaveDialog}
    </div>
  );
}
