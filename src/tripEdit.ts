// Editing a trip's steps, as pure functions over immutable arrays so
// undo can keep old arrays as they were. Nothing here calls Rust: the
// editor asks what nextRoute says and applies the reply with applyRoute.
import { haversine } from "./map/geometry";
import type { LngLat, Mode, Pin, Step, Trip } from "./map/types";
import { savedPhotos, type EditPhoto } from "./tripPhotos";

/** A step as the editor holds it; `key`, `snapM` and `routedFor` are never saved. */
export interface EditStep extends Step {
  /** Stable for React lists and route replies; steps have no id in the file. */
  key: number;
  /** The widest snap distance used on this step, so zooming in later does not unsnap earlier points. */
  snapM: number;
  /** The `points` array `path` was routed for; a walk whose points are newer waits for a route. */
  routedFor?: LngLat[];
  /** A traced walk's strokes; a traced step read from its file is one stroke, and so is a GPX track. */
  strokes?: Stroke[];
}

/**
 * One stroke of a traced walk. Each snaps on its own, as far as 50
 * pixels reached when it was drawn, so a stroke drawn again zoomed in
 * snaps closer, and later strokes leave the line before them alone.
 */
export interface Stroke {
  drawn: LngLat[];
  snapM: number;
  /** For a step's first stroke: where the step starts, if it was given a start. */
  from?: LngLat;
  /** The step's `points` once this stroke was added. */
  upTo: LngLat[];
}

/** What to ask Rust for to bring a walk's line up to more of its points. */
export interface RouteAsk {
  /** `route` joins placed points; `match` snaps a stroke. */
  kind: "route" | "match";
  points: LngLat[];
  /** For `match`: where the line before the stroke ends, which the stroke goes on from. */
  from?: LngLat;
  snapM: number;
  /** The step's `points` the line reaches once the reply is on. */
  upTo: LngLat[];
  /** Whether the reply joins on where the line so far ends, or replaces it. */
  append: boolean;
}

/** What a route reply carries. */
export interface Routed {
  path: LngLat[];
  meters: number;
  freeRanges: [number, number][];
}

/** The last item; the app targets ES2020, which has no `Array.at`. */
export function last<T>(items: readonly T[]): T | undefined {
  return items[items.length - 1];
}

/** A reply's start this close to the line's end is the same point. */
const SAME_M = 0.5;
/**
 * A reply that starts this close to the line's end joins it as trail:
 * the stroke's first point snapped onto the next trail over, a road's
 * width away, not off the trails.
 */
const NEXT_TRAIL_M = 5;

/**
 * How far a GPX track snaps onto trails, whatever the zoom: watch
 * tracks keep within a few metres of the trail, and seldom stray 30.
 */
export const GPX_SNAP_M = 30;

let lastKey = 0;
export const newKey = () => ++lastKey;

export function fromTrip(trip: Trip): EditStep[] {
  return trip.steps.map((s) => {
    const step: EditStep = { ...s, key: newKey(), snapM: 0, routedFor: s.points };
    if (s.input === "trace") step.strokes = [{ drawn: s.points, snapM: 0, upTo: s.points }];
    return step;
  });
}

/** A walk whose points changed since it was last routed. */
export function needsRoute(s: EditStep): boolean {
  return s.mode === "walk" && s.points.length >= 2 && s.routedFor !== s.points;
}

/** Drawn on the map: it has a line, even one from before its last point. */
export function drawable(s: EditStep): boolean {
  return s.path.length >= 2;
}

/** A walk takes strokes until a second point is placed on it. */
export function canTrace(s: EditStep): boolean {
  return s.mode === "walk" && (s.input === "trace" || (s.input === "points" && s.points.length < 2));
}

/** A step that is not traced or imported takes placed points. */
export function canPlace(s: EditStep): boolean {
  return s.input === "points";
}

/** Goes into the file: two points or more, and a walk routed for all of them. */
export function complete(s: EditStep): boolean {
  return s.points.length >= 2 && drawable(s) && !needsRoute(s);
}

/**
 * Where step `s` ends: a traced or imported walk at the end of its
 * line, which may have been rubbed out or traced again since its points
 * were drawn; any other step at its last point.
 */
function endOf(s: EditStep): LngLat | undefined {
  return s.input !== "points" && drawable(s) && !needsRoute(s) ? last(s.path) : last(s.points);
}

