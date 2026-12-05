// Finds the trail nearest a point on the map, for the hover label.

import { isTrail } from "./basemap";
import type { Projection } from "./projection";
import type { Park } from "./types";

type XY = [number, number];

interface Segment {
  id: string;
  a: XY;
  b: XY;
}

const CELL = 64;

function distToSegment(p: XY, a: XY, b: XY): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** A grid of trail segments in map pixels; `nearest` looks only at nearby cells. */
export class TrailIndex {
  private cells = new Map<string, Segment[]>();

  constructor(park: Park, proj: Projection) {
    for (const f of park.features) {
      if (!isTrail(f) || f.geometry.type !== "LineString") continue;
      const pts = f.geometry.coordinates.map(proj.project);
      for (let i = 1; i < pts.length; i++) {
        const seg = { id: f.id, a: pts[i - 1], b: pts[i] };
        const [x0, x1] = [Math.min(seg.a[0], seg.b[0]), Math.max(seg.a[0], seg.b[0])];
        const [y0, y1] = [Math.min(seg.a[1], seg.b[1]), Math.max(seg.a[1], seg.b[1])];
        for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
          for (let cy = Math.floor(y0 / CELL); cy <= Math.floor(y1 / CELL); cy++) {
            const key = `${cx},${cy}`;
            const list = this.cells.get(key);
            if (list) list.push(seg);
            else this.cells.set(key, [seg]);
          }
        }
      }
    }
  }

  /** The id of the closest trail within `max` map pixels, if any. */
  nearest(p: XY, max: number): string | null {
    let best: string | null = null;
    let bestD = max;
    const r = Math.ceil(max / CELL);
    const [cx, cy] = [Math.floor(p[0] / CELL), Math.floor(p[1] / CELL)];
    for (let x = cx - r; x <= cx + r; x++) {
      for (let y = cy - r; y <= cy + r; y++) {
        for (const s of this.cells.get(`${x},${y}`) ?? []) {
          const d = distToSegment(p, s.a, s.b);
          if (d <= bestD) [best, bestD] = [s.id, d];
        }
      }
    }
    return best;
  }
}
