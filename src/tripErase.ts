// Rubbing out part of a walk's line with the eraser. What is rubbed out
// goes, and the line joins up again along trails, without the
// out-and-back a join leaves where a small side path was rubbed out; a
// long way out and back only turns round sooner. A placed walk loses
// the points rubbed out instead, and is routed again. Pure
// functions over immutable steps, as in tripEdit; the editor asks Rust
// for the joins.
import { haversine } from "./map/geometry";
import type { LngLat } from "./map/types";
import { drawable, needsRoute, type EditStep, type Routed } from "./tripEdit";
import { distances, flatAt, onSegment, round7 } from "./tripSplit";

/**
 * A join along trails longer than this many times the straight line
 * between its ends, plus `JOIN_SLACK_M`, is a detour the line never
 * took; the ends are joined straight instead, as a free line.
 */
const JOIN_DETOUR = 3;
const JOIN_SLACK_M = 100;
/** How far the ends of a join may snap onto trails: they lie on the line, which lies on the trails but for its free lines. */
export const JOIN_SNAP_M = 1;
/** A join that starts or ends this close to its end of the line meets it; farther, it is joined by a free line. */
const MEET_M = 2 * JOIN_SNAP_M;
/**
 * How close the way back of an out-and-back keeps to its way out: both
 * run along the same trails, so they part only where the line goes on.
 */
const RETRACE_M = 0.1;
/** How finely an out-and-back is followed, in metres; where it ends is then found to the centimetre. */
const RETRACE_STEP_M = 0.5;
/** Points of a line this close are one point. */
const SAME_M = 0.01;
/**
 * A side path goes whole when what is left of it is no more than this
 * many times as long as what was rubbed off its end: a click on a small
 * one takes all of it, and a long one only turns round sooner.
 */
const STUB_RATIO = 3;

/** A walk with a line, not waiting for a route. */
export function canErase(s: EditStep): boolean {
  return s.mode === "walk" && drawable(s) && !needsRoute(s);
}

/** How far `p` is from the line through `line`, in the same flat metres. */
function toLine(p: [number, number], line: [number, number][]): number {
  if (line.length === 1) return Math.hypot(p[0] - line[0][0], p[1] - line[0][1]);
  let d = Infinity;
  for (let i = 1; i < line.length; i++) d = Math.min(d, onSegment(p, line[i - 1], line[i]).d);
  return d;
}

/**
 * Removes the placed points of walk `key` that lie within `radiusM` of
 * `track`; the walk is then routed again, snapping as far as `snapM`
 * reaches at least. Nothing changes if no point is there, or fewer than
 * two would be left.
 */
export function erasePoints(
  steps: EditStep[],
  key: number,
  track: LngLat[],
  radiusM: number,
  snapM: number,
): EditStep[] {
  return steps.map((s) => {
    if (s.key !== key || s.input !== "points" || !canErase(s) || !track.length) return s;
    const flat = flatAt(track[0][1]);
    const line = track.map(flat);
    const points = s.points.filter((p) => toLine(flat(p), line) > radiusM);
    if (points.length === s.points.length || points.length < 2) return s;
    return { ...s, points, snapM: Math.max(s.snapM, snapM) };
  });
}

/** What rubbing out part of a line takes away, and where the rest must be joined. */
export interface Erasure {
  /** The stretches to rub out, in metres from the start of the line, in order. */
  cuts: [number, number][];
  /** For each cut that leaves line on both sides: where the line before it ends and the line after it begins. */
  joins: [LngLat, LngLat][];
}

/** The point `m` metres along `path`, whose points are `along` metres from its start. */
export function pointAt(path: LngLat[], along: number[], m: number): LngLat {
  if (m <= 0) return path[0];
  let lo = 0;
  let hi = along.length - 1;
  if (m >= along[hi]) return path[hi];
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (along[mid] <= m) lo = mid;
    else hi = mid;
  }
  const t = along[hi] > along[lo] ? (m - along[lo]) / (along[hi] - along[lo]) : 0;
  const [a, b] = [path[lo], path[hi]];
  return [round7(a[0] + (b[0] - a[0]) * t), round7(a[1] + (b[1] - a[1]) * t)];
}

/**
 * What of walk `s`'s line lies within `radiusM` of `track`, the line the
 * eraser was dragged along: the line is checked every quarter of the
 * radius. `null` when that is none of it, or all of it.
 */
