// The picture an export saves, laid out as M0's: the map framed around
// the trip, with a scale bar, north arrow and attribution, its photos
// stuck on as stamps, and beside it a panel with the title, date, steps
// and legend (PRD §6.4). The fonts go in afterwards with `embedFonts`.

import { renderBaseMap } from "./basemap";
import { distToSegment, type XY } from "./geometry";
import { PX_PER_M, frameAround, makeProjection } from "./projection";
import { styleById, type MapStyle } from "./styles";
import { Pen, attrs, esc, fontFamily, fontSize, halo, haloBox, textWidth, type Anchor, type Box } from "./svg";
import { driveArc } from "./trip";
import type { BBox, LngLat, Park, Pin, Step, Trip } from "./types";

/** What an export draws of a trip; a trip file holds more. */
export type ExportTrip = Pick<Trip, "title" | "date" | "steps" | "pins" | "style" | "photos">;

/** The map's height, unless the panel needs more. */
export const MAP_H = 1080;
export const PANEL_W = 440;
/** Room around the trip, at least, inside the map. */
const MARGIN = 60;
/** The map's width against `MAP_H`: from 4:5 to 16:9. */
const MIN_ASPECT = 4 / 5;
const MAX_ASPECT = 16 / 9;
/** A short trip is drawn no closer than the app can zoom. */
const MAX_ZOOM = 4;

export const ATTRIBUTION = "© OpenStreetMap contributors";
/** Scale bar lengths to choose from, in metres: the longest that fits in `SCALE_MAX_PX`. */
const SCALE_M = [50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10_000, 20_000, 25_000, 50_000];
const SCALE_MAX_PX = 280;
/** How far the trip must keep from the scale bar and the north arrow's middle for them to go there. */
const BAR_ROOM = 30;
const NORTH_ROOM = 60;
/** How far apart along the scale bar its distance from the trip is checked. */
const BAR_STEP = 10;

// The panel, in M0's sizes: text left edge, sizes, baselines.
const PAD = 34;
const RIGHT_PAD = 30;
const TITLE_SIZE = 40;
const TITLE_Y = 74;
const TITLE_LINE = 46;
const DATE_SIZE = 22;
const DATE_DY = 40;
const ROWS_DY = 62;
const BADGE = 34;
const BADGE_X = 18;
const NUMBER_SIZE = 26;
const NOTE_X = 50;
const NOTE_SIZE = 22;
const NOTE_LINE = 28;
const META_SIZE = 18;
const ROW = 76;
const LEGEND_DY = 10;
const LEGEND_LINE = 36;
const LEGEND_SIZE = 20;
const SOURCE_SIZE = 17;
/** From the bottom to the data line's baseline. */
const SOURCE_DY = 40;
/** Room kept between the legend and the data line. */
const SOURCE_GAP = 60;

/** The steps an export draws: those with a line and a length. */
export function finishedSteps(steps: Step[]): Step[] {
  return steps.filter((s) => s.path.length >= 2 && s.meters > 0);
}

export interface ExportFrame {
  /** What the map shows, for `renderBaseMap`. */
  frame: BBox;
  zoom: number;
  /** The map's size in pixels, without the panel. */
  width: number;
  height: number;
}

/**
 * The map around `steps`, `pins` and `places`, such as where the trip's
 * photos were taken, at least `MARGIN` from its edges: as close as fits
 * `MAP_H`, and as wide as the trip, from 4:5 to 16:9. A taller `height`
 * shows more above and below at the same scale.
 */
export function exportFrame(steps: Step[], pins: Pin[], height = MAP_H, places: LngLat[] = []): ExportFrame {
  const pts = [...steps.flatMap((s) => s.path), ...pins.map((p) => p.lngLat), ...places];
  if (!pts.length) throw new Error("没有可以导出的路线");
  const lngs = pts.map((p) => p[0]);
  const lats = pts.map((p) => p[1]);
  // One pixel a metre: the trip's size in metres.
  const ref = makeProjection([Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)], 1);
  const xy = pts.map(ref.project);
  for (const s of steps) {
    if (s.mode === "drive") xy.push(driveArc(ref.project(s.path[0]), ref.project(s.path[s.path.length - 1])).apex);
  }
  const xs = xy.map((p) => p[0]);
  const ys = xy.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const pxPerM = Math.min(
    (MAP_H - 2 * MARGIN) / Math.max(y1 - y0, 1),
    (MAP_H * MAX_ASPECT - 2 * MARGIN) / Math.max(x1 - x0, 1),
    PX_PER_M * MAX_ZOOM,
  );
  const fit = (x1 - x0) * pxPerM + 2 * MARGIN;
  const width = Math.round(Math.min(Math.max(fit, MAP_H * MIN_ASPECT), MAP_H * MAX_ASPECT));
  const center = ref.invert([(x0 + x1) / 2, (y0 + y1) / 2]);
  return { frame: frameAround(center, width, height, pxPerM), zoom: pxPerM / PX_PER_M, width, height };
}

