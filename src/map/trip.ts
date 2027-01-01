// A trip over the base map: walks, drives, step numbers and pins, with
// the parameters of the M0 prototype. Sizes are in pixels at any zoom.

import { along, distToSegment, inside, type XY } from "./geometry";
import { overlaps, type Label, type Spot } from "./labels";
import type { Projection } from "./projection";
import { STAMP, placeStamps, renderStamps, stampRoom, type Stamp, type StampOptions } from "./stamps";
import type { MapStyle } from "./styles";
import { ASCENT, DESCENT, attrs, fontFamily, type Box, type Pen } from "./svg";
import type { Photo, Pin, Step } from "./types";

/** What the map draws of a trip; an editor's unsaved steps draw too. */
export interface TripDrawing {
  steps: Step[];
  pins: Pin[];
  photos?: Photo[];
}

/** A step number's circle across. */
const BADGE = 38;
/** How far a walk's number sits from the line. */
const BADGE_OFFSET = 26;
/** Where along a walk its number may go, best first. */
const BADGE_TRIES = [0.5, 0.4, 0.6, 0.3, 0.7];
/** How far a drive's arc bows out, as a share of its length. */
const BULGE = 0.18;
const PIN_DOT = 14;
const PIN_SIZE = 23;
/** A pin on a lake names the lake: smaller, in the water's colour, with no dot, as in M0. */
const LAKE_PIN_SIZE = 20;
/** A pin named after a lake this close to it, in metres, is on the lake too: placed on its shore. */
const LAKE_NEAR_M = 100;
const NOTE_SIZE = 21;
/** From a pin's name down to its note. */
const NOTE_DY = 24;
/** From a pin's dot to its name, past the room names keep from the dot. */
const PIN_GAP = 10;
/** How much farther from the dot a pin's name may go when lines are in the way. */
const PIN_FARTHER = 18;
/** Room kept between numbers, and between a number and a pin. */
const GAP = 4;
/** How far apart the points that keep names off the lines are. */
const SAMPLE_PX = 4;

export interface TripLayers {
  /** The steps' lines, drawn under the map's names. */
  lines: string;
  /** Pin dots and step numbers, drawn over everything. */
  marks: string;
  /** Pins' names and notes, to place before the map's own names. */
  labels: Label[];
  /** The photos' stamps and the lines to their places, drawn last. */
  stamps: string;
  /** Where each photo's stamp is, in the photos' order. */
  placed: Stamp[];
  /** Where names must not go: step numbers, pin dots and stamps. */
  avoid: Box[];
  /** Points along the steps' lines and the stamps' lines, which names must not cross. */
  keepOff: XY[];
}

/**
 * Where a drive from `a` to `b` bows to: to the left of the way it goes,
 * so a drive there and back draws two arcs, one each side.
 */
export function driveArc(a: XY, b: XY): { apex: XY; normal: XY } {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len = Math.hypot(dx, dy) || 1;
  const normal: XY = [-dy / len, dx / len];
  const bulge = BULGE * len;
  return { apex: [(a[0] + b[0]) / 2 + normal[0] * bulge, (a[1] + b[1]) / 2 + normal[1] * bulge], normal };
}

/** Runs of a path's segments, each all snapped or all free; neighbouring runs share a point. */
export function freeRuns(path: XY[], freeRanges: [number, number][] = []): { pts: XY[]; free: boolean }[] {
  const runs: { pts: XY[]; free: boolean }[] = [];
  for (let i = 1; i < path.length; i++) {
    // Segment i - 1 → i is free when both its ends are in one range.
    const free = freeRanges.some(([a, b]) => a <= i - 1 && i <= b);
    const last = runs[runs.length - 1];
    if (last?.free === free) last.pts.push(path[i]);
    else runs.push({ pts: [path[i - 1], path[i]], free });
  }
  return runs;
}

/** `a,b` keys of the segments the trip's walks follow on trails, both ways round. */
export function walkedSegments(trip: TripDrawing): Set<string> {
  const keys = new Set<string>();
  for (const step of trip.steps) {
    if (step.mode !== "walk") continue;
    const ranges = step.freeRanges ?? [];
    for (let i = 1; i < step.path.length; i++) {
      if (ranges.some(([a, b]) => a <= i - 1 && i <= b)) continue;
      const [a, b] = [step.path[i - 1].join(), step.path[i].join()];
      keys.add(`${a};${b}`).add(`${b};${a}`);
    }
  }
  return keys;
}

/** Points every `SAMPLE_PX` along a polyline, ends included. */
function sample(pts: XY[]): XY[] {
  const out: XY[] = pts.length ? [pts[0]] : [];
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / SAMPLE_PX);
    for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
}

