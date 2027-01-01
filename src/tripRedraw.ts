// Tracing part of a walk's line again, zoomed in: a stroke that leaves
// the line and comes back to it takes the place of the line between,
// or adds a loop, or a way out and back, where it leaves and comes back
// at the same place. Pure
// functions over immutable steps, as in tripEdit; the editor asks Rust
// to snap the stroke.
import type { LngLat } from "./map/types";
import type { EditStep, Routed } from "./tripEdit";
import {
  canErase,
  dedupe,
  dropRetraces,
  join,
  lengthOf,
  nodesOf,
  pointAt,
  slice,
  withLine,
  type Node,
} from "./tripErase";
import { distances, flatAt, onSegment, type Flat } from "./tripSplit";

/** A traced or imported walk with a line, not waiting for a route; a placed walk's points are dragged instead. */
export function canRedraw(s: EditStep): boolean {
  return canErase(s) && s.input !== "points";
}

/** Where a stroke leaves a walk's line and comes back to it, and the stroke to snap in between. */
export interface Redraw {
  /** Metres along the line where the new part begins and ends; the same where it adds a loop. */
  from: number;
  to: number;
  /** The stroke from where it leaves the line to where it comes back, in the line's direction. */
  stroke: LngLat[];
}

/** Each pass of `path` within `reachM` of `q`: its nearest point, in metres along the line, and how far from `q`. */
function passesNear(path: LngLat[], flat: Flat, along: number[], q: LngLat, reachM: number) {
  const p = flat(q);
  const xy = path.map(flat);
  const passes: { m: number; d: number }[] = [];
  let pass: { m: number; d: number } | null = null;
  for (let j = 1; j < xy.length; j++) {
    const { t, d } = onSegment(p, xy[j - 1], xy[j]);
    if (d > reachM) {
      if (pass) passes.push(pass);
      pass = null;
      continue;
    }
    if (!pass || d < pass.d) pass = { m: along[j - 1] + t * (along[j] - along[j - 1]), d };
  }
  if (pass) passes.push(pass);
  return passes;
}

/**
 * Where `drawn`, traced over walk `s`, leaves its line and comes back:
 * both ends must lie within `reachM` of the line. Where the line passes
 * an end more than once, the passes whose stretch of line is nearest the
 * stroke in length. `null` when an end is off the line.
 */
export function planRedraw(s: EditStep, drawn: LngLat[], reachM: number): Redraw | null {
  const { path } = s;
  if (path.length < 2 || drawn.length < 2) return null;
  const flat = flatAt(path[0][1]);
  const along = distances(path);
  const starts = passesNear(path, flat, along, drawn[0], reachM);
  const ends = passesNear(path, flat, along, drawn[drawn.length - 1], reachM);
  const drawnM = distances(drawn)[drawn.length - 1];
  let best: { a: number; b: number; off: number } | null = null;
  for (const { m: a } of starts) {
    for (const { m: b } of ends) {
      const off = Math.abs(Math.abs(b - a) - drawnM);
      if (!best || off < best.off) best = { a, b, off };
    }
  }
  if (!best) return null;
  const [start, end] = [pointAt(path, along, best.a), pointAt(path, along, best.b)];
  return best.a <= best.b
    ? { from: best.a, to: best.b, stroke: [start, ...drawn, end] }
    : { from: best.b, to: best.a, stroke: [end, ...[...drawn].reverse(), start] };
}

/**
 * Puts `snapped`, the stroke of `redraw` snapped onto trails, in place
 * of the line between where it leaves and comes back, on walk `key`
 * whose line was `path` when it was planned. Where the stroke's ends run
 * back along the line they meet, that way there and back goes; a way
 * out and back within the stroke was traced, and stays. Nothing changes
 * if the line has changed since. The walk's points stay as they were
 * drawn.
 */
export function redrawLine(
  steps: EditStep[],
  key: number,
  path: LngLat[],
  redraw: Redraw,
  snapped: Routed,
): EditStep[] {
  return steps.map((s) => {
    if (s.key !== key || s.path !== path || !canRedraw(s) || snapped.path.length < 2) return s;
    const nodes = nodesOf(path, s.freeRanges);
    const along = distances(path);
    const line: Node[] = [];
    join(line, slice(nodes, along, 0, redraw.from));
    join(line, nodesOf(snapped.path, snapped.freeRanges, { added: lengthOf(snapped.path), stub: 0 }));
    join(line, slice(nodes, along, redraw.to, along[along.length - 1]));
    const out = dropRetraces(dedupe(line));
    return out.length < 2 ? s : withLine(s, out);
  });
}