/** The longest scale bar that fits, and its label. */
export function scaleBar(pxPerM: number): { metres: number; px: number; label: string } {
  const metres = [...SCALE_M].reverse().find((m) => m * pxPerM <= SCALE_MAX_PX) ?? SCALE_M[0];
  return { metres, px: metres * pxPerM, label: metres < 1000 ? `${metres} m` : `${metres / 1000} km` };
}

export interface ExportPicture {
  svg: string;
  width: number;
  height: number;
}

/**
 * The whole picture: map and panel, `MAP_H` tall or more, without fonts.
 * `pictures` holds each photo's picture by its file, as a data URL so
 * the SVG needs nothing beside it; a photo without one is a blank stamp.
 */
export function renderExport(park: Park, trip: ExportTrip, pictures: Record<string, string> = {}): ExportPicture {
  const style = styleById(trip.style);
  const steps = finishedSteps(trip.steps);
  if (!steps.length) throw new Error("还没有画完的路线，不能导出");
  const photos = trip.photos ?? [];
  const panel = layoutPanel(style, trip, steps, park.osmBase);
  const height = Math.max(MAP_H, Math.ceil(panel.bottom + SOURCE_GAP + SOURCE_DY));
  const { frame, zoom, width } = exportFrame(
    steps,
    trip.pins,
    height,
    photos.map((p) => p.lngLat),
  );
  const proj = makeProjection(frame, PX_PER_M * zoom);
  const lines = steps.map((s): XY[] => {
    const path = s.path.map(proj.project);
    if (s.mode === "walk") return path;
    const [a, b] = [path[0], path[path.length - 1]];
    return [a, driveArc(a, b).apex, b];
  });
  const furniture = mapFurniture(style, width, height, scaleBar(PX_PER_M * zoom), (p) =>
    clearance(
      p,
      lines,
      trip.pins.map((pin) => proj.project(pin.lngLat)),
    ),
  );

  const pen = new Pen();
  const map = renderBaseMap(park, frame, style, {
    trip: { steps, pins: trip.pins, photos },
    zoom,
    pen,
    avoid: furniture.boxes,
    stamps: { hrefs: pictures },
  });
  const total = width + PANEL_W;
  const svg =
    `<svg${attrs({ xmlns: "http://www.w3.org/2000/svg", width: total, height, viewBox: `0 0 ${total} ${height}` })}>` +
    map.svg +
    `<g data-layer="furniture">${furniture.draw(pen)}</g>` +
    `<g data-layer="panel">${drawPanel(style, pen, panel, width, height)}</g>` +
    `</svg>`;
  return { svg, width: total, height };
}

/**
 * Scale bar bottom left and north arrow top right, as in M0, unless the
 * trip runs there; attribution bottom right. `clear` is how far a point
 * is from the trip's lines and pins.
 */
function mapFurniture(
  style: MapStyle,
  W: number,
  H: number,
  scale: ReturnType<typeof scaleBar>,
  clear: (p: XY) => number,
) {
  const barClear = ([x, y]: XY) => {
    let d = Infinity;
    for (let t = 0; t <= scale.px; t += BAR_STEP) d = Math.min(d, clear([x + t, y - 10]));
    return d;
  };
  const [x0, y0] = firstClear<XY>(
    [
      [36, H - 40],
      [W - 36 - scale.px, H - 64],
    ],
    barClear,
    BAR_ROOM,
  );
  const [nx, ny] = firstClear<XY>(
    [
      [W - 46, 70],
      [46, 70],
      [W - 46, H - 200],
    ],
    ([x, y]) => clear([x, y + 18]),
    NORTH_ROOM,
  );
  const [ax, ay] = [W - 14, H - 14];
  const boxes: Box[] = [
    [x0 - 6, y0 - 44, x0 + scale.px + 6, y0 + 14],
    [nx - 16, ny - 30, nx + 16, ny + 72],
    haloBox(style, ax, ay, ATTRIBUTION, { size: 18, anchor: "end" }),
  ];
  const draw = (pen: Pen) => {
    const ink = { stroke: style.ink, strokeWidth: 2, roughness: style.roughness };
    return (
      pen.line(x0, y0, x0 + scale.px, y0, ink) +
      pen.line(x0, y0 - 8, x0, y0 + 8, ink) +
      pen.line(x0 + scale.px, y0 - 8, x0 + scale.px, y0 + 8, ink) +
      halo(style, x0 + scale.px / 2, y0 - 14, scale.label, { size: 24, anchor: "middle" }) +
      pen.line(nx, ny + 34, nx, ny - 20, ink) +
      pen.polygon(
        [
          [nx - 10, ny - 4],
          [nx, ny - 26],
          [nx + 10, ny - 4],
        ],
        { ...ink, fill: style.ink, fillStyle: "solid" },
      ) +
      halo(style, nx, ny + 62, "N", { size: 28, weight: style.latinBold, anchor: "middle" }) +
      halo(style, ax, ay, ATTRIBUTION, { size: 18, fill: style.muted, anchor: "end" })
    );
  };
  return { boxes, draw };
}