/** About the arc rough.js draws through `a`, `apex` and `b`: the parabola through them. */
function arcPoints(a: XY, apex: XY, b: XY): XY[] {
  const c: XY = [2 * apex[0] - (a[0] + b[0]) / 2, 2 * apex[1] - (a[1] + b[1]) / 2];
  const n = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / SAMPLE_PX));
  return Array.from({ length: n + 1 }, (_, k) => {
    const t = k / n;
    const [u, v, w] = [(1 - t) ** 2, 2 * (1 - t) * t, t * t];
    return [u * a[0] + v * c[0] + w * b[0], u * a[1] + v * c[1] + w * b[1]] as XY;
  });
}

function far(p: XY, from: XY[], d: number): boolean {
  return from.every((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) >= d);
}

function box([x, y]: XY, r: number): Box {
  return [x - r, y - r, x + r, y + r];
}

/**
 * A pin's name, its note under it, beside the dot: right, left, below,
 * above, then at the corners; then all of those farther out. A pin on a
 * lake has no dot and tries the spot itself first. Always placed: the
 * names are the user's own. `scale` is how much bigger than usual the
 * name and note are drawn.
 */
function pinLabel(style: MapStyle, pin: Pin, [x, y]: XY, onLake: boolean, scale: number): Label | null {
  const text = pin.label.trim();
  if (!text) return null;
  const note = pin.note.trim();
  const size = (onLake ? LAKE_PIN_SIZE : PIN_SIZE) * scale;
  const [noteSize, noteDy] = [NOTE_SIZE * scale, NOTE_DY * scale];
  const top = ASCENT * size;
  const bottom = note ? noteDy + DESCENT * noteSize : DESCENT * size;
  // The baseline that centres the name and note on the dot.
  const middle = y + (top - bottom) / 2;
  const around = (r: number): Spot[] => [
    { x: x + r, y: middle },
    { x: x - r, y: middle, anchor: "end" },
    { x, y: y + r + top, anchor: "middle" },
    { x, y: y - r - bottom, anchor: "middle" },
    { x: x + r, y: y + r + top },
    { x: x + r, y: y - r - bottom },
    { x: x - r, y: y + r + top, anchor: "end" },
    { x: x - r, y: y - r - bottom, anchor: "end" },
  ];
  const r = onLake ? PIN_GAP * scale : PIN_DOT / 2 + PIN_GAP * scale;
  const spots = [...around(r), ...around(r + PIN_FARTHER * scale)];
  return {
    text,
    size,
    fill: onLake ? style.water.label : style.ink,
    weight: style.latinBold,
    below: note ? { text: note, size: noteSize, fill: style.walk.stroke, dy: noteDy } : undefined,
    always: true,
    spots: onLake ? [{ x, y: middle, anchor: "middle" }, ...spots] : spots,
  };
}

function distToRing(p: XY, ring: XY[]): number {
  let d = Infinity;
  for (let i = 1; i < ring.length; i++) d = Math.min(d, distToSegment(p, ring[i - 1], ring[i]));
  return d;
}

/**
 * `lakes`: the water on the map, its outlines in the map's pixels.
 * `keepClear`: where step numbers must not go, such as an export's
 * scale bar. `nameScale`: how much bigger than usual pins' names and
 * notes are drawn. `numberScale`: the same for step numbers. `stamps`:
 * how the trip's photos are drawn.
 */
