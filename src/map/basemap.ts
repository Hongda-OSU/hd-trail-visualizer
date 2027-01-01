// The hand-drawn base map: water, rivers, roads, trails and trail
// names, drawn with rough.js in the order and with the parameters of
// the M0 prototype; with a trip, its steps and pins over it.

import { clipRing, inSmallNetwork, length, pointAt, simplify, type XY } from "./geometry";
import { PX_PER_M, makeProjection, type Projection } from "./projection";
import type { Stamp, StampOptions } from "./stamps";
import type { MapStyle } from "./styles";
import { placeLabels, type Label, type Spot } from "./labels";
import { ASCENT, DESCENT, Pen, attrs, textWidth, type Box } from "./svg";
import { renderTrip, walkedSegments, type TripDrawing } from "./trip";
import { TRAIL_HIGHWAYS, type BBox, type Feature, type LngLat, type Park, type Route } from "./types";

// What a zoom draws. Zoom 1 draws what M0 drew; zoomed out, things too
// small to see are left out; zoomed in, minor roads and ditches join.
const MAIN_ROADS = ["tertiary", "secondary", "unclassified"];
/** Zoomed in only, half as wide: campground loops, parking aisles, town streets. */
const MINOR_ROADS = ["service", "residential"];
const WATERWAYS = ["river", "stream", "canal"];
/** Zoomed in only. */
const MINOR_WATERWAYS = ["ditch", "drain"];
/** Zoomed out, lakes smaller than this across are left out. */
const MIN_WATER_PX = 5;
/**
 * Zoomed out, streams, trails off the park's routes and named service
 * roads are left out where they and the lines they touch, of the same
 * kind, add up to less than this: a spur, a sidewalk, a short creek.
 */
const MIN_NETWORK_PX = 40;
/** Zoomed out, nodes this close to the line through their neighbours only add bulk. */
const SIMPLIFY_PX = 1;
/** Where along a line its name may go, best first. */
const LABEL_TRIES = [0.5, 0.3, 0.7, 0.15, 0.85];
/** How far a line's name sits from the line. */
const LABEL_OFFSET = 8;
/** Zoomed out, lakes smaller than this across go unnamed. */
const MIN_NAMED_LAKE_PX = 12;
/** How far past the frame water is still drawn, so its cut edge never shows. */
const CLIP_PAD = 40;
const ROUTE_SIZE = 17;
const LAKE_SIZE = 16;
const TRAIL_SIZE = 14;

type Line = Feature & { geometry: { type: "LineString"; coordinates: LngLat[] } };

export interface BaseMap {
  /** A `<g>` holding the whole map, clipped to the frame. */
  svg: string;
  proj: Projection;
  /** Where each of the trip's photos has its stamp, in their order. */
  stamps: Stamp[];
}

export interface BaseMapOptions {
  /** A trip to draw over the map; the trails it walks are named first. */
  trip?: TripDrawing;
  pen?: Pen;
  /**
   * Scale relative to `PX_PER_M`; 2 draws the park twice as wide. Line
   * widths, wobble and text keep their size in pixels, so the app can
   * redraw at the zoom on screen and they keep their size there too.
   * Default 1, the scale exports use.
   */
  zoom?: number;
  /**
   * The zoom that decides what is drawn, for a caller that shows the
   * map smaller than it is drawn: what would be too small to see there
   * is left out all the same. Default `zoom`.
   */
  detail?: number;
  /**
   * How much bigger than usual names are drawn: trails, lakes, pins and
   * their notes. The app shows the map smaller or bigger than drawn and
   * sets this so names show at one size at any zoom. Default 1.
   */
  nameScale?: number;
  /**
   * The same for a trip's step numbers, which the app shows smaller
   * than an export prints them. Default 1.
   */
  numberScale?: number;
  /** Where names, step numbers and stamps must not go: an export's scale bar, say. */
  avoid?: Box[];
  /** How the trip's photos are drawn: their size and their pictures. */
  stamps?: StampOptions;
  /** The picture the style's `ground` asks for; without it the map is on its paper. */
  ground?: GroundPicture;
}

