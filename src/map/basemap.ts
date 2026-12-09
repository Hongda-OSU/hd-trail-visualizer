// The hand-drawn base map: water, rivers, roads, trails and trail
// names, drawn with rough.js in the order and with the parameters of
// the M0 prototype.

import { inSmallNetwork, length, pointAt, simplify, type XY } from "./geometry";
import { PX_PER_M, makeProjection, type Projection } from "./projection";
import type { MapStyle } from "./styles";
import { Pen, attrs, halo } from "./svg";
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
const LABEL_TRIES = [0.5, 0.3, 0.7, 0.15, 0.85];

type Line = Feature & { geometry: { type: "LineString"; coordinates: LngLat[] } };

export interface BaseMap {
  /** A `<g>` holding the whole map, clipped to the frame. */
  svg: string;
  proj: Projection;
}

export interface BaseMapOptions {
  /** Points labels should keep away from, in this map's pixels: step numbers and pins. */
  avoid?: XY[];
  pen?: Pen;
  /**
   * Scale relative to `PX_PER_M`; 2 draws the park twice as wide. Line
   * widths, wobble and text keep their size in pixels, so the app can
   * redraw at the zoom on screen and they keep their size there too.
   * Default 1, the scale exports use.
   */
  zoom?: number;
}

export function routeLabel(r: Route): string | null {
  if (r.ref) return /^\d+$/.test(r.ref) ? `Trail ${r.ref}` : r.ref;
  return r.name;
}

/** What to call a trail on hover: its routes' labels, else its own name. */
export function trailName(park: Park, id: string): string | null {
  const labels = park.routes.filter((r) => r.wayIds.includes(id)).map(routeLabel);
  const named = labels.filter((l): l is string => !!l);
  if (named.length) return [...new Set(named)].join(" · ");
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

export function renderBaseMap(park: Park, frame: BBox, style: MapStyle, options: BaseMapOptions = {}): BaseMap {
  const pen = options.pen ?? new Pen();
  const zoom = options.zoom ?? 1;
  const proj = makeProjection(frame, PX_PER_M * zoom);
  const { project, width: W, height: H } = proj;
  const path = (coords: LngLat[]): XY[] => {
    const pts = coords.map(project);
    return zoom < 1 ? simplify(pts, SIMPLIFY_PX) : pts;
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
  if (zoom < 1) {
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

  const water: string[] = [];
  for (const f of visible) {
    if (f.geometry.type !== "Polygon" || f.properties.natural !== "water") continue;
    const [outer, ...holes] = f.geometry.coordinates;
    if (zoom < 1 && smallerThan(outer.map(project), MIN_WATER_PX)) continue;
    water.push(
      pen.polygon(path(outer), {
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
      water.push(
        pen.polygon(path(hole), {
          fill: style.paper,
          fillStyle: "solid",
          stroke: style.water.stroke,
          strokeWidth: 1.2,
          roughness: 1.2 * R,
        }),
      );
    }
  }

  const waterways = zoom > 1 ? [...WATERWAYS, ...MINOR_WATERWAYS] : WATERWAYS;
  const rivers = lines((f) => waterways.includes(f.properties.waterway ?? "")).map((f) =>
    pen.linearPath(path(f.geometry.coordinates), {
      stroke: style.river.stroke,
      strokeWidth: f.properties.waterway === "river" ? style.river.riverWidth : style.river.streamWidth,
      roughness: 0.6 * R,
    }),
  );

  const minorRoads = zoom > 1 ? lines((f) => MINOR_ROADS.includes(f.properties.highway ?? "") && !isMainRoad(f)) : [];
  const roads = [...minorRoads, ...lines(isMainRoad)].map((f) =>
    pen.linearPath(path(f.geometry.coordinates), {
      stroke: style.road.stroke,
      strokeWidth: isMainRoad(f) ? style.road.width : style.road.width / 2,
      roughness: 0.6 * R,
    }),
  );

  const trails = lines(isTrail).map((f) => {
    const hiking = onRoute.has(f.id);
    return pen.linearPath(path(f.geometry.coordinates), {
      stroke: hiking ? style.trail.hiking : style.trail.stroke,
      strokeWidth: hiking ? 1.8 : 1.1,
      roughness: 0.7 * R,
    });
  });

  // Each trail's name once, on its longest piece, away from other labels.
  const byId = new Map(visible.map((f) => [f.id, f]));
  const busy: XY[] = [...(options.avoid ?? [])];
  const labels: string[] = [];
  for (const r of park.routes) {
    const label = routeLabel(r);
    const pieces = r.wayIds
      .map((id) => byId.get(id)?.geometry)
      .filter((g) => g?.type === "LineString")
      .map((g) => path(g!.coordinates as LngLat[]));
    if (!label || !pieces.length) continue;
    const longest = pieces.reduce((a, b) => (length(b) > length(a) ? b : a));
    for (const frac of LABEL_TRIES) {
      const [px, py] = pointAt(longest, frac);
      const [lx, ly] = [px + 8, py - 8];
      if (lx < 10 || lx > W - 80 || ly < 24 || ly > H - 60) continue;
      if (busy.some(([bx, by]) => Math.hypot(bx - lx - 30, by - ly + 6) < 75)) continue;
      labels.push(halo(style, lx, ly, label, { size: 21, fill: style.muted }));
      busy.push([lx + 30, ly - 6]);
      break;
    }
  }

  const svg =
    `<g class="basemap">` +
    `<defs><clipPath id="map-clip"><rect${attrs({ x: 0, y: 0, width: W, height: H })}/></clipPath></defs>` +
    `<rect${attrs({ x: 0, y: 0, width: W, height: H, fill: style.paper })}/>` +
    `<g clip-path="url(#map-clip)">` +
    `<g data-layer="water">${water.join("")}</g>` +
    `<g data-layer="rivers">${rivers.join("")}</g>` +
    `<g data-layer="roads">${roads.join("")}</g>` +
    `<g data-layer="trails">${trails.join("")}</g>` +
    `<g data-layer="labels">${labels.join("")}</g>` +
    `</g></g>`;
  return { svg, proj };
}