export function planErase(s: EditStep, track: LngLat[], radiusM: number): Erasure | null {
  const { path } = s;
  if (path.length < 2 || !track.length || radiusM <= 0) return null;
  const flat = flatAt(path[0][1]);
  const xy = path.map(flat);
  const rub = track.map(flat);
  const along = distances(path);
  const total = along[along.length - 1];
  const step = Math.max(radiusM / 4, 0.25);
  const [minX, maxX] = [Math.min(...rub.map((p) => p[0])) - radiusM, Math.max(...rub.map((p) => p[0])) + radiusM];
  const [minY, maxY] = [Math.min(...rub.map((p) => p[1])) - radiusM, Math.max(...rub.map((p) => p[1])) + radiusM];

  const cuts: [number, number][] = [];
  let open: [number, number] | null = null;
  const mark = (m: number, rubbed: boolean) => {
    if (rubbed) {
      if (open) open[1] = m;
      else open = [m, m];
    } else if (open) {
      cuts.push(open);
      open = null;
    }
  };
  for (let j = 1; j < path.length; j++) {
    const [a, b] = [xy[j - 1], xy[j]];
    const far =
      Math.max(a[0], b[0]) < minX ||
      Math.min(a[0], b[0]) > maxX ||
      Math.max(a[1], b[1]) < minY ||
      Math.min(a[1], b[1]) > maxY;
    if (far) {
      mark(along[j - 1], false);
      continue;
    }
    const n = Math.max(1, Math.ceil((along[j] - along[j - 1]) / step));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const p: [number, number] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      mark(along[j - 1] + (along[j] - along[j - 1]) * t, toLine(p, rub) <= radiusM);
    }
  }
  mark(total, false);
  if (!cuts.length || (cuts[0][0] <= 0 && cuts[cuts.length - 1][1] >= total && cuts.length === 1)) return null;

  const joins: [LngLat, LngLat][] = cuts
    .filter(([a, b]) => a > 0 && b < total)
    .map(([a, b]) => [pointAt(path, along, a), pointAt(path, along, b)]);
  return { cuts, joins };
}

/**
 * What an out-and-back that turns back at an end of a join, or of a
 * stroke traced again, may take with it, in metres each way.
 */
export interface Turn {
  /** The join's or stroke's own length: this far, one of the two ways is new. */
  added: number;
  /** As much again of the walk's own line on both ways: what is left of a small side path. */
  stub: number;
}

/**
 * A point of a line being put together: whether the line from it to the
 * next point is free, and, at an end of a join or stroke, what turning
 * back there may take.
 */
export interface Node {
  p: LngLat;
  free: boolean;
  turn: Turn | null;
}

/** The length of `path` in metres. */
export function lengthOf(path: LngLat[]): number {
  return path.length ? distances(path)[path.length - 1] : 0;
}

/** `path` as nodes, with the free lines of `freeRanges`; a join's or stroke's two ends carry `turn`. */
export function nodesOf(path: LngLat[], freeRanges: [number, number][] = [], turn: Turn | null = null): Node[] {
  const free = path.map((_, i) => freeRanges.some(([a, b]) => a <= i && i < b));
  return path.map((p, i) => ({ p, free: free[i], turn: i === 0 || i === path.length - 1 ? turn : null }));
}

/** The part of the line through `nodes` from `from` to `to` metres along it. */
export function slice(nodes: Node[], along: number[], from: number, to: number): Node[] {
  const path = nodes.map((n) => n.p);
  // The segment each end lies on: the last point at or before it.
  const seg = (m: number) => {
    let i = 0;
    while (i < along.length - 2 && along[i + 1] <= m) i++;
    return i;
  };
  const [i, j] = [seg(from), seg(to)];
  const out: Node[] = [{ p: pointAt(path, along, from), free: nodes[i].free, turn: null }];
  for (let k = i + 1; k <= j; k++) out.push({ ...nodes[k] });
  out.push({ p: pointAt(path, along, to), free: false, turn: null });
  return dedupe(out);
}

/** `nodes` without points that repeat the one before them. */
export function dedupe(nodes: Node[]): Node[] {
  const out: Node[] = [];
  for (const n of nodes) {
    const prev = out[out.length - 1];
    if (prev && haversine(prev.p, n.p) < SAME_M) {
      prev.turn ||= n.turn;
      prev.free = n.free;
    } else out.push({ ...n });
  }
  return out;
}

/** Puts `next` on after `line`: they meet, or a free line joins them. */
export function join(line: Node[], next: Node[]) {
  const end = line[line.length - 1];
  if (!end) return void line.push(...next);
  if (haversine(end.p, next[0].p) <= MEET_M) {
    end.turn ||= next[0].turn;
    end.free = next[0].free;
    line.push(...next.slice(1));
  } else {
    end.free = true;
    line.push(...next);
  }
}

/**
 * How far `path` goes back the way it came around the point `m` metres
 * along it, in metres either side: 0 where it goes on.
 */