/** The first of `spots` at least `room` from the trip, else the one farthest from it. */
function firstClear<T>(spots: T[], clear: (s: T) => number, room: number): T {
  const scored = spots.map((s) => ({ s, d: clear(s) }));
  return (scored.find((x) => x.d >= room) ?? scored.reduce((a, b) => (b.d > a.d ? b : a))).s;
}

/** How far `p` is from the nearest line or dot. */
function clearance(p: XY, lines: XY[][], dots: XY[]): number {
  let d = Infinity;
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) d = Math.min(d, distToSegment(p, line[i - 1], line[i]));
  }
  for (const q of dots) d = Math.min(d, Math.hypot(p[0] - q[0], p[1] - q[1]));
  return d;
}

interface PanelRow {
  n: number;
  color: string;
  /** Baseline of the note's first line; the number sits by it. */
  y: number;
  note: string[];
  /** The text whose fonts the row is set in. */
  like: string;
  noteFill: string;
  meta: string | null;
}

interface PanelLayout {
  title: string[];
  titleLike: string;
  dateLine: string;
  dateY: number;
  rows: PanelRow[];
  legend: { kind: "walk" | "drive" | "free"; text: string; y: number }[];
  source: string;
  /** The lowest baseline above the data line. */
  bottom: number;
}

/** Where everything in the panel goes, from the top: the picture's height waits on it. */
function layoutPanel(style: MapStyle, trip: ExportTrip, steps: Step[], osmBase: string): PanelLayout {
  const title = wrap(style, trip.title, TITLE_SIZE, PANEL_W - PAD - RIGHT_PAD);
  const dateY = TITLE_Y + (title.length - 1) * TITLE_LINE + DATE_DY;
  const walked = steps.filter((s) => s.mode === "walk").reduce((m, s) => m + s.meters, 0);
  const dateLine = walked > 0 ? `${trip.date} · 步行 ${km(walked)}` : trip.date;

  let y = dateY + ROWS_DY;
  const rows = steps.map((s, i): PanelRow => {
    const walk = s.mode === "walk";
    const written = s.note?.trim() ?? "";
    const like = written || (walk ? "步行" : "开车");
    const note = wrap(style, like, NOTE_SIZE, PANEL_W - PAD - NOTE_X - RIGHT_PAD);
    const meta = walk ? km(s.meters) : written ? "开车" : null;
    const row = {
      n: i + 1,
      color: walk ? style.walk.stroke : style.drive.stroke,
      y,
      note,
      like,
      noteFill: written ? style.ink : style.muted,
      meta,
    };
    y += ROW + (note.length - 1) * NOTE_LINE;
    return row;
  });

  const kinds = [
    { kind: "walk" as const, text: "步行（沿步道自动连线）", shown: steps.some((s) => s.mode === "walk") },
    { kind: "drive" as const, text: "开车（只连两点）", shown: steps.some((s) => s.mode === "drive") },
    { kind: "free" as const, text: "自由线（附近没有步道）", shown: steps.some((s) => s.freeRanges?.length) },
  ].filter((k) => k.shown);
  const legend = kinds.map((k, i) => ({ kind: k.kind, text: k.text, y: y + LEGEND_DY + i * LEGEND_LINE }));
  const bottom = legend.length ? legend[legend.length - 1].y : y - ROW;
  return {
    title,
    titleLike: trip.title,
    dateLine,
    dateY,
    rows,
    legend,
    source: `数据：OpenStreetMap，${osmBase.slice(0, 10)}`,
    bottom,
  };
}

