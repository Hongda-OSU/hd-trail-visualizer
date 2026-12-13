// A park's waymarked routes as the park page lists them: what the map
// calls each one, its own name and how long it is.
import { routeLabel } from "./basemap";
import { haversine } from "./geometry";
import { expandBBox } from "./projection";
import type { BBox, LngLat, Park } from "./types";

export interface ParkRoute {
  /** What the map writes on it: "Trail 8" for ref 8, else its ref or its name. */
  label: string;
  /** Its number, "8", when its ref is one. */
  number: string | null;
  /** Its own name when the label is not already that: "HHC Trail". */
  name: string | null;
  /** Whole metres along its ways, each way counted once. */
  meters: number;
  /** Its ways that are in the park file. */
  wayIds: string[];
}

/** Routes with a label: numbered ones by number, then the rest by label. */
export function parkRoutes(park: Park): ParkRoute[] {
  const lines = new Map<string, LngLat[]>();
  for (const f of park.features) if (f.geometry.type === "LineString") lines.set(f.id, f.geometry.coordinates);
  const listed = park.routes.flatMap((r) => {
    const label = routeLabel(r);
    if (!label) return [];
    const wayIds = [...new Set(r.wayIds)].filter((id) => lines.has(id));
    let meters = 0;
    for (const id of wayIds) {
      const c = lines.get(id)!;
      for (let i = 1; i < c.length; i++) meters += haversine(c[i - 1], c[i]);
    }
    const number = r.ref && /^\d+$/.test(r.ref) ? r.ref : null;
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
  listed.sort((a, b) => a.n - b.n || a.route.label.localeCompare(b.route.label));
  return listed.map((x) => x.route);
}

/** The box round every route's ways, `marginM` metres wider each way; null when there are none. */
export function routesBBox(park: Park, routes: ParkRoute[], marginM: number): BBox | null {
  const ids = new Set(routes.flatMap((r) => r.wayIds));
  let box: BBox | null = null;
  for (const f of park.features) {
    if (!ids.has(f.id) || f.geometry.type !== "LineString") continue;
    for (const [lon, lat] of f.geometry.coordinates) {
      box = box
        ? [Math.min(box[0], lon), Math.min(box[1], lat), Math.max(box[2], lon), Math.max(box[3], lat)]
        : [lon, lat, lon, lat];
    }
  }
  return box && expandBBox(box, marginM);
}
