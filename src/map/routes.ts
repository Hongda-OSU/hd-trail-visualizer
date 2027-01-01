// A park's waymarked routes as the park page lists them: what the map
// calls each one, its own name and how long it is. The park file's own
// footpaths fill in what nobody mapped as a route: a numbered trail
// with no route, a stretch left out of one, and, in a park with no
// routes at all, every named footpath.
import { routeLabel } from "./basemap";
import { haversine } from "./geometry";
import { expandBBox } from "./projection";
import type { BBox, LngLat, Park, Route } from "./types";

/** The ways walkers use; a track or cycleway with a name is more often a road or a bike trail. */
const FOOTPATHS = ["path", "footway", "steps"];
/** A named footpath shorter than this, in metres, is a bridge or a flight of stairs, not a trail. */
const MIN_NAMED_M = 100;
/** A name that says a path is shut, not what it is called. */
const SHUT = /\bclosed\b/i;
/** A name that is a trail's number: "Trail 8", "Trail #12". */
const NUMBERED = /^Trail #?(\d+)$/i;

export interface ParkRoute {
  /** What the map writes on it: "Trail 8" for ref 8, else its ref or its name. */
  label: string;
  /** Its number, "8", when its ref is one or, without a ref, it is named "Trail 8". */
  number: string | null;
  /** Its own name when the label is not already that: "HHC Trail". */
  name: string | null;
  /** Whole metres along its ways, each way counted once. */
  meters: number;
  /** Its ways that are in the park file. */
  wayIds: string[];
}

/** A route's number: its ref when that is one, else the one in a name like "Trail 8". */
function numberOf(r: Route): string | null {
  if (r.ref) return /^\d+$/.test(r.ref) ? r.ref : null;
  return NUMBERED.exec(r.name ?? "")?.[1] ?? null;
}

/**
 * The ways of the park's footpaths by name, but for those a name says
 * are shut. Only ways wholly inside the park's own box count: the file
 * reaches a margin past it, where a neighbouring park's "Bluff Trail"
 * is not this park's.
 */
function namedFootpaths(park: Park): Map<string, string[]> {
  const [w, s, e, n] = park.bbox;
  const byName = new Map<string, string[]>();
  for (const f of park.features) {
    const { name, highway } = f.properties;
    if (f.geometry.type !== "LineString" || !name || !FOOTPATHS.includes(highway ?? "") || SHUT.test(name)) continue;
    if (!f.geometry.coordinates.every(([lon, lat]) => lon >= w && lon <= e && lat >= s && lat <= n)) continue;
    byName.set(name, [...(byName.get(name) ?? []), f.id]);
  }
  return byName;
}

/**
 * The park's routes, and those found among its footpaths, which are
 * listed only when long enough to be trails. A footpath named by a
 * number joins the route with that number, or makes one where there is
 * none; in a park with no routes, each name its footpaths carry is one.
 */
function routesAndFound(park: Park): { route: Route; found: boolean }[] {
  const named = namedFootpaths(park);
  if (park.routes.length === 0) {
    return [...named].map(([name, wayIds]) => ({ route: { ref: null, name, wayIds }, found: true }));
  }
  const numbered = new Map<string, string[]>();
  for (const [name, wayIds] of named) {
    const n = NUMBERED.exec(name)?.[1];
    if (n) numbered.set(n, [...(numbered.get(n) ?? []), ...wayIds]);
  }
  const routes = park.routes.map((r) => {
    const n = numberOf(r);
    const more = n ? numbered.get(n) : undefined;
    if (n) numbered.delete(n);
    return { route: more ? { ...r, wayIds: [...r.wayIds, ...more] } : r, found: false };
  });
  return [...routes, ...[...numbered].map(([ref, wayIds]) => ({ route: { ref, name: null, wayIds }, found: true }))];
}

/**
 * Routes with a label: numbered ones by number, then the rest by label,
 * "Loop 2" before "Loop 10".
 */
export function parkRoutes(park: Park): ParkRoute[] {
  const lines = new Map<string, LngLat[]>();
  for (const f of park.features) if (f.geometry.type === "LineString") lines.set(f.id, f.geometry.coordinates);
  const listed = routesAndFound(park).flatMap(({ route: r, found }) => {
    const label = routeLabel(r);
    if (!label) return [];
    const wayIds = [...new Set(r.wayIds)].filter((id) => lines.has(id));
    let meters = 0;
    for (const id of wayIds) {
      const c = lines.get(id)!;
      for (let i = 1; i < c.length; i++) meters += haversine(c[i - 1], c[i]);
    }
    if (found && meters < MIN_NAMED_M) return [];
    const number = numberOf(r);
    const n = number ? Number(number) : Infinity;
    const route: ParkRoute = {
      label,
      number,
      name: r.name && r.name !== label ? r.name : null,
      meters: Math.round(meters),
      wayIds,
    };
    return [{ n, route }];
  });
  listed.sort((a, b) => a.n - b.n || a.route.label.localeCompare(b.route.label, "en", { numeric: true }));
  return listed.map((x) => x.route);
}

/** The box round `lines`, `marginM` metres wider each way; null when they hold no point. */
export function linesBBox(lines: LngLat[][], marginM: number): BBox | null {
  let box: BBox | null = null;
  for (const [lon, lat] of lines.flat()) {
    box = box
      ? [Math.min(box[0], lon), Math.min(box[1], lat), Math.max(box[2], lon), Math.max(box[3], lat)]
      : [lon, lat, lon, lat];
  }
  return box && expandBBox(box, marginM);
}

/** The box round every route's ways, `marginM` metres wider each way; null when there are none. */
export function routesBBox(park: Park, routes: ParkRoute[], marginM: number): BBox | null {
  const ids = new Set(routes.flatMap((r) => r.wayIds));
  const lines = park.features.flatMap((f) =>
    ids.has(f.id) && f.geometry.type === "LineString" ? [f.geometry.coordinates] : [],
  );
  return linesBBox(lines, marginM);
}