function drawPanel(style: MapStyle, pen: Pen, p: PanelLayout, x: number, H: number): string {
  const R = style.roughness;
  const lx = x + PAD;
  const out = [
    `<rect${attrs({ x, y: 0, width: PANEL_W, height: H, fill: style.panel })}/>`,
    pen.line(x + 2, 12, x + 2, H - 12, { stroke: style.panelLine, strokeWidth: 1.6, roughness: R }),
    ...p.title.map((line, i) =>
      text(style, lx, TITLE_Y + i * TITLE_LINE, line, { size: TITLE_SIZE, like: p.titleLike }),
    ),
    text(style, lx, p.dateY, p.dateLine, { size: DATE_SIZE, fill: style.muted }),
  ];
  for (const row of p.rows) {
    const cx = lx + BADGE_X;
    out.push(
      pen.circle(cx, row.y - 8, BADGE, {
        fill: style.paper,
        fillStyle: "solid",
        stroke: row.color,
        strokeWidth: 2,
        roughness: style.badgeRoughness ?? 1.3 * R,
      }),
      text(style, cx, row.y + 1, String(row.n), {
        size: NUMBER_SIZE,
        weight: style.latinBold,
        fill: row.color,
        anchor: "middle",
      }),
      ...row.note.map((line, j) =>
        text(style, lx + NOTE_X, row.y - 2 + j * NOTE_LINE, line, {
          size: NOTE_SIZE,
          fill: row.noteFill,
          like: row.like,
        }),
      ),
    );
    if (row.meta) {
      const y = row.y + 26 + (row.note.length - 1) * NOTE_LINE;
      out.push(text(style, lx + NOTE_X, y, row.meta, { size: META_SIZE, fill: row.color, like: row.like }));
    }
  }
  for (const { kind, text: label, y } of p.legend) {
    const [x0, x1, ly] = [lx, lx + 46, y - 8];
    if (kind === "walk") {
      out.push(pen.line(x0, ly, x1, ly, { stroke: style.walk.stroke, strokeWidth: style.walk.width, roughness: R }));
    } else if (kind === "drive") {
      out.push(
        pen.line(x0, ly, x1, ly, {
          stroke: style.drive.stroke,
          strokeWidth: style.drive.width,
          roughness: 0.9 * R,
          strokeLineDash: style.drive.dash,
        }),
      );
    } else {
      out.push(
        pen.line(x0, ly, x1, ly, {
          stroke: style.walk.stroke,
          strokeWidth: style.walk.free.width,
          roughness: style.walk.roughness,
          strokeLineDash: style.walk.free.dash,
          disableMultiStroke: true,
        }),
      );
    }
    out.push(text(style, lx + 60, y, label, { size: LEGEND_SIZE }));
  }
  out.push(text(style, lx, H - SOURCE_DY, p.source, { size: SOURCE_SIZE, fill: style.muted }));
  return out.join("");
}

function km(m: number): string {
  return `${(m / 1000).toFixed(1)} km`;
}

/** Panel text: no halo, on the panel's own colour. */
function text(
  style: MapStyle,
  x: number,
  y: number,
  s: string,
  a: { size: number; fill?: string; weight?: number; anchor?: Anchor; like?: string },
): string {
  const like = a.like ?? s;
  return `<text${attrs({
    x,
    y,
    "font-family": fontFamily(style, like),
    "font-size": fontSize(style, like, a.size),
    "font-weight": a.weight,
    "text-anchor": a.anchor,
    fill: a.fill ?? style.ink,
  })}>${esc(s)}</text>`;
}

/** Runs of printable ASCII, runs of space, or any one other character. */
const TOKEN = /[\x21-\x7e]+|\s+|./gu;

/**
 * `s` in lines no wider than `maxW` at `size`: breaking between words
 * and between Chinese characters, and inside a word too long for a line.
 */
export function wrap(style: MapStyle, s: string, size: number, maxW: number): string[] {
  const px = (t: string) => textWidth(style, t, s) * fontSize(style, s, size);
  const lines: string[] = [];
  let line = "";
  for (const token of s.match(TOKEN) ?? []) {
    if (/^\s+$/.test(token)) {
      if (line) line += " ";
      continue;
    }
    for (const part of px(token) > maxW ? [...token] : [token]) {
      if (line.trim() && px(line + part) > maxW) {
        lines.push(line.trimEnd());
        line = part;
      } else {
        line += part;
      }
    }
  }
  if (line.trim()) lines.push(line.trimEnd());
  return lines.length ? lines : [""];
}