export function renderTrip(
  trip: TripDrawing,
  proj: Projection,
  style: MapStyle,
  pen: Pen,
  lakes: { name?: string; ring: XY[] }[] = [],
  keepClear: Box[] = [],
  nameScale = 1,
  numberScale = 1,
  stamps: StampOptions = {},
): TripLayers {
  const R = style.roughness;
  const badge = BADGE * numberScale;
  const pinsAt = trip.pins.map((p) => proj.project(p.lngLat));
  const onLake = trip.pins.map((pin, i) => {
    const label = pin.label.trim().toLowerCase();
    return lakes.some(
      ({ name, ring }) =>
        inside(pinsAt[i], ring) ||
        (name?.toLowerCase() === label && distToRing(pinsAt[i], ring) <= LAKE_NEAR_M * proj.pxPerM),
    );
  });
  const dotsAt = pinsAt.filter((_, i) => !onLake[i]);

  // Each number at its first place clear of the numbers before it and
  // of the pins, else at its first place.
  const badges: { n: number; at: XY; color: string }[] = [];
  const steps = trip.steps.map((step, i) => {
    const path = step.path.map(proj.project);
    if (path.length < 2) return null;
    let tries: XY[];
    if (step.mode === "walk") {
      tries = BADGE_TRIES.flatMap((frac) => {
        const { at, dir } = along(path, frac);
        const offset = BADGE_OFFSET * numberScale;
        const side: XY = [-dir[1] * offset, dir[0] * offset];
        return [[at[0] + side[0], at[1] + side[1]] as XY, [at[0] - side[0], at[1] - side[1]] as XY];
      });
    } else {
      const [a, b] = [path[0], path[path.length - 1]];
      const { apex, normal } = driveArc(a, b);
      tries = [4, 4 + badge].map((d) => [apex[0] + normal[0] * d, apex[1] + normal[1] * d] as XY);
    }
    const placed = badges.map((b) => b.at);
    const at =
      tries.find(
        (p) =>
          far(p, placed, badge + GAP) &&
          far(p, pinsAt, (badge + PIN_DOT) / 2 + GAP) &&
          keepClear.every((b) => !overlaps(box(p, badge / 2 + GAP), b)),
      ) ?? tries[0];
    const color = step.mode === "walk" ? style.walk.stroke : style.drive.stroke;
    badges.push({ n: i + 1, at, color });
    return { step, path };
  });

  // Drawn in step order, so each line keeps its wobble when later steps change.
  const lines = steps.map((s) => {
    if (!s) return "";
    const { step, path } = s;
    if (step.mode === "drive") {
      const [a, b] = [path[0], path[path.length - 1]];
      if (a[0] === b[0] && a[1] === b[1]) return "";
      return pen.curve([a, driveArc(a, b).apex, b], {
        stroke: style.drive.stroke,
        strokeWidth: style.drive.width,
        roughness: 0.9 * R,
        strokeLineDash: style.drive.dash,
      });
    }
    return freeRuns(path, step.freeRanges)
      .map(({ pts, free }) =>
        free
          ? pen.linearPath(pts, {
              stroke: style.walk.stroke,
              strokeWidth: style.walk.free.width,
              roughness: style.walk.roughness,
              strokeLineDash: style.walk.free.dash,
              disableMultiStroke: true,
            })
          : pen.linearPath(pts, {
              stroke: style.walk.stroke,
              strokeWidth: style.walk.width,
              roughness: style.walk.roughness,
              bowing: 0.6,
            }),
      )
      .join("");
  });

  const dots = dotsAt.map(([x, y]) =>
    pen.circle(x, y, PIN_DOT, { fill: style.ink, fillStyle: "solid", stroke: style.ink, roughness: 0.8 }),
  );
  const numbers = badges.map(({ n, at: [x, y], color }) => {
    const circle = pen.circle(x, y, badge, {
      fill: style.paper,
      fillStyle: "solid",
      stroke: color,
      strokeWidth: 2.2 * numberScale,
      // A smaller circle with the same wobble would come out lumpy.
      roughness: (style.badgeRoughness ?? 1.3 * R) * Math.min(1, numberScale),
    });
    const text = attrs({
      x,
      y: y + badge * 0.24,
      "font-family": fontFamily(style, String(n)),
      "font-size": badge * 0.72,
      "font-weight": style.latinBold,
      fill: color,
      "text-anchor": "middle",
    });
    return `${circle}<text${text}>${n}</text>`;
  });

  const avoid = [...badges.map((b) => box(b.at, badge / 2)), ...dotsAt.map((p) => box(p, PIN_DOT / 2 + 2))];
  const keepOff = steps.flatMap((s) => {
    if (!s) return [];
    if (s.step.mode === "walk") return sample(s.path);
    const [a, b] = [s.path[0], s.path[s.path.length - 1]];
    return arcPoints(a, driveArc(a, b).apex, b);
  });

  // Stamps last: they take what room the lines, numbers and pins leave,
  // and a trip without photos draws as it did before there were any.
  const photos = trip.photos ?? [];
  const size = stamps.size ?? STAMP;
  const placed = placeStamps(
    photos,
    proj.project,
    size,
    keepOff,
    [...avoid, ...keepClear],
    [0, 0, proj.width, proj.height],
  );
  const room = stampRoom(placed, size);

  return {
    lines: lines.join(""),
    marks: dots.join("") + numbers.join(""),
    labels: trip.pins.map((p, i) => pinLabel(style, p, pinsAt[i], onLake[i], nameScale)).filter((l): l is Label => !!l),
    stamps: photos.length ? renderStamps(photos, placed, style, pen, { ...stamps, size }) : "",
    placed,
    avoid: [...avoid, ...room.boxes],
    keepOff: [...keepOff, ...room.points],
  };
}
