// Editing a trip's steps, as pure functions over immutable arrays so
// undo can keep old arrays as they were. Nothing here calls Rust:
// the editor routes walks and applies the result with applyRoute.
import { haversine } from "./map/geometry";
import type { LngLat, Mode, Step, Trip } from "./map/types";

/** A step as the editor holds it; `key`, `snapM` and `routedFor` are never saved. */
export interface EditStep extends Step {
  /** Stable for React lists and route replies; steps have no id in the file. */
  key: number;
  /** The widest snap distance used on this step, so zooming in later does not unsnap earlier points. */
  snapM: number;
  /** The `points` array `path` was routed for; a walk whose points are newer waits for a route. */
  routedFor?: LngLat[];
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

let lastKey = 0;
export const newKey = () => ++lastKey;

export function fromTrip(trip: Trip): EditStep[] {
  return trip.steps.map((s) => ({ ...s, key: newKey(), snapM: 0, routedFor: s.points }));
}

/** A walk whose points changed since it was last routed. */
export function needsRoute(s: EditStep): boolean {
  return s.mode === "walk" && s.points.length >= 2 && s.routedFor !== s.points;
}

/** Drawn on the map: it has a line, even one from before its last point. */
export function drawable(s: EditStep): boolean {
  return s.path.length >= 2;
}

/** Goes into the file: two points or more, and a walk routed for all of them. */
export function complete(s: EditStep): boolean {
  return s.points.length >= 2 && drawable(s) && !needsRoute(s);
}

/** A new last step that starts where the step before it ends. */
export function addStep(steps: EditStep[], mode: Mode, key: number): EditStep[] {
  const prev = last(steps);
  const end = prev && last(prev.points);
  const points = end ? [end] : [];
  return [...steps, { mode, input: "points", points, path: [], meters: 0, key, snapM: 0 }];
}

/**
 * Adds a placed point to step `key`. A walk waits for a route and keeps
 * its old line until then; a drive is a straight line between its two
 * ends, so a third click moves the end.
 */
export function addPoint(steps: EditStep[], key: number, at: LngLat, snapM: number): EditStep[] {
  return steps.map((s) => {
    if (s.key !== key) return s;
    if (s.mode === "drive") {
      const points = s.points.length < 2 ? [...s.points, at] : [s.points[0], at];
      const meters = points.length === 2 ? haversine(points[0], points[1]) : 0;
      return { ...s, points, path: points.length === 2 ? points : [], meters };
    }
    return { ...s, points: [...s.points, at], snapM: Math.max(s.snapM, snapM) };
  });
}

/** Puts a route reply on step `key`, unless its points changed since the request. */
export function applyRoute(steps: EditStep[], key: number, points: LngLat[], routed: Routed): EditStep[] {
  return steps.map((s) => {
    if (s.key !== key || s.points !== points) return s;
    const next: EditStep = { ...s, path: routed.path, meters: routed.meters, routedFor: points };
    if (routed.freeRanges.length) next.freeRanges = routed.freeRanges;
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

/** The trip as it is saved: complete steps only, without editor fields. */
export function toTrip(trip: Trip, steps: EditStep[]): Trip {
  return { ...trip, steps: steps.filter(complete).map(saved) };
}

/** Walking distance of the steps that are drawn. */
export function walkMeters(steps: EditStep[]): number {
  return steps.reduce((m, s) => (s.mode === "walk" && drawable(s) ? m + s.meters : m), 0);
}