/** A new last step that starts where the step before it ends. */
export function addStep(steps: EditStep[], mode: Mode, key: number): EditStep[] {
  const prev = last(steps);
  const end = prev && endOf(prev);
  const points = end ? [end] : [];
  return [...steps, { mode, input: "points", points, path: [], meters: 0, key, snapM: 0 }];
}

/** A new last walk from a watch track, snapped like one stroke; it starts where the track does. */
export function addGpx(steps: EditStep[], key: number, track: LngLat[]): EditStep[] {
  if (track.length < 2) return steps;
  const stroke: Stroke = { drawn: track, snapM: GPX_SNAP_M, upTo: track };
  const step: EditStep = { mode: "walk", input: "gpx", points: track, path: [], meters: 0, key, snapM: GPX_SNAP_M };
  return [...steps, { ...step, strokes: [stroke] }];
}

/**
 * Adds a placed point to step `key`. A walk waits for a route and keeps
 * its old line until then; a drive is a straight line between its two
 * ends, so a third click moves the end.
 */
export function addPoint(steps: EditStep[], key: number, at: LngLat, snapM: number): EditStep[] {
  return steps.map((s) => {
    if (s.key !== key || !canPlace(s)) return s;
    if (s.mode === "drive") return driveTo(s, s.points.length < 2 ? [...s.points, at] : [s.points[0], at]);
    return { ...s, points: [...s.points, at], snapM: Math.max(s.snapM, snapM) };
  });
}

/** Drive `s` with `points`: a straight line once it has both ends. */
function driveTo(s: EditStep, points: LngLat[]): EditStep {
  const both = points.length === 2;
  return { ...s, points, path: both ? points : [], meters: both ? haversine(points[0], points[1]) : 0 };
}

/**
 * Moves placed point `i` of step `key` to `at`, snapping as far as
 * `snapM` reaches at least: a walk waits for a new route, a drive
 * redraws at once.
 */
export function movePoint(steps: EditStep[], key: number, i: number, at: LngLat, snapM: number): EditStep[] {
  return steps.map((s) => {
    if (s.key !== key || !canPlace(s) || i >= s.points.length) return s;
    const points = s.points.map((p, j) => (j === i ? at : p));
    return s.mode === "drive" ? driveTo(s, points) : { ...s, points, snapM: Math.max(s.snapM, snapM) };
  });
}

/**
 * Adds a stroke to walk `key`, which becomes a traced step if nothing
 * was placed on it but its start. The first stroke starts from that
 * start; each later one from where the line so far ends.
 */
export function addStroke(steps: EditStep[], key: number, drawn: LngLat[], snapM: number): EditStep[] {
  return steps.map((s) => {
    if (s.key !== key || !canTrace(s) || drawn.length < 2) return s;
    const strokes = s.strokes ?? [];
    const points = [...s.points, ...drawn];
    const stroke: Stroke = { drawn, snapM, upTo: points };
    if (!strokes.length && s.points.length) stroke.from = s.points[0];
    return { ...s, input: "trace", points, strokes: [...strokes, stroke], snapM: Math.max(s.snapM, snapM) };
  });
}

/** What walk `s` waits for: its placed points joined, or its next stroke snapped; strokes go one at a time. */
export function nextRoute(s: EditStep): RouteAsk | null {
  if (!needsRoute(s)) return null;
  if (!s.strokes) return { kind: "route", points: s.points, snapM: s.snapM, upTo: s.points, append: false };
  const i = s.strokes.findIndex((st) => st.upTo === s.routedFor) + 1;
  const stroke = s.strokes[i];
  const from = i === 0 ? stroke.from : last(s.path);
  const ask: RouteAsk = { kind: "match", points: stroke.drawn, snapM: stroke.snapM, upTo: stroke.upTo, append: i > 0 };
  if (from) ask.from = from;
  return ask;
}

/** The line so far with `run` joined on at its end; a wider gap between them is a free line, as Rust joins runs. */
function joinRun(s: EditStep, run: Routed): Routed {
  const path = [...s.path];
  const free = (s.freeRanges ?? []).map(([a, b]): [number, number] => [a, b]);
  let meters = s.meters + run.meters;
  const addFree = (a: number, b: number) => {
    const prev = last(free);
    if (prev && prev[1] === a) prev[1] = b;
    else free.push([a, b]);
  };
  const end = last(path);
  const [first, ...rest] = run.path;
  const gap = end ? haversine(end, first) : 0;
  if (!end || gap > SAME_M) {
    path.push(first);
    meters += Math.round(gap);
    if (gap > NEXT_TRAIL_M) addFree(path.length - 2, path.length - 1);
  }
  const offset = path.length - 1;
  path.push(...rest);
  for (const [a, b] of run.freeRanges) addFree(a + offset, b + offset);
  return { path, meters, freeRanges: free };
}