/** A picture of the ground and the box it covers. */
export interface GroundPicture {
  href: string;
  bbox: BBox;
  /** The caller lays the picture under the map itself, with `groundMarkup`, so redrawing the lines leaves it be. */
  laid?: boolean;
}

/**
 * The ground a style with a `ground` draws in place of its paper: its
 * colour, the picture, a wash over it. In `proj`'s pixels, which a
 * caller that lays it under a map drawn at another zoom chooses.
 */
export function groundMarkup(style: MapStyle, proj: Projection, picture: GroundPicture): string {
  const g = style.ground;
  if (!g) return "";
  const [x0, y0] = proj.project([picture.bbox[0], picture.bbox[3]]);
  const [x1, y1] = proj.project([picture.bbox[2], picture.bbox[1]]);
  const whole = { x: 0, y: 0, width: proj.width, height: proj.height };
  return (
    `<rect${attrs({ ...whole, fill: g.under })}/>` +
    `<image${attrs({
      href: picture.href,
      x: x0,
      y: y0,
      width: x1 - x0,
      height: y1 - y0,
      preserveAspectRatio: "none",
      opacity: g.opacity < 1 ? g.opacity : undefined,
      style: g.multiply ? "mix-blend-mode:multiply" : undefined,
    })}/>` +
    (g.veil ? `<rect${attrs({ ...whole, fill: g.veil.fill, opacity: g.veil.opacity })}/>` : "")
  );
}

export function routeLabel(r: Route): string | null {
  if (r.ref) return /^\d+$/.test(r.ref) ? `Trail ${r.ref}` : r.ref;
  return r.name;
}

/** A route's label and, where it has another name of its own, that too: "Trail 8 · HHC Trail". */
function routeTitle(r: Route): string | null {
  const label = routeLabel(r);
  return label && r.name && r.name !== label ? `${label} · ${r.name}` : label;
}

/**
 * What to call a trail on hover: its routes, one to a line, each by the
 * label the map writes and its name, so it can be found in a list of
 * names; else the trail's own name.
 */
export function trailName(park: Park, id: string): string | null {
  const titles = park.routes.filter((r) => r.wayIds.includes(id)).map(routeTitle);
  const named = titles.filter((t): t is string => !!t);
  if (named.length) return [...new Set(named)].join("\n");
  return park.features.find((f) => f.id === id)?.properties.name ?? null;
}

export function isTrail(f: Feature): boolean {
  return f.geometry.type === "LineString" && TRAIL_HIGHWAYS.includes(f.properties.highway ?? "");
}

function isMainRoad(f: Feature): boolean {
  const h = f.properties.highway ?? "";
  return MAIN_ROADS.includes(h) || (h === "service" && !!f.properties.name);
}

function bounds(pts: [number, number][]): [number, number, number, number] {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return [minX, minY, maxX, maxY];
}

function within(coords: LngLat[], [w, s, e, n]: BBox): boolean {
  const [minX, minY, maxX, maxY] = bounds(coords);
  return maxX >= w && minX <= e && maxY >= s && minY <= n;
}

function smallerThan(pts: XY[], px: number): boolean {
  const [minX, minY, maxX, maxY] = bounds(pts);
  return maxX - minX < px && maxY - minY < px;
}

function total(pieces: XY[][]): number {
  return pieces.reduce((sum, p) => sum + length(p), 0);
}

/** The area of a ring's bounding box. */
function area(ring: XY[]): number {
  const [minX, minY, maxX, maxY] = bounds(ring);
  return (maxX - minX) * (maxY - minY);
}

/** Beside a line's two longest pieces, `offset` from it, above then below, right then left. */
function lineSpots(pieces: XY[][], size: number, offset: number): Spot[] {
  const longest = [...pieces].sort((a, b) => length(b) - length(a)).slice(0, 2);
  const [up, down] = [-offset, offset + ASCENT * size];
  return longest.flatMap((pts) =>
    LABEL_TRIES.flatMap((frac) => {
      const [x, y] = pointAt(pts, frac);
      return [
        { x: x + offset, y: y + up },
        { x: x - offset, y: y + up, anchor: "end" as const },
        { x: x + offset, y: y + down },
        { x: x - offset, y: y + down, anchor: "end" as const },
      ];
    }),
  );
}

