// The trip open in the editor: its steps and undo, walks routed through
// Rust, and saving a second after the last change. A failed save keeps
// the changes and tries again on the next one. Steps not yet complete are
// not saved; `unsaved` says what leaving now would lose.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, errorText } from "../api";
import type { TripDrawing } from "../map/trip";
import type { LngLat, Mode, Trip } from "../map/types";
import * as edit from "../tripEdit";
import type { EditStep, Routed } from "../tripEdit";

const SAVE_DELAY_MS = 1000;

interface Editing {
  /** Everything but the steps; its own `steps` are the ones it was opened with. */
  trip: Trip;
  steps: EditStep[];
  /** Earlier `steps`, newest last. */
  history: EditStep[][];
  selected: number | null;
  /** The steps from before a point began to be dragged; the drag goes into the history as one change. */
  dragFrom?: EditStep[];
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
        setEditing({ trip, steps, history: [], selected: edit.last(steps)?.key ?? null });
        savedRef.current = JSON.stringify(edit.toTrip(trip, steps));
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
          ? api.matchStroke(parkId, ask.points, ask.snapM)
          : api.route(parkId, ask.points, ask.snapM);
      reply.then(
        (routed) => {
          routes.current.set(upTo, routed);
          setRouteError(null);
          apply(s.key, upTo, routed);
        },
        (e) => setRouteError(errorText(e)),
      );
    }
  }, [parkId, steps]);

  const payload = useMemo(() => editing && edit.toTrip(editing.trip, editing.steps), [editing]);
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

  let unsaved: string | null = null;
  if (steps) {
    const short = steps.filter((s) => s.points.length < 2).length;
    const unrouted = steps.filter((s) => s.points.length >= 2 && !edit.complete(s)).length;
    const lost = [
      short && `${short} 段还不到两个点`,
      unrouted && routeError && `${unrouted} 段的路线没算出来`,
      dirty && saveError && `改动没能保存：${saveError}`,
    ].filter(Boolean);
    if (lost.length) unsaved = `${lost.join("；")}。`;
    else if (dirty || saving || routing) unsaved = "改动还没保存完。";
  }

  const latest = useRef({ payload, json, steps });
  useEffect(() => {
    latest.current = { payload, json, steps };
  });
  /** Saves now instead of in a second; for leaving the page. Resolves to
   * whether the file then holds every step and change. */
  const flush = useCallback(async () => {
    await inFlight.current;
    const { payload, json, steps } = latest.current;
    if (!payload || !steps) return true;
    // A step waiting for its route may be in the file already; saving
    // now would drop it.
    if (!steps.some(edit.needsRoute) && json !== savedRef.current) await save(payload, json);
    return steps.every(edit.complete) && json === savedRef.current;
  }, [save]);

  /** A change to the steps that undo can take back. */
  const change = useCallback((f: (steps: EditStep[]) => EditStep[], selected?: number | null) => {
    setEditing((ed) => {
      if (!ed) return ed;
      const steps = f(ed.steps);
      if (steps === ed.steps) return ed;
      const keep = selected === undefined ? ed.selected : selected;
      const still = steps.some((s) => s.key === keep) ? keep : (edit.last(steps)?.key ?? null);
      return { ...ed, steps, history: [...ed.history, ed.steps], selected: still };
    });
  }, []);

  const addStep = useCallback(
    (mode: Mode) => {
      const key = edit.newKey();
      change((steps) => edit.addStep(steps, mode, key), key);
    },
    [change],
  );
  const addPoint = useCallback(
    (at: LngLat, snapM: number) => {
      const key = editing?.selected;
      if (key != null) change((steps) => edit.addPoint(steps, key, at, snapM));
    },
    [change, editing?.selected],
  );
  const addStroke = useCallback(
    (drawn: LngLat[], snapM: number) => {
      const key = editing?.selected;
      if (key != null) change((steps) => edit.addStroke(steps, key, drawn, snapM));
    },
    [change, editing?.selected],
  );
  /** Moves placed point `i` of the selected step while it is dragged; `done` when it is let go. */
  const dragPoint = useCallback(
    (i: number, at: LngLat, snapM: number, done: boolean) => {
      const key = editing?.selected;
      if (key == null) return;
      setEditing((ed) => {
        if (!ed) return ed;
        const steps = edit.movePoint(ed.steps, key, i, at, snapM);
        const from = ed.dragFrom ?? ed.steps;
        if (!done) return { ...ed, steps, dragFrom: from };
        const history = steps === from ? ed.history : [...ed.history, from];
        return { ...ed, steps, history, dragFrom: undefined };
      });
    },
    [editing?.selected],
  );
  const deleteStep = useCallback((key: number) => change((steps) => edit.deleteStep(steps, key)), [change]);
  const undo = useCallback(() => {
    setEditing((ed) => {
      const previous = ed && edit.last(ed.history);
      if (!ed || !previous) return ed;
      const steps = edit.undoTo(previous, ed.steps);
      const selected = steps.some((s) => s.key === ed.selected) ? ed.selected : (edit.last(steps)?.key ?? null);
      return { ...ed, steps, history: ed.history.slice(0, -1), selected };
    });
  }, []);
  const select = useCallback((key: number) => setEditing((ed) => ed && { ...ed, selected: key }), []);
  const setNote = useCallback(
    (key: number, note: string) => setEditing((ed) => ed && { ...ed, steps: edit.setNote(ed.steps, key, note) }),
    [],
  );
  const setTitle = useCallback((title: string) => setEditing((ed) => ed && { ...ed, trip: { ...ed.trip, title } }), []);
  /** An empty date is one being typed; the file keeps the last full one. */
  const setDate = useCallback((date: string) => {
    if (date) setEditing((ed) => ed && { ...ed, trip: { ...ed.trip, date } });
  }, []);

  // A new object on every change; MapCanvas redraws only when a line does.
  const drawing = useMemo<TripDrawing | null>(
    () => editing && { steps: editing.steps.filter(edit.drawable), pins: editing.trip.pins },
    [editing],
  );

  return {
    file,
    loadError,
    trip: editing?.trip ?? null,
    steps: steps ?? [],
    selected: editing?.selected ?? null,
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
    undo,
    select,
    setNote,
    setTitle,
    setDate,
    flush,
  };
}

export type TripEditor = ReturnType<typeof useTripEditor>;
