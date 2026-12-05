// The hand-drawn base map: water, rivers, roads, trails and trail
// names, drawn with rough.js in the order and with the parameters of
// the M0 prototype.

import { makeProjection, type Projection } from "./projection";
import type { MapStyle } from "./styles";
import { Pen, attrs, halo } from "./svg";
import { TRAIL_HIGHWAYS, type BBox, type Feature, type LngLat, type Park, type Route } from "./types";

type XY = [number, number];

const DRAWN_ROADS = ["tertiary", "secondary", "unclassified"];
const DRAWN_WATERWAYS = ["river", "stream", "canal"];
const LABEL_TRIES = [0.5, 0.3, 0.7, 0.15, 0.85];

export interface BaseMap {
  /** A `<g>` holding the whole map, clipped to the frame. */
  svg: string;
  proj: Projection;
}

export interface BaseMapOptions {
  /** Points labels should keep away from: step numbers and pins. */
  avoid?: XY[];
  pen?: Pen;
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

/**
 * The box, in map pixels, around the park's numbered trails (every
 * trail if it has no routes): where a view of the park should start.
 */
export function focusBox(park: Park, proj: Projection): [number, number, number, number] | null {
  const onRoute = new Set(park.routes.flatMap((r) => r.wayIds));
  const pick = (f: Feature) => isTrail(f) && (onRoute.size === 0 || onRoute.has(f.id));
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const f of park.features) {
    if (!pick(f) || f.geometry.type !== "LineString") continue;
    for (const c of f.geometry.coordinates) {
      const [x, y] = proj.project(c);
      [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
    }
  }
  return x0 <= x1 ? [x0, y0, x1, y1] : null;
}

function within(coords: LngLat[], [w, s, e, n]: BBox): boolean {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of coords) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return maxX >= w && minX <= e && maxY >= s && minY <= n;
}

function length(pts: XY[]): number {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return total;
}

/** The point `frac` of the way along a polyline. */
export function pointAt(pts: XY[], frac: number): XY {
  let goal = length(pts) * frac;
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (goal <= d) {
      const t = d ? goal / d : 0;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
    goal -= d;
  }
  return pts[pts.length - 1];
}

export function renderBaseMap(park: Park, frame: BBox, style: MapStyle, options: BaseMapOptions = {}): BaseMap {
  const pen = options.pen ?? new Pen();
  const proj = makeProjection(frame);
  const { project, width: W, height: H } = proj;
  const R = style.roughness;
  const visible = park.features.filter((f) => {
    const g = f.geometry;
    if (g.type === "Point") return within([g.coordinates], frame);
    return within(g.type === "Polygon" ? g.coordinates[0] : g.coordinates, frame);
  });
  const lines = (pred: (f: Feature) => boolean) =>
    visible.filter((f) => f.geometry.type === "LineString" && pred(f)) as (Feature & {
      geometry: { type: "LineString"; coordinates: LngLat[] };
    })[];

  const water: string[] = [];
  for (const f of visible) {
    if (f.geometry.type !== "Polygon" || f.properties.natural !== "water") continue;
    const [outer, ...holes] = f.geometry.coordinates;
    water.push(
      pen.polygon(outer.map(project), {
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
        pen.polygon(hole.map(project), {
          fill: style.paper,
          fillStyle: "solid",
          stroke: style.water.stroke,
          strokeWidth: 1.2,
          roughness: 1.2 * R,
        }),
      );
    }
  }

  const rivers = lines((f) => DRAWN_WATERWAYS.includes(f.properties.waterway ?? "")).map((f) =>
    pen.linearPath(f.geometry.coordinates.map(project), {
      stroke: style.river.stroke,
      strokeWidth: f.properties.waterway === "river" ? style.river.riverWidth : style.river.streamWidth,
      roughness: 0.6 * R,
    }),
  );

  const roads = lines((f) => {
    const h = f.properties.highway ?? "";
    return DRAWN_ROADS.includes(h) || (h === "service" && !!f.properties.name);
  }).map((f) =>
    pen.linearPath(f.geometry.coordinates.map(project), {
      stroke: style.road.stroke,
      strokeWidth: style.road.width,
      roughness: 0.6 * R,
    }),
  );

  const onRoute = new Set(park.routes.flatMap((r) => r.wayIds));
  const trails = lines(isTrail).map((f) => {
    const hiking = onRoute.has(f.id);
    return pen.linearPath(f.geometry.coordinates.map(project), {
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
      .map((g) => (g!.coordinates as LngLat[]).map(project));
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
