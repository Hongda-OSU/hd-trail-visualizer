// Splitting a walk in two where a click lands on its line: a watch
// track often covers a whole day, and each part wants its own number
// and note. Pure functions over immutable steps, as in tripEdit.
import { haversine } from "./map/geometry";
import type { LngLat } from "./map/types";
import { drawable, last, needsRoute, type EditStep } from "./tripEdit";

/** Neither half may be shorter than this, in metres. */
export const MIN_SPLIT_M = 20;
/** Passes of a line this much farther from a click than the nearest one count as the same place. */
const SAME_PLACE_M = 0.5;
const M_PER_DEG = (6_371_000 * Math.PI) / 180;

/** A walk with a line, routed, and long enough to leave something on both sides. */
export function canSplit(s: EditStep): boolean {
  return s.mode === "walk" && drawable(s) && !needsRoute(s) && s.meters >= 2 * MIN_SPLIT_M;
}

/** Metres east and north, flat at park scale. */
export type Flat = (p: LngLat) => [number, number];

export function flatAt(lat: number): Flat {
  const kx = M_PER_DEG * Math.cos((lat * Math.PI) / 180);
  return ([lon, la]) => [lon * kx, la * M_PER_DEG];
}

/** How far along segment `a`–`b` the point nearest `p` is (0 to 1), and how far it is from `p`. */
export function onSegment(p: [number, number], a: [number, number], b: [number, number]): { t: number; d: number } {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
  return { t, d: Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy) };
}

export const round7 = (x: number) => Math.round(x * 1e7) / 1e7;

/** Metres from the start of `line` to each of its points. */
export function distances(line: LngLat[]): number[] {
  const out = [0];
  for (let i = 1; i < line.length; i++) out.push(out[i - 1] + haversine(line[i - 1], line[i]));
  return out;
}

/**
 * Where a click at `at` cuts `path`: at point `i`, or inside the segment
 * after it when `inside`. Where the line passes the same place more than
 * once, the first pass. `null` when the line is farther than `withinM`.
 */
function cutAt(path: LngLat[], at: LngLat, withinM: number): { i: number; at: LngLat; inside: boolean } | null {
  const flat = flatAt(at[1]);
  const p = flat(at);
  const xy = path.map(flat);
  const hits = xy.slice(1).map((b, i) => ({ i, ...onSegment(p, xy[i], b) }));
  const nearest = Math.min(...hits.map((h) => h.d));
  if (nearest > withinM) return null;
  const { i, t } = hits.find((h) => h.d <= nearest + SAME_PLACE_M)!;
  const [a, b] = [path[i], path[i + 1]];
  const x: LngLat = [round7(a[0] + (b[0] - a[0]) * t), round7(a[1] + (b[1] - a[1]) * t)];
  if (x[0] === a[0] && x[1] === a[1]) return { i, at: a, inside: false };
  if (x[0] === b[0] && x[1] === b[1]) return { i: i + 1, at: b, inside: false };
  return { i, at: x, inside: true };
}

/**
 * How far along `path` each of `points` lies, in metres: the placing
 * nearest them all that never goes back along the line, so a point on
 * the way back of an out-and-back is placed on the way back (dynamic
 * programming over the line's segments, as in dynamic time warping).
 */
function placeAlong(path: LngLat[], points: LngLat[]): number[] {
  const flat = flatAt(path[0][1]);
  const xy = path.map(flat);
  const ps = points.map(flat);
  const at = distances(path);
  const m = path.length - 1;
  // For each point and segment: the least total for points up to this one
  // with this one on that segment or before, and the segment that gives it.
  const from: Int32Array[] = [];
  let before = new Float64Array(m);
  for (let k = 0; k < ps.length; k++) {
    const total = new Float64Array(m);
    const best = new Int32Array(m);
    for (let j = 0; j < m; j++) {
      total[j] = onSegment(ps[k], xy[j], xy[j + 1]).d + before[j];
      best[j] = j > 0 && total[best[j - 1]] <= total[j] ? best[j - 1] : j;
    }
    from.push(best);
    before = total.map((_, j) => total[best[j]]);
  }
  const placed = new Array<number>(ps.length);
  let j = m - 1;
  for (let k = ps.length - 1; k >= 0; k--) {
    j = from[k][j];
    const { t } = onSegment(ps[k], xy[j], xy[j + 1]);
    placed[k] = at[j] + t * (at[j + 1] - at[j]);
  }
  return placed;
}

