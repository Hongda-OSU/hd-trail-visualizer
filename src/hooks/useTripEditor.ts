// The trip open in the editor: its steps, pins, photos and undo, walks
// routed through Rust, and saving a second after the last change. A
// failed save keeps the changes and tries again on the next one. Steps
// not yet complete and photos not yet on the map are not saved;
// `unsaved` says what leaving now would lose.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, errorText } from "../api";
import type { TripDrawing } from "../map/trip";
import type { BBox, LngLat, Mode, Pin, Trip } from "../map/types";
import * as edit from "../tripEdit";
import type { EditStep, Routed } from "../tripEdit";
import * as photo from "../tripPhotos";
import type { EditPhoto } from "../tripPhotos";
import { canErase, eraseLine, erasePoints, JOIN_SNAP_M, planErase } from "../tripErase";
import { canRedraw, planRedraw, redrawLine } from "../tripRedraw";
import { splitStep } from "../tripSplit";

const SAVE_DELAY_MS = 1000;
// What a trip not yet open has: the same arrays each time, so a page
// that watches them does not see a change in every render.
const NO_STEPS: EditStep[] = [];
const NO_PINS: Pin[] = [];
const NO_PHOTOS: EditPhoto[] = [];

/** What undo goes back to. */
interface Snapshot {
  steps: EditStep[];
  pins: Pin[];
  photos: EditPhoto[];
}

/** What adding photos came to. */
export interface PhotosAdded {
  /** Files that could not be added, and why. */
  failed: { name: string; error: string }[];
  added: number;
  /** How many of those added wait for a place on the map. */
  waiting: number;
}

/** What the map does to a walk: split it at a click, rub part of it out, or trace part of it again. */
type Tool = "split" | "erase" | "redraw";

/**
 * What the map edits: a step, a pin, a pin about to be placed, a photo,
 * or a walk under a tool. A photo with no place yet is given one by the
 * next click on the map.
 */
type Selection =
  | { kind: "step"; key: number }
  | { kind: "pin"; id: string }
  | { kind: "newPin" }
  | { kind: "photo"; id: string }
  | { kind: Tool; key: number };

interface Editing {
  /**
   * Everything but the steps and photos, with the pins as they are now;
   * its own `steps` and `photos` are the ones it was opened with.
   */
  trip: Trip;
  steps: EditStep[];
  photos: EditPhoto[];
  /** Earlier steps, pins and photos, newest last. */
  history: Snapshot[];
  selection: Selection | null;
  /** What there was before a point or pin began to be dragged; the drag goes into the history as one change. */
  dragFrom?: Snapshot;
}

const snapshot = (ed: Editing): Snapshot => ({ steps: ed.steps, pins: ed.trip.pins, photos: ed.photos });

const same = (a: Snapshot, b: Snapshot) => a.steps === b.steps && a.pins === b.pins && a.photos === b.photos;

/** `ed` with `next` in place of its steps, pins and photos. */
const withSnapshot = (ed: Editing, next: Snapshot): Editing => ({
  ...ed,
  steps: next.steps,
  photos: next.photos,
  trip: next.pins === ed.trip.pins ? ed.trip : { ...ed.trip, pins: next.pins },
});

/** Whether `ed` waits for a click on the map to place a pin or the selected photo. */
function waitsForPlace(ed: Editing): boolean {
  const now = ed.selection;
  if (now?.kind === "newPin") return true;
  return now?.kind === "photo" && ed.photos.some((p) => p.id === now.id && !photo.placed(p));
}

/** `ed` selecting `wanted` if it is still there, else its last step. */
function settle(ed: Editing, wanted: Selection | null): Editing {
  const there =
    !wanted ||
    ("key" in wanted && ed.steps.some((s) => s.key === wanted.key)) ||
    (wanted.kind === "pin" && ed.trip.pins.some((p) => p.id === wanted.id)) ||
    (wanted.kind === "photo" && ed.photos.some((p) => p.id === wanted.id)) ||
    wanted.kind === "newPin";
  const last = edit.last(ed.steps);
  return { ...ed, selection: there ? wanted : last ? { kind: "step", key: last.key } : null };
}