/** On a lake if the name fits across it, else just below or above, `offset` from it. */
function lakeSpots(style: MapStyle, name: string, ring: XY[], size: number, offset: number): Spot[] {
  const [minX, minY, maxX, maxY] = bounds(ring);
  const [x, y] = [(minX + maxX) / 2, (minY + maxY) / 2];
  const anchor = "middle" as const;
  const around = [
    { x, y: maxY + offset + ASCENT * size, anchor },
    { x, y: minY - offset - DESCENT * size, anchor },
  ];
  const fits = maxX - minX >= textWidth(style, name) * size;
  return fits ? [{ x, y: y + ((ASCENT - DESCENT) / 2) * size, anchor }, ...around] : around;
}

/**
 * The names of the trails walked, longest walked first: a trail's routes
 * (Trail 8), else its own name. Each comes with the parts walked.
 */
function walkedNames(park: Park, trails: Line[], walked: Set<string>, project: (p: LngLat) => XY): [string, XY[][]][] {
  const byName = new Map<string, XY[][]>();
  for (const f of trails) {
    const coords = f.geometry.coordinates;
    const pieces: XY[][] = [];
    let run: LngLat[] = [];
    const flush = () => {
      if (run.length > 1) pieces.push(run.map(project));
      run = [];
    };
    for (let i = 1; i < coords.length; i++) {
      if (walked.has(`${coords[i - 1].join()};${coords[i].join()}`)) {
        if (!run.length) run.push(coords[i - 1]);
        run.push(coords[i]);
      } else flush();
    }
    flush();
    if (!pieces.length) continue;
    const routes = park.routes.filter((r) => r.wayIds.includes(f.id)).map(routeLabel);
    const names = routes.filter((n): n is string => !!n);
    if (!names.length && f.properties.name) names.push(f.properties.name);
    for (const name of names) byName.set(name, [...(byName.get(name) ?? []), ...pieces]);
  }
  return [...byName].sort((a, b) => total(b[1]) - total(a[1]));
}

