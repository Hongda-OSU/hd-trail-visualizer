import type { BBox, LngLat } from "./types";

const M_PER_DEG = 111_320;

/**
 * Map scale in pixels per metre. M0 drew its 4 km frame 1080 px tall,
 * and rough.js's wobble is in pixels, so drawing at this scale keeps
 * the M0 look at zoom 1.
 */
export const PX_PER_M = 0.266;

export interface Projection {
  project: (p: LngLat) => [number, number];
  /** Back from pixels to longitude and latitude. */
  invert: (xy: [number, number]) => LngLat;
  width: number;
  height: number;
  pxPerM: number;
}

/**
 * Equirectangular projection with longitude scaled by the cosine of the
 * frame's middle latitude: enough for an area the size of a park.
 */
export function makeProjection([w, s, e, n]: BBox, pxPerM = PX_PER_M): Projection {
  const kx = Math.cos((((s + n) / 2) * Math.PI) / 180);
  const k = M_PER_DEG * pxPerM;
  return {
    project: ([lon, lat]) => [(lon - w) * kx * k, (n - lat) * k],
    invert: ([x, y]) => [w + x / (kx * k), n - y / k],
    width: Math.round((e - w) * kx * k),
    height: Math.round((n - s) * k),
    pxPerM,
  };
}

/** Grows a bbox by `m` metres on every side. */
export function expandBBox([w, s, e, n]: BBox, m: number): BBox {
  const dlat = m / M_PER_DEG;
  const dlon = dlat / Math.cos((((s + n) / 2) * Math.PI) / 180);
  return [w - dlon, s - dlat, e + dlon, n + dlat];
}

/** How far round a park its download reaches, in metres; its map is drawn out to there. */
const PARK_MARGIN_M = 500;

/** The frame a park's map is drawn in: its box and the margin downloaded round it. */
export function parkFrame(bbox: BBox): BBox {
  return expandBBox(bbox, PARK_MARGIN_M);
}

/** The frame `makeProjection` draws `width` × `height` px around `center` at `pxPerM`. */
export function frameAround([lon, lat]: LngLat, width: number, height: number, pxPerM: number): BBox {
  const k = M_PER_DEG * pxPerM;
  const dlat = height / 2 / k;
  const dlon = width / 2 / (Math.cos((lat * Math.PI) / 180) * k);
  return [lon - dlon, lat - dlat, lon + dlon, lat + dlat];
}