function retraceAround(path: LngLat[], along: number[], m: number): number {
  const most = Math.min(m, along[along.length - 1] - m);
  const together = (d: number) => haversine(pointAt(path, along, m - d), pointAt(path, along, m + d)) <= RETRACE_M;
  let d = 0;
  while (d + RETRACE_STEP_M <= most && together(d + RETRACE_STEP_M)) d += RETRACE_STEP_M;
  let apart = Math.min(d + RETRACE_STEP_M, most);
  if (together(apart)) return apart;
  while (apart - d > 0.01) {
    const mid = (d + apart) / 2;
    if (together(mid)) d = mid;
    else apart = mid;
  }
  return d;
}

/**
 * Cuts out the out-and-backs that turn back at an end of a join or
 * stroke. One no longer than the join has it for one of its two ways:
 * the join comes back the way the line left. A longer one is the
 * walk's own beyond that, what is left of a side path rubbed out short
 * of where it leaves the line: it goes too if it is small, and
 * otherwise only the join's part goes, so the walk turns round sooner.
 * A way out and back that runs to an end of the line is no side path.
 */
export function dropRetraces(nodes: Node[]): Node[] {
  for (;;) {
    const path = nodes.map((n) => n.p);
    const along = distances(path);
    const total = along[along.length - 1];
    let best = { d: 0, m: 0 };
    nodes.forEach((n, i) => {
      if (!n.turn) return;
      const m = along[i];
      const all = retraceAround(path, along, m);
      const own = all - n.turn.added;
      const sidePath = own <= n.turn.stub && all < Math.min(m, total - m) - SAME_M;
      const d = own <= SAME_M || sidePath ? all : n.turn.added;
      if (d > best.d) best = { d, m };
    });
    if (best.d < RETRACE_STEP_M) return nodes;
    const before = slice(nodes, along, 0, best.m - best.d);
    join(before, slice(nodes, along, best.m + best.d, total));
    nodes = dedupe(before);
  }
}

/**
 * Rubs out `erasure` from walk `key`, whose line was `path` when it was
 * planned; `routes` join each pair of `erasure.joins` along trails, or
 * are `null` where none was found. Nothing changes if the line has
 * changed since. The walk's points stay as they were drawn.
 */
export function eraseLine(
  steps: EditStep[],
  key: number,
  path: LngLat[],
  erasure: Erasure,
  routes: (Routed | null)[],
): EditStep[] {
  return steps.map((s) => {
    if (s.key !== key || s.path !== path || s.input === "points") return s;
    const nodes = nodesOf(path, s.freeRanges);
    const along = distances(path);
    const total = along[along.length - 1];
    // What is left between the cuts, in metres along the line.
    const kept: [number, number][] = [];
    let from = 0;
    for (const [a, b] of erasure.cuts) {
      if (a > from) kept.push([from, a]);
      from = b;
    }
    if (from < total) kept.push([from, total]);
    if (!kept.length) return s;
    // The cuts with line on both sides, one to a join.
    const inner = erasure.cuts.filter(([a, b]) => a > 0 && b < total);

    let line: Node[] = [];
    kept.forEach(([a, b], i) => {
      if (i > 0) {
        const [start, end] = erasure.joins[i - 1];
        const r = routes[i - 1];
        const straight = haversine(start, end);
        const trails = r && r.path.length >= 2 && r.meters <= JOIN_DETOUR * straight + JOIN_SLACK_M ? r : null;
        // Off the end of a side path, half of the cut was rubbed off each way.
        const [cutFrom, cutTo] = inner[i - 1];
        const turn: Turn = {
          added: trails ? lengthOf(trails.path) : straight,
          stub: (STUB_RATIO * (cutTo - cutFrom)) / 2,
        };
        const joint = trails
          ? nodesOf(trails.path, trails.freeRanges, turn)
          : [
              { p: start, free: true, turn },
              { p: end, free: false, turn },
            ];
        join(line, joint);
      }
      join(line, slice(nodes, along, a, b));
    });
    line = dropRetraces(dedupe(line));
    return line.length < 2 ? s : withLine(s, line);
  });
}

/** Walk `s` with the line through `line` in place of its own, and its length. */
export function withLine(s: EditStep, line: Node[]): EditStep {
  const next: EditStep = { ...s, path: line.map((n) => n.p) };
  next.meters = Math.round(distances(next.path)[next.path.length - 1]);
  const freeRanges: [number, number][] = [];
  line.forEach((n, i) => {
    if (!n.free || i === line.length - 1) return;
    const prev = freeRanges[freeRanges.length - 1];
    if (prev && prev[1] === i) prev[1] = i + 1;
    else freeRanges.push([i, i + 1]);
  });
  if (freeRanges.length) next.freeRanges = freeRanges;
  else delete next.freeRanges;
  return next;
}
