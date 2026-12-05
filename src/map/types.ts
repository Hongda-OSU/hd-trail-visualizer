// Park file shapes (PRD §7.1). Kept free of React and Tauri so the
// travel site can import this module as is.

export type LngLat = [number, number];
/** `[west, south, east, north]` in degrees. */
export type BBox = [number, number, number, number];

export type Geometry =
  | { type: "LineString"; coordinates: LngLat[] }
  | { type: "Polygon"; coordinates: LngLat[][] }
  | { type: "Point"; coordinates: LngLat };

export interface FeatureProps {
  name?: string;
  ref?: string;
  highway?: string;
  natural?: string;
  waterway?: string;
  tourism?: string;
  man_made?: string;
  amenity?: string;
  nodeIds?: number[];
}

export interface Feature {
  type: "Feature";
  /** `way/123`, `relation/123` or `node/123`. */
  id: string;
  geometry: Geometry;
  properties: FeatureProps;
}

export interface Route {
  ref: string | null;
  name: string | null;
  wayIds: string[];
}

export interface Park {
  id: string;
  name: string;
  osmId: string;
  bbox: BBox;
  osmBase: string;
  fetchedAt: string;
  features: Feature[];
  routes: Route[];
}

export const TRAIL_HIGHWAYS = ["path", "footway", "track", "bridleway", "steps", "cycleway"];