export function renderBaseMap(park: Park, frame: BBox, style: MapStyle, options: BaseMapOptions = {}): BaseMap {
  const pen = options.pen ?? new Pen();
  const zoom = options.zoom ?? 1;
  const detail = options.detail ?? zoom;
  const nameScale = options.nameScale ?? 1;
  const [routeSize, lakeSize, trailSize] = [ROUTE_SIZE, LAKE_SIZE, TRAIL_SIZE].map((n) => n * nameScale);
  const offset = LABEL_OFFSET * nameScale;
  const proj = makeProjection(frame, PX_PER_M * zoom);
  const { project, width: W, height: H } = proj;
  const path = (coords: LngLat[]): XY[] => {
    const pts = coords.map(project);
    return detail < 1 ? simplify(pts, SIMPLIFY_PX) : pts;
  };
  const R = style.roughness;
  const visible = park.features.filter((f) => {
    const g = f.geometry;
    if (g.type === "Point") return within([g.coordinates], frame);
    return within(g.type === "Polygon" ? g.coordinates[0] : g.coordinates, frame);
  });
  const visibleLines = visible.filter((f): f is Line => f.geometry.type === "LineString");
  const onRoute = new Set(park.routes.flatMap((r) => r.wayIds));
  const small = new Set<string>();
  if (detail < 1) {
    const kinds = [
      (f: Feature) => f.properties.waterway === "stream",
      (f: Feature) => isTrail(f) && !onRoute.has(f.id),
      (f: Feature) => f.properties.highway === "service" && !!f.properties.name,
    ];
    for (const kind of kinds) {
      const ls = visibleLines.filter(kind);
      const flags = inSmallNetwork(
        ls.map((f) => f.geometry.coordinates.map(project)),
        MIN_NETWORK_PX,
      );
      ls.forEach((f, i) => flags[i] && small.add(f.id));
    }
  }
  const lines = (pred: (f: Feature) => boolean) => visibleLines.filter((f) => !small.has(f.id) && pred(f));

  // Water is drawn only a little past the frame: a lake reaching far
  // beyond it, such as Lake Michigan beside a city park, would otherwise
  // be drawn and hatched whole, hundreds of kilometres of it.
  const clipBox: Box = [-CLIP_PAD, -CLIP_PAD, W + CLIP_PAD, H + CLIP_PAD];
  const water: string[] = [];
  const waterRings: { name?: string; ring: XY[] }[] = [];
  const lakes: { name: string; ring: XY[] }[] = [];
  for (const f of visible) {
    if (f.geometry.type !== "Polygon" || f.properties.natural !== "water") continue;
    const [outer, ...holes] = f.geometry.coordinates;
    if (detail < 1 && smallerThan(outer.map(project), MIN_WATER_PX)) continue;
    const ring = path(outer);
    waterRings.push({ name: f.properties.name, ring });
    if (f.properties.name) lakes.push({ name: f.properties.name, ring });
    const shown = clipRing(ring, clipBox);
    if (shown.length < 3) continue;
    water.push(
      pen.polygon(shown, {
        fill: style.water.fill,
        fillStyle: style.water.fillStyle,
        hachureGap: style.water.gap,
        fillWeight: style.water.fillWeight,
        stroke: style.water.stroke,
        strokeWidth: 1.6,
        roughness: 1.2 * R,
      }),
    );
    for (const hole of holes) {
      const shownHole = clipRing(path(hole), clipBox);
      if (shownHole.length < 3) continue;
      water.push(
        pen.polygon(shownHole, {
          fill: style.paper,
          fillStyle: "solid",
          stroke: style.water.stroke,
          strokeWidth: 1.2,
          roughness: 1.2 * R,
        }),
      );
    }
  }

  const waterways = detail > 1 ? [...WATERWAYS, ...MINOR_WATERWAYS] : WATERWAYS;
  const rivers = lines((f) => waterways.includes(f.properties.waterway ?? "")).map((f) =>
    pen.linearPath(path(f.geometry.coordinates), {
      stroke: style.river.stroke,
      strokeWidth: f.properties.waterway === "river" ? style.river.riverWidth : style.river.streamWidth,
      roughness: 0.6 * R,
    }),
  );

  const minorRoads = detail > 1 ? lines((f) => MINOR_ROADS.includes(f.properties.highway ?? "") && !isMainRoad(f)) : [];
  const roadLines = [...minorRoads, ...lines(isMainRoad)].map((f) => {
    const scale = isMainRoad(f) ? 1 : 0.5;
    const d = pen.linearDrawable(path(f.geometry.coordinates), {
      stroke: style.road.stroke,
      strokeWidth: style.road.width * scale,
      roughness: 0.6 * R,
    });
    return { d, scale };
  });
  // Every road's edges before any road's middle, so crossings join up.
  const inner = style.road.inner;
  const roads = [
    ...roadLines.map((r) => pen.svg(r.d)),
    ...(inner
      ? roadLines.map((r) => pen.svg(r.d, { stroke: inner.stroke, "stroke-width": inner.width * r.scale }))
      : []),
  ];

  const trailLines = lines(isTrail);
  const trails = trailLines.map((f) => {
    const hiking = onRoute.has(f.id);
    return pen.linearPath(path(f.geometry.coordinates), {
      stroke: hiking ? style.trail.hiking : style.trail.stroke,
      strokeWidth: hiking ? 1.8 : 1.1,
      roughness: 0.7 * R,
    });
  });

  const trip =
    options.trip &&
    renderTrip(
      options.trip,
      proj,
      style,
      pen,
      waterRings,
      options.avoid,
      nameScale,
      options.numberScale,
      options.stamps,
    );

  // Names, most important first, each once: the trip's pins, the trails
  // it walks, the park's routes, then lakes, within each the biggest
  // first. Other trails are named only where the trip walks them or the
  // park has no routes, as their names are all it has. Zoomed out, small
  // lakes go unnamed.
  const byId = new Map(visible.map((f) => [f.id, f]));
  const named = new Set<string>();
  const routeNames = park.routes
    .map((r) => ({
      text: routeLabel(r),
      pieces: r.wayIds
        .map((id) => byId.get(id)?.geometry)
        .filter((g) => g?.type === "LineString")
        .map((g) => path(g!.coordinates as LngLat[])),
    }))
    .filter((r): r is { text: string; pieces: XY[][] } => !!r.text && r.pieces.length > 0)
    .sort((a, b) => total(b.pieces) - total(a.pieces));
  const trailNames = new Map<string, XY[][]>();
  for (const f of trailLines) {
    const name = f.properties.name;
    if (!name || onRoute.has(f.id)) continue;
    trailNames.set(name, [...(trailNames.get(name) ?? []), path(f.geometry.coordinates)]);
  }
  const labels: Label[] = [];
  const add = (text: string, size: number, fill: string, spots: Spot[]) => {
    if (named.has(text)) return;
    named.add(text);
    labels.push({ text, size, fill, spots });
  };
  for (const pin of trip?.labels ?? []) {
    named.add(pin.text);
    labels.push(pin);
  }
  if (options.trip) {
    // Beside the part walked, else anywhere along the trail.
    const everywhere = new Map([...routeNames.map((r) => [r.text, r.pieces] as const), ...trailNames]);
    for (const [text, pieces] of walkedNames(park, trailLines, walkedSegments(options.trip), project)) {
      const spots = [
        ...lineSpots(pieces, routeSize, offset),
        ...lineSpots(everywhere.get(text) ?? [], routeSize, offset),
      ];
      add(text, routeSize, style.muted, spots);
    }
  }
  for (const r of routeNames) add(r.text, routeSize, style.muted, lineSpots(r.pieces, routeSize, offset));
  for (const lake of lakes.sort((a, b) => area(b.ring) - area(a.ring))) {
    if (detail < 1 && smallerThan(lake.ring, MIN_NAMED_LAKE_PX)) continue;
    add(lake.name, lakeSize, style.water.label, lakeSpots(style, lake.name, lake.ring, lakeSize, offset / 2));
  }
  const trailsByLength = routeNames.length ? [] : [...trailNames].sort((a, b) => total(b[1]) - total(a[1]));
  for (const [name, pieces] of trailsByLength) {
    // Only where the trail is at least as long on screen as its name.
    const room = Math.max(...pieces.map(length));
    if (room >= textWidth(style, name) * trailSize) {
      add(name, trailSize, style.muted, lineSpots(pieces, trailSize, offset));
    }
  }
  const avoid = [...(trip?.avoid ?? []), ...(options.avoid ?? [])];
  const placed = placeLabels(style, labels, W, H, avoid, trip?.keepOff, nameScale);

  // On a picture of the ground, lakes and roads may let it show through.
  const onGround = options.ground ? style.ground : undefined;
  const paper = onGround ? "" : `<rect${attrs({ x: 0, y: 0, width: W, height: H, fill: style.paper })}/>`;
  const picture = options.ground && !options.ground.laid ? groundMarkup(style, proj, options.ground) : "";
  const svg =
    `<g class="basemap">` +
    `<defs><clipPath id="map-clip"><rect${attrs({ x: 0, y: 0, width: W, height: H })}/></clipPath></defs>` +
    paper +
    `<g clip-path="url(#map-clip)">` +
    picture +
    `<g${attrs({ "data-layer": "water", opacity: onGround?.waterOpacity })}>${water.join("")}</g>` +
    `<g data-layer="rivers">${rivers.join("")}</g>` +
    `<g${attrs({ "data-layer": "roads", opacity: onGround?.roadOpacity })}>${roads.join("")}</g>` +
    `<g data-layer="trails">${trails.join("")}</g>` +
    (trip ? `<g data-layer="trip">${trip.lines}</g>` : "") +
    `<g data-layer="labels">${placed.join("")}</g>` +
    (trip ? `<g data-layer="marks">${trip.marks}</g>` : "") +
    (trip?.stamps ? `<g data-layer="stamps">${trip.stamps}</g>` : "") +
    `</g></g>`;
  return { svg, proj, stamps: trip?.placed ?? [] };
}