/**
 * Puts a route reply on step `key`, unless the step no longer waits for
 * the points it was asked for. While a point is dragged, a reply for
 * where it was a moment ago shows too: replies to a point that keeps
 * moving would otherwise never show until it stops.
 */
export function applyRoute(
  steps: EditStep[],
  key: number,
  upTo: LngLat[],
  routed: Routed,
  dragging = false,
): EditStep[] {
  return steps.map((s) => {
    const ask = s.key === key ? nextRoute(s) : null;
    if (!ask || (ask.upTo !== upTo && !(dragging && ask.kind === "route"))) return s;
    const line = ask.append ? joinRun(s, routed) : routed;
    const next: EditStep = { ...s, path: line.path, meters: line.meters, routedFor: upTo };
    if (line.freeRanges.length) next.freeRanges = line.freeRanges;
    else delete next.freeRanges;
    return next;
  });
}

export function deleteStep(steps: EditStep[], key: number): EditStep[] {
  return steps.filter((s) => s.key !== key);
}

export function setNote(steps: EditStep[], key: number, note: string): EditStep[] {
  return steps.map((s) => (s.key === key ? { ...s, note } : s));
}

/**
 * Steps as they were before the last change, keeping the notes as
 * they are now: notes are typed, and an input undoes its own typing.
 */
export function undoTo(previous: EditStep[], current: EditStep[]): EditStep[] {
  const notes = new Map(current.map((s) => [s.key, s.note]));
  return previous.map((s) => (notes.has(s.key) ? { ...s, note: notes.get(s.key) } : s));
}

function saved(s: EditStep): Step {
  const step: Step = { mode: s.mode, input: s.input, points: s.points, path: s.path, meters: s.meters };
  if (s.freeRanges) step.freeRanges = s.freeRanges;
  if (s.note?.trim()) step.note = s.note;
  return step;
}

/**
 * The trip as it is saved: complete steps and photos with a place only,
 * without editor fields. A trip with no photos has no `photos` at all.
 */
export function toTrip(trip: Trip, steps: EditStep[], photos: EditPhoto[]): Trip {
  const out: Trip = { ...trip, steps: steps.filter(complete).map(saved) };
  const kept = savedPhotos(photos);
  if (kept.length) out.photos = kept;
  else delete out.photos;
  return out;
}

/** The next free pin id: p1, p2, and so on, as in M0's files. */
export function nextPinId(pins: Pin[]): string {
  const n = pins.reduce((max, p) => Math.max(max, Number(/^p(\d+)$/.exec(p.id)?.[1] ?? 0)), 0);
  return `p${n + 1}`;
}

export function addPin(pins: Pin[], id: string, at: LngLat): Pin[] {
  return [...pins, { id, lngLat: at, label: "", note: "" }];
}

export function movePin(pins: Pin[], id: string, at: LngLat): Pin[] {
  return pins.map((p) => (p.id === id ? { ...p, lngLat: at } : p));
}

export function deletePin(pins: Pin[], id: string): Pin[] {
  return pins.filter((p) => p.id !== id);
}

export function setPinText(pins: Pin[], id: string, text: Partial<Pick<Pin, "label" | "note">>): Pin[] {
  return pins.map((p) => (p.id === id ? { ...p, ...text } : p));
}

/** Pins as they were before the last change, keeping names and notes as they are now, as undoTo does for notes. */
export function undoPins(previous: Pin[], current: Pin[]): Pin[] {
  if (previous === current) return current;
  const now = new Map(current.map((p) => [p.id, p]));
  return previous.map((p) => {
    const text = now.get(p.id);
    return text ? { ...p, label: text.label, note: text.note } : p;
  });
}

/** Walking distance of the steps that are drawn. */
export function walkMeters(steps: EditStep[]): number {
  return steps.reduce((m, s) => (s.mode === "walk" && drawable(s) ? m + s.meters : m), 0);
}
