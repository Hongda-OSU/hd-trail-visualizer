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

// Trip file shapes (PRD §7.2), as `src-tauri/src/trips.rs` reads and
// writes them.

export type Mode = "walk" | "drive";
/** How a step was made: traced, placed point by point, or imported. */
export type Input = "trace" | "points" | "gpx";

export interface Step {
  mode: Mode;
  input: Input;
  /** What was traced, placed or imported; at least two. */
  points: LngLat[];
  /** The line drawn; for a drive, its two ends. */
  path: LngLat[];
  /** Inclusive index ranges of `path` drawn as free lines. */
  freeRanges?: [number, number][];
  meters: number;
  note?: string;
}

/** A named place marked on the map. */
export interface Pin {
  id: string;
  lngLat: LngLat;
  label: string;
  note: string;
}

/** A photo stuck on the map as a stamp. */
export interface Photo {
  id: string;
  /** Its copy's name in the trip's photo folder. */
  file: string;
  /** The copy's size in pixels. */
  width: number;
  height: number;
  /** Where it was taken. */
  lngLat: LngLat;
  /** Where the stamp was dragged to; none leaves placing it to the map. */
  stampAt?: LngLat;
  /** A few words written on the stamp. */
  caption?: string;
}

export interface Trip {
  id: string;
  parkId: string;
  parkName: string;
  /** `YYYY-MM-DD`. */
  date: string;
  title: string;
  steps: Step[];
  pins: Pin[];
  /** None means no photos. */
  photos?: Photo[];
  /** The export style; none means crayon. */
  style?: "crayon" | "ink" | "pencil" | "marker";
  createdAt: string;
  updatedAt: string;
}
