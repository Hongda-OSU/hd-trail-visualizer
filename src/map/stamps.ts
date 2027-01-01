// Photos stuck on the map as postage stamps: a toothed white edge, a
// slight tilt, a few words in the bottom margin, and a thin line to the
// place the photo was taken. Sizes follow the photo's longer side.

import type { XY } from "./geometry";
import { overlaps } from "./labels";
import type { MapStyle } from "./styles";
import { attrs, esc, fontFamily, fontSize, num, textWidth, type Box, type Pen } from "./svg";
import type { LngLat, Photo } from "./types";

/** A stamp's photo on its longer side in an export, in pixels. */
export const STAMP = 128;

export interface StampOptions {
  /** A stamp's photo on its longer side, in the drawing's pixels. Default `STAMP`. */
  size?: number;
  /** Each photo's picture by its `file`; one without is drawn blank. */
  hrefs?: Record<string, string>;
}

/** A stamp as placed: where the app finds it to choose or drag it. */
export interface Stamp {
  id: string;
  /** Where the photo was taken. */
  at: XY;
  /** The stamp's middle, and its size before it is tilted. */
  center: XY;
  width: number;
  height: number;
  /** Degrees clockwise. */
  tilt: number;
}

// Shares of the photo's longer side.
const MARGIN = 0.085;
/** The bottom margin when something is written there. */
const FOOT = 0.23;
const CAPTION = 0.15;
const TOOTH = 0.028;
const TOOTH_PITCH = 0.094;
const LEADER = 0.018;
const DOT = 0.05;
/** Room kept around a stamp. */
const ROOM = 0.1;
/** The stamp's own paper and ink: the same on any map. */
const PAPER = "#fcf9f1";
const INK = "#3a342b";
const BLANK = "#d9d2c1";
/** A few degrees either way; a photo keeps its own. */
const TILTS = [-4, 3, -2.5, 4.5, -3.5];
/** How far from the place a stamp's middle may sit, nearest first, in longer sides. */
const REACH = [0.85, 1.1, 1.4, 1.75];
const TURN = 15;

function written(photo: Photo): string {
  return photo.caption?.trim() ?? "";
}

function layout(photo: Photo, size: number) {
  const k = size / Math.max(photo.width, photo.height, 1);
  const [pw, ph] = [Math.max(1, Math.round(photo.width * k)), Math.max(1, Math.round(photo.height * k))];
  const margin = size * MARGIN;
  const foot = written(photo) ? size * FOOT : margin;
  return { pw, ph, margin, foot, width: pw + 2 * margin, height: ph + margin + foot };
}

/** The tilt of the photo `id`, or of the `i`th when its id has no number. */
function tiltOf(id: string, i: number): number {
  const n = /\d+/.exec(id);
  return TILTS[(n ? Number(n[0]) : i) % TILTS.length];
}

function around([x, y]: XY, w: number, h: number, room: number): Box {
  return [x - w / 2 - room, y - h / 2 - room, x + w / 2 + room, y + h / 2 + room];
}

/**
 * Each photo's stamp: where it was dragged to, moved in from the edges
 * of `frame` if it would stand over one; else the nearest place beside
 * where it was taken that is clear of `busy` points (the trip's lines),
 * `taken` boxes (numbers, pins) and the stamps before it, inside `frame`.
 */
export function placeStamps(
  photos: Photo[],
  project: (p: LngLat) => XY,
  size: number,
  busy: XY[],
  taken: Box[],
  frame: Box,
): Stamp[] {
  const room = size * ROOM;
  const placed: Stamp[] = [];
  photos.forEach((photo, i) => {
    const at = project(photo.lngLat);
    const { width, height } = layout(photo, size);
    let center: XY | null = null;
    if (photo.stampAt) {
      const [x, y] = project(photo.stampAt);
      const within = (v: number, low: number, high: number) => Math.max(low, Math.min(Math.max(low, high), v));
      center = [
        within(x, frame[0] + width / 2, frame[2] - width / 2),
        within(y, frame[1] + height / 2, frame[3] - height / 2),
      ];
    } else {
      let least = Infinity;
      for (const reach of REACH) {
        for (let turn = 0; turn < 360; turn += TURN) {
          const a = (turn * Math.PI) / 180;
          const c: XY = [
            at[0] + Math.cos(a) * (reach * size + width / 4),
            at[1] + Math.sin(a) * (reach * size + height / 4),
          ];
          const box = around(c, width, height, room);
          let cost = reach * 4;
          for (const [x, y] of busy) if (x > box[0] && x < box[2] && y > box[1] && y < box[3]) cost += 1;
          for (const t of taken) if (overlaps(box, t)) cost += 60;
          for (const s of placed) {
            const other = around(s.center, s.width, s.height, room);
            if (overlaps(box, other)) cost += 200;
            // The line to the place must not run under another stamp.
            const mid: XY = [(c[0] + at[0]) / 2, (c[1] + at[1]) / 2];
            if (mid[0] > other[0] && mid[0] < other[2] && mid[1] > other[1] && mid[1] < other[3]) cost += 80;
          }
          if (box[0] < frame[0] || box[1] < frame[1] || box[2] > frame[2] || box[3] > frame[3]) cost += 500;
          if (cost < least) [center, least] = [c, cost];
        }
      }
    }
    placed.push({ id: photo.id, at, center: center!, width, height, tilt: tiltOf(photo.id, i) });
  });
  return placed;
}