export function useTripEditor(openFile: string) {
  const [file, setFile] = useState(openFile);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savedJson, setSavedJson] = useState("");
  const [failedJson, setFailedJson] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  // savedJson as soon as a save lands, before the page renders it.
  const savedRef = useRef("");

  useEffect(() => {
    let live = true;
    api.loadTrip(openFile).then(
      (trip) => {
        if (!live) return;
        const steps = edit.fromTrip(trip);
        const last = edit.last(steps);
        const photos = trip.photos ?? NO_PHOTOS;
        setEditing({ trip, steps, photos, history: [], selection: last ? { kind: "step", key: last.key } : null });
        savedRef.current = JSON.stringify(edit.toTrip(trip, steps, photos));
        setSavedJson(savedRef.current);
      },
      (e) => live && setLoadError(errorText(e)),
    );
    return () => {
      live = false;
    };
  }, [openFile]);

  // Route replies by the points the line reaches with them, so undoing
  // back to points already routed needs no second request.
  const routes = useRef(new WeakMap<LngLat[], Routed>());
  const asked = useRef(new WeakSet<LngLat[]>());
  const parkId = editing?.trip.parkId;
  const steps = editing?.steps;
  useEffect(() => {
    if (!parkId || !steps) return;
    const apply = (key: number, upTo: LngLat[], routed: Routed) =>
      setEditing((ed) => ed && { ...ed, steps: edit.applyRoute(ed.steps, key, upTo, routed, !!ed.dragFrom) });
    for (const s of steps) {
      const ask = edit.nextRoute(s);
      if (!ask) continue;
      const { upTo } = ask;
      const known = routes.current.get(upTo);
      if (known) {
        apply(s.key, upTo, known);
        continue;
      }
      if (asked.current.has(upTo)) continue;
      asked.current.add(upTo);
      const reply =
        ask.kind === "match"
          ? api.matchStroke(parkId, ask.points, ask.snapM, ask.from)
          : api.route(parkId, ask.points, ask.snapM);
      reply.then(
        (routed) => {
          routes.current.set(upTo, routed);
          setRouteError(null);
          apply(s.key, upTo, routed);
        },
        (e) => {
          // Asked again when the steps next change; left in, the walk would wait for ever.
          asked.current.delete(upTo);
          setRouteError(errorText(e));
        },
      );
    }
  }, [parkId, steps]);

  const payload = useMemo(() => editing && edit.toTrip(editing.trip, editing.steps, editing.photos), [editing]);
  const json = useMemo(() => (payload ? JSON.stringify(payload) : ""), [payload]);
  const routing = !!steps?.some(edit.needsRoute);
  const dirty = !!payload && json !== savedJson;

  const fileRef = useRef(openFile);
  const inFlight = useRef<Promise<void> | null>(null);
  const save = useCallback((trip: Trip, json: string) => {
    setSaving(true);
    const run = api
      .saveTrip(fileRef.current, trip)
      .then(
        (saved) => {
          fileRef.current = saved.file;
          savedRef.current = json;
          setFile(saved.file);
          setSavedJson(json);
          setSaveError(null);
        },
        (e) => {
          setFailedJson(json);
          setSaveError(errorText(e));
        },
      )
      .finally(() => setSaving(false));
    inFlight.current = run;
    return run;
  }, []);

  // While a walk waits for its route, its file copy would lose it.
  useEffect(() => {
    if (!payload || !dirty || json === failedJson || routing || saving) return;
    const timer = setTimeout(() => void save(payload, json), SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [payload, json, dirty, failedJson, routing, saving, save]);

  const photos = editing?.photos;
  let unsaved: string | null = null;
  if (steps && photos) {
    const short = steps.filter((s) => s.points.length < 2).length;
    const unrouted = steps.filter((s) => s.points.length >= 2 && !edit.complete(s)).length;
    const unplaced = photos.filter((p) => !photo.placed(p)).length;
    const lost = [
      short && `${short} 段还不到两个点`,
      unrouted && routeError && `${unrouted} 段的路线没算出来`,
      unplaced && `${unplaced} 张照片还没放到地图上`,
      dirty && saveError && `改动没能保存：${saveError}`,
    ].filter(Boolean);
    if (lost.length) unsaved = `${lost.join("；")}。`;
    else if (dirty || saving || routing) unsaved = "改动还没保存完。";
  }

  const latest = useRef({ payload, json, steps, photos });
  useEffect(() => {
    latest.current = { payload, json, steps, photos };
  });
  /** Saves now instead of in a second; for leaving the page. Resolves to
   * whether the file then holds every step, photo and change. */
  const flush = useCallback(async () => {
    await inFlight.current;
    const { payload, json, steps, photos } = latest.current;
    if (!payload || !steps || !photos) return true;
    // A step waiting for its route may be in the file already; saving
    // now would drop it.
    if (!steps.some(edit.needsRoute) && json !== savedRef.current) await save(payload, json);
    return steps.every(edit.complete) && photos.every(photo.placed) && json === savedRef.current;
  }, [save]);

  /** A change to the steps, pins or photos that undo can take back; then selects `selection`, if given. */
  const change = useCallback((f: (now: Snapshot) => Snapshot, selection?: Selection | null) => {
    setEditing((ed) => {
      if (!ed) return ed;
      const now = snapshot(ed);
      const next = f(now);
      if (same(next, now)) return ed;
      const changed = { ...withSnapshot(ed, next), history: [...ed.history, now] };
      return settle(changed, selection === undefined ? ed.selection : selection);
    });
  }, []);
  const changeSteps = useCallback(
    (f: (steps: EditStep[]) => EditStep[], selection?: Selection) =>
      change((now) => ({ ...now, steps: f(now.steps) }), selection),
    [change],
  );
  const changePins = useCallback(
    (f: (pins: Pin[]) => Pin[], selection?: Selection) => change((now) => ({ ...now, pins: f(now.pins) }), selection),
    [change],
  );
  /** A point or pin moved while it is dragged; the whole drag is one change for undo once `done`. */
  const drag = useCallback((f: (now: Snapshot) => Snapshot, done: boolean) => {
    setEditing((ed) => {
      if (!ed) return ed;
      const now = snapshot(ed);
      const from = ed.dragFrom ?? now;
      const moved = withSnapshot(ed, f(now));
      if (!done) return { ...moved, dragFrom: from };
      return {
        ...moved,
        history: same(snapshot(moved), from) ? ed.history : [...ed.history, from],
        dragFrom: undefined,
      };
    });
  }, []);

  const selection = editing?.selection ?? null;
  const stepKey = selection && "key" in selection ? selection.key : null;
  const splitKey = selection?.kind === "split" ? selection.key : null;
  const eraseKey = selection?.kind === "erase" ? selection.key : null;
  const redrawKey = selection?.kind === "redraw" ? selection.key : null;
  const pinId = selection?.kind === "pin" ? selection.id : null;
  const photoId = selection?.kind === "photo" ? selection.id : null;

  const addStep = useCallback(
    (mode: Mode) => {
      const key = edit.newKey();
      changeSteps((steps) => edit.addStep(steps, mode, key), { kind: "step", key });
    },
    [changeSteps],
  );
  const addPoint = useCallback(
    (at: LngLat, snapM: number) => {
      if (stepKey != null) changeSteps((steps) => edit.addPoint(steps, stepKey, at, snapM));
    },
    [changeSteps, stepKey],
  );
  const addStroke = useCallback(
    (drawn: LngLat[], snapM: number) => {
      if (stepKey != null) changeSteps((steps) => edit.addStroke(steps, stepKey, drawn, snapM));
    },
    [changeSteps, stepKey],
  );
  /** Moves placed point `i` of the selected step while it is dragged; `done` when it is let go. */
  const dragPoint = useCallback(
    (i: number, at: LngLat, snapM: number, done: boolean) => {
      if (stepKey != null) drag((now) => ({ ...now, steps: edit.movePoint(now.steps, stepKey, i, at, snapM) }), done);
    },
    [drag, stepKey],
  );
  const deleteStep = useCallback((key: number) => changeSteps((steps) => edit.deleteStep(steps, key)), [changeSteps]);
  /** Adds the track in a GPX file's text as a new last walk; rejects with why it cannot. */
  const importGpx = useCallback(
    async (text: string) => {
      if (!parkId) return;
      const track = await api.readGpx(parkId, text);
      const key = edit.newKey();
      changeSteps((steps) => edit.addGpx(steps, key, track), { kind: "step", key });
    },
    [changeSteps, parkId],
  );

  /** The map uses `tool` on walk `key` until this is called again with them, or `cancelPick`. */
  const toggleTool = useCallback(
    (tool: Tool, key: number) =>
      setEditing((ed) => {
        if (!ed) return ed;
        const on = ed.selection?.kind === tool && ed.selection.key === key;
        return { ...ed, selection: on ? { kind: "step", key } : { kind: tool, key } };
      }),
    [],
  );
  /** Splits the walk waiting for it where a click at `at` lands on its line, if within `withinM`; else it keeps waiting. */
  const splitAt = useCallback(
    (at: LngLat, withinM: number) => {
      if (splitKey == null) return;
      const second = edit.newKey();
      changeSteps((steps) => splitStep(steps, splitKey, at, withinM, second), { kind: "step", key: second });
    },
    [changeSteps, splitKey],
  );
  /**
   * Rubs out what of the walk being erased lies within `radiusM` of
   * `track`: a traced or imported line joins up again along trails; a
   * placed walk loses its points there and is routed again, snapping as
   * far as `snapM` at least.
   */
  const eraseAlong = useCallback(
    async (track: LngLat[], radiusM: number, snapM: number) => {
      const s = latest.current.steps?.find((o) => o.key === eraseKey);
      if (!parkId || !s || !canErase(s)) return;
      if (s.input === "points") return changeSteps((steps) => erasePoints(steps, s.key, track, radiusM, snapM));
      const plan = planErase(s, track, radiusM);
      if (!plan) return;
      let joins: Routed[];
      try {
        joins = await Promise.all(plan.joins.map((ends) => api.route(parkId, ends, JOIN_SNAP_M)));
      } catch (e) {
        setRouteError(errorText(e));
        return;
      }
      setRouteError(null);
      changeSteps((steps) => eraseLine(steps, s.key, s.path, plan, joins));
    },
    [changeSteps, eraseKey, parkId],
  );
  /**
   * Puts `drawn`, traced zoomed in over the walk being redrawn from a
   * point on its line to another, in place of the line between, snapped
   * as far as `snapM`. Both ends must be within half that of the line,
   * else nothing changes.
   */
  const redrawAlong = useCallback(
    async (drawn: LngLat[], snapM: number) => {
      const s = latest.current.steps?.find((o) => o.key === redrawKey);
      if (!parkId || !s || !canRedraw(s)) return;
      const plan = planRedraw(s, drawn, snapM / 2);
      if (!plan) return;
      let snapped: Routed;
      try {
        snapped = await api.matchStroke(parkId, plan.stroke, snapM);
      } catch (e) {
        setRouteError(errorText(e));
        return;
      }
      setRouteError(null);
      changeSteps((steps) => redrawLine(steps, s.key, s.path, plan, snapped));
    },
    [changeSteps, redrawKey, parkId],
  );
  /** Stops waiting for a click to place a pin or a photo, and puts away any tool. */
  const cancelPick = useCallback(
    () =>
      setEditing((ed) => {
        const now = ed?.selection;
        if (!ed || !now) return ed;
        if (now.kind !== "step" && "key" in now) return { ...ed, selection: { kind: "step", key: now.key } };
        if (!waitsForPlace(ed)) return ed;
        const last = edit.last(ed.steps);
        return { ...ed, selection: last ? { kind: "step", key: last.key } : null };
      }),
    [],
  );

  /** The next click on the map places a pin. */
  const startPin = useCallback(() => setEditing((ed) => ed && { ...ed, selection: { kind: "newPin" } }), []);
  const pins = editing?.trip.pins;
  const addPin = useCallback(
    (at: LngLat) => {
      if (!pins) return;
      const id = edit.nextPinId(pins);
      changePins((now) => edit.addPin(now, id, at), { kind: "pin", id });
    },
    [changePins, pins],
  );
  /** Moves the selected pin while it is dragged; `done` when it is let go. */
  const dragPin = useCallback(
    (at: LngLat, done: boolean) => {
      if (pinId != null) drag((now) => ({ ...now, pins: edit.movePin(now.pins, pinId, at) }), done);
    },
    [drag, pinId],
  );
  const deletePin = useCallback((id: string) => changePins((now) => edit.deletePin(now, id)), [changePins]);
  const setPinText = useCallback(
    (id: string, text: Partial<Pick<Pin, "label" | "note">>) =>
      setEditing((ed) => ed && withSnapshot(ed, { ...snapshot(ed), pins: edit.setPinText(ed.trip.pins, id, text) })),
    [],
  );

  const tripId = editing?.trip.id;
  /**
   * Asks which photos to add and adds those that could be copied, as one
   * change: on the map where they were taken, or waiting for a place if
   * that is not inside `frame`, the map's edges. Selects the first that
   * waits, else the first added. Null when nothing was picked.
   */
  const addPhotos = useCallback(
    async (frame: BBox): Promise<PhotosAdded | null> => {
      if (!tripId) return null;
      const picked = await api.addPhotos(tripId);
      if (!picked.length) return null;
      const fresh = photo.newPhotos(
        picked.flatMap((p) => ("file" in p ? [p] : [])),
        frame,
      );
      const waiting = fresh.filter((p) => !photo.placed(p));
      const first = waiting[0] ?? fresh[0];
      if (first) change((now) => ({ ...now, photos: [...now.photos, ...fresh] }), { kind: "photo", id: first.id });
      return {
        failed: picked.flatMap((p) => ("error" in p ? [p] : [])),
        added: fresh.length,
        waiting: waiting.length,
      };
    },
    [change, tripId],
  );
  /** Gives the selected photo, which waits for one, its place; then the next that waits is selected. */
  const placePhoto = useCallback(
    (at: LngLat) => {
      if (!photos || photoId == null) return;
      const next = photos.find((p) => p.id !== photoId && !photo.placed(p));
      change((now) => ({ ...now, photos: photo.placePhoto(now.photos, photoId, at) }), {
        kind: "photo",
        id: next?.id ?? photoId,
      });
    },
    [change, photos, photoId],
  );
  /** Moves where the selected photo was taken while its dot is dragged; `done` when it is let go. */
  const dragPhotoPlace = useCallback(
    (at: LngLat, done: boolean) => {
      if (photoId != null) drag((now) => ({ ...now, photos: photo.placePhoto(now.photos, photoId, at) }), done);
    },
    [drag, photoId],
  );
  /** Puts the middle of a photo's stamp where it was dragged to, and selects the photo. */
  const moveStamp = useCallback(
    (id: string, at: LngLat) =>
      change((now) => ({ ...now, photos: photo.moveStamp(now.photos, id, at) }), { kind: "photo", id }),
    [change],
  );
  /** Its copy stays in the trip's folder until the app next starts, so undo can bring the photo back. */
  const deletePhoto = useCallback(
    (id: string) => change((now) => ({ ...now, photos: photo.deletePhoto(now.photos, id) })),
    [change],
  );
  const setCaption = useCallback(
    (id: string, caption: string) =>
      setEditing((ed) => ed && { ...ed, photos: photo.setCaption(ed.photos, id, caption) }),
    [],
  );

  const undo = useCallback(() => {
    setEditing((ed) => {
      const previous = ed && edit.last(ed.history);
      if (!ed || !previous) return ed;
      const back = {
        steps: edit.undoTo(previous.steps, ed.steps),
        pins: edit.undoPins(previous.pins, ed.trip.pins),
        photos: photo.undoPhotos(previous.photos, ed.photos),
      };
      return settle({ ...withSnapshot(ed, back), history: ed.history.slice(0, -1) }, ed.selection);
    });
  }, []);
  const select = useCallback(
    (key: number) => setEditing((ed) => ed && { ...ed, selection: { kind: "step", key } }),
    [],
  );
  const selectPin = useCallback(
    (id: string) => setEditing((ed) => ed && { ...ed, selection: { kind: "pin", id } }),
    [],
  );
  const selectPhoto = useCallback(
    (id: string) => setEditing((ed) => ed && { ...ed, selection: { kind: "photo", id } }),
    [],
  );
  const setNote = useCallback(
    (key: number, note: string) => setEditing((ed) => ed && { ...ed, steps: edit.setNote(ed.steps, key, note) }),
    [],
  );
  const setTitle = useCallback((title: string) => setEditing((ed) => ed && { ...ed, trip: { ...ed.trip, title } }), []);
  /** An empty date is one being typed; the file keeps the last full one. */
  const setDate = useCallback((date: string) => {
    if (date) setEditing((ed) => ed && { ...ed, trip: { ...ed.trip, date } });
  }, []);

  // The same array until a photo changes, as the map draws again when it is another.
  const onMap = useMemo(() => photos?.filter(photo.placed), [photos]);
  // A new object on every change; MapCanvas redraws only when a line, the pins or the photos do.
  const drawing = useMemo<TripDrawing | null>(
    () => editing && { steps: editing.steps.filter(edit.drawable), pins: editing.trip.pins, photos: onMap },
    [editing, onMap],
  );

  return {
    file,
    loadError,
    trip: editing?.trip ?? null,
    /** The trip as its file holds it once saved: complete steps only. */
    asSaved: payload,
    steps: steps ?? NO_STEPS,
    pins: pins ?? NO_PINS,
    photos: photos ?? NO_PHOTOS,
    /** The selected step's key. */
    selected: stepKey,
    selectedPin: pinId,
    selectedPhoto: photoId,
    placingPin: selection?.kind === "newPin",
    splitting: splitKey != null,
    erasing: eraseKey != null,
    redrawing: redrawKey != null,
    drawing,
    canUndo: !!editing?.history.length,
    saving: saving || dirty || routing,
    saveError,
    routeError,
    unsaved,
    addStep,
    addPoint,
    addStroke,
    dragPoint,
    deleteStep,
    importGpx,
    toggleTool,
    splitAt,
    eraseAlong,
    redrawAlong,
    cancelPick,
    startPin,
    addPin,
    dragPin,
    deletePin,
    setPinText,
    addPhotos,
    placePhoto,
    dragPhotoPlace,
    moveStamp,
    deletePhoto,
    setCaption,
    undo,
    select,
    selectPin,
    selectPhoto,
    setNote,
    setTitle,
    setDate,
    flush,
  };
}

export type TripEditor = ReturnType<typeof useTripEditor>;