/** Free ranges of `path` for its two halves cut at point `c` of the first, where `i` is the last point before the cut. */
function splitFree(free: [number, number][], i: number, c: number): [[number, number][], [number, number][]] {
  const first: [number, number][] = [];
  const second: [number, number][] = [];
  for (const [a, b] of free) {
    if (b <= i) {
      first.push([a, b]);
      continue;
    }
    if (a < c) first.push([a, c]);
    second.push([Math.max(a, i) - i, b - i]);
  }
  return [first, second];
}

/**
 * Splits walk `key` in two where a click at `at` lands on its line, if
 * the line passes within `withinM`. The first half keeps the note; the
 * second, keyed `secondKey`, starts where the first ends. Points go to
 * the half they lie along, and both get the cut, so either half can be
 * routed again from its points to the same line. Each half stays as it
 * was input; neither needs routing.
 */
export function splitStep(steps: EditStep[], key: number, at: LngLat, withinM: number, secondKey: number): EditStep[] {
  const s = steps.find((o) => o.key === key);
  if (!s || !canSplit(s)) return steps;
  const cut = cutAt(s.path, at, withinM);
  if (!cut) return steps;
  const { i, at: x, inside } = cut;
  const along = distances(s.path);
  const cutM = along[i] + (inside ? haversine(s.path[i], x) : 0);
  if (cutM < MIN_SPLIT_M || last(along)! - cutM < MIN_SPLIT_M) return steps;

  const paths = inside
    ? [
        [...s.path.slice(0, i + 1), x],
        [x, ...s.path.slice(i + 1)],
      ]
    : [s.path.slice(0, i + 1), s.path.slice(i)];
  const frees = splitFree(s.freeRanges ?? [], i, inside ? i + 1 : i);
  const [m1, m2] = paths.map((p) => last(distances(p))!);
  const firstMeters = Math.round((s.meters * m1) / (m1 + m2));

  const placed = placeAlong(s.path, s.points);
  const near = (p: LngLat | undefined) => !!p && haversine(p, x) <= SAME_PLACE_M;
  const ahead = s.points.filter((_, k) => placed[k] <= cutM);
  const behind = s.points.filter((_, k) => placed[k] > cutM);
  let firstPoints = near(last(ahead)) ? ahead : [...ahead, x];
  let secondPoints = near(behind[0]) ? behind : [x, ...behind];
  if (firstPoints.length < 2) firstPoints = [s.path[0], x];
  if (secondPoints.length < 2) secondPoints = [x, last(s.path)!];

  const half = (points: LngLat[], path: LngLat[], meters: number, free: [number, number][], k: number) => {
    const step: EditStep = {
      mode: s.mode,
      input: s.input,
      points,
      path,
      meters,
      key: k,
      snapM: s.snapM,
      routedFor: points,
    };
    if (free.length) step.freeRanges = free;
    // A traced half takes more strokes after its line, as a traced step read from a file does.
    if (s.input !== "points") step.strokes = [{ drawn: points, snapM: s.snapM, upTo: points }];
    return step;
  };
  const first = half(firstPoints, paths[0], firstMeters, frees[0], key);
  if (s.note) first.note = s.note;
  const second = half(secondPoints, paths[1], s.meters - firstMeters, frees[1], secondKey);
  return steps.flatMap((o) => (o.key === key ? [first, second] : [o]));
}