/** What names must keep off: each stamp, and points along its line to the place. */
export function stampRoom(stamps: Stamp[], size: number): { boxes: Box[]; points: XY[] } {
  const points: XY[] = [];
  for (const s of stamps) {
    const n = Math.ceil(Math.hypot(s.at[0] - s.center[0], s.at[1] - s.center[1]) / 4);
    for (let k = 0; k <= n; k++) {
      points.push([
        s.center[0] + ((s.at[0] - s.center[0]) * k) / Math.max(n, 1),
        s.center[1] + ((s.at[1] - s.center[1]) * k) / Math.max(n, 1),
      ]);
    }
  }
  return { boxes: stamps.map((s) => around(s.center, s.width, s.height, size * ROOM * 0.5)), points };
}

/** A stamp's outline with its teeth bitten out, clockwise from the top left, around 0, 0. */
function toothed(w: number, h: number, size: number): string {
  const r = size * TOOTH;
  let d = `M${num(-w / 2)} ${num(-h / 2)}`;
  const side = (x0: number, y0: number, dx: number, dy: number, len: number) => {
    const n = Math.max(2, Math.round(len / (size * TOOTH_PITCH)));
    const pitch = len / n;
    for (let i = 0; i < n; i++) {
      const m = (i + 0.5) * pitch;
      d += `L${num(x0 + dx * (m - r))} ${num(y0 + dy * (m - r))}`;
      d += `A${num(r)} ${num(r)} 0 0 0 ${num(x0 + dx * (m + r))} ${num(y0 + dy * (m + r))}`;
    }
    d += `L${num(x0 + dx * len)} ${num(y0 + dy * len)}`;
  };
  side(-w / 2, -h / 2, 1, 0, w);
  side(w / 2, -h / 2, 0, 1, h);
  side(w / 2, h / 2, -1, 0, w);
  side(-w / 2, h / 2, 0, -1, h);
  return `${d}Z`;
}

/**
 * One stamp around 0, 0, upright: its shadow, its toothed paper, the
 * photo from `href`, or a blank in its place, and what is written on it.
 */
export function stampMarkup(photo: Photo, style: MapStyle, size: number, href?: string): string {
  const { pw, ph, margin, foot, width, height } = layout(photo, size);
  const outline = toothed(width, height, size);
  const [x, y] = [-pw / 2, -height / 2 + margin];
  const picture = href
    ? `<image${attrs({ href, x, y, width: pw, height: ph, preserveAspectRatio: "xMidYMid slice" })}/>`
    : `<rect${attrs({ x, y, width: pw, height: ph, fill: BLANK })}/>`;
  const caption = written(photo);
  let words = "";
  if (caption) {
    // Smaller when the words are wider than the photo.
    const em = textWidth(style, caption) * fontSize(style, caption, 1);
    const font = Math.min(size * CAPTION, pw / Math.max(em, 0.01));
    words = `<text${attrs({
      x: 0,
      y: height / 2 - foot / 2 + font * 0.34,
      "font-family": fontFamily(style, caption),
      "font-size": fontSize(style, caption, font),
      fill: INK,
      "text-anchor": "middle",
    })}>${esc(caption)}</text>`;
  }
  return (
    `<path${attrs({ d: outline, transform: `translate(${num(size * 0.018)} ${num(size * 0.026)})`, fill: "#1a1710", opacity: 0.3 })}/>` +
    `<path${attrs({ d: outline, fill: PAPER, stroke: INK, "stroke-opacity": 0.4, "stroke-width": size * 0.008 })}/>` +
    picture +
    `<rect${attrs({ x, y, width: pw, height: ph, fill: "none", stroke: INK, "stroke-opacity": 0.35, "stroke-width": size * 0.009 })}/>` +
    words
  );
}

/** Where the line from a stamp's middle `c` to the place `at` leaves a stamp `w` by `h`; null when the place is under it. */
export function stampEdge(c: XY, at: XY, w: number, h: number): XY | null {
  const [dx, dy] = [at[0] - c[0], at[1] - c[1]];
  const t = Math.min(w / 2 / Math.max(Math.abs(dx), 0.01), h / 2 / Math.max(Math.abs(dy), 0.01));
  return t < 1 ? [c[0] + dx * t, c[1] + dy * t] : null;
}

/**
 * The stamps `placeStamps` placed for `photos`, in the same order: the
 * lines to their places under all of them, each in a group marked
 * `data-leader` with its photo's id beside the dot at the place, then
 * each stamp in a group marked `data-photo`.
 */
export function renderStamps(
  photos: Photo[],
  stamps: Stamp[],
  style: MapStyle,
  pen: Pen,
  { size = STAMP, hrefs = {} }: StampOptions = {},
): string {
  const leaders = stamps.map((s) => {
    // The line starts at the stamp's edge towards the place.
    const from = stampEdge(s.center, s.at, s.width, s.height);
    const line = from
      ? pen.line(from[0], from[1], s.at[0], s.at[1], { stroke: style.ink, strokeWidth: size * LEADER, roughness: 0.7 })
      : "";
    const dot = `<circle${attrs({ cx: s.at[0], cy: s.at[1], r: size * DOT, fill: style.ink, stroke: style.paper, "stroke-width": size * LEADER })}/>`;
    return `<g${attrs({ "data-leader": s.id })}>${line}</g>${dot}`;
  });
  const drawn = stamps.map(
    (s, i) =>
      `<g${attrs({ "data-photo": s.id, transform: `translate(${num(s.center[0])} ${num(s.center[1])}) rotate(${s.tilt})` })}>` +
      stampMarkup(photos[i], style, size, hrefs[photos[i].file]) +
      `</g>`,
  );
  return leaders.join("") + drawn.join("");
}
