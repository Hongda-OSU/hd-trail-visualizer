// Plane geometry on projected points, in map pixels.

export type XY = [number, number];

const EARTH_RADIUS_M = 6_371_000;

/** Great-circle distance in metres between two `[lon, lat]` points; Rust's routing uses the same. */
export function haversine([lon1, lat1]: XY, [lon2, lat2]: XY): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

export function length(pts: XY[]): number {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return total;
}

/** The point `frac` of the way along a polyline. */
export function pointAt(pts: XY[], frac: number): XY {
  return along(pts, frac).at;
}

/** The point `frac` of the way along a polyline, and the unit vector of the line there. */
export function along(pts: XY[], frac: number): { at: XY; dir: XY } {
  let goal = length(pts) * frac;
  let dir: XY = [1, 0];
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!d) continue;
    dir = [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
    if (goal <= d) return { at: [a[0] + dir[0] * goal, a[1] + dir[1] * goal], dir };
    goal -= d;
  }
  return { at: pts[pts.length - 1], dir };
}

/** Whether `p` is inside the ring (even–odd rule). */
export function inside(p: XY, ring: XY[]): boolean {
  let yes = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[xi, yi], [xj, yj]] = [ring[i], ring[j]];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) yes = !yes;
  }
  return yes;
}

export function distToSegment(p: XY, a: XY, b: XY): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/**
 * Drops the points that stray no more than `tol` from the line through
 * the points kept around them (Douglas–Peucker). Both ends stay, so a
 * closed ring stays closed.
 */
export function simplify(pts: XY[], tol: number): XY[] {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const todo: [number, number][] = [[0, pts.length - 1]];
  while (todo.length) {
    const [i, j] = todo.pop()!;
    let [far, farD] = [-1, tol];
    for (let k = i + 1; k < j; k++) {
      const d = distToSegment(pts[k], pts[i], pts[j]);
      if (d > farD) [far, farD] = [k, d];
    }
    if (far < 0) continue;
    keep[far] = 1;
    todo.push([i, far], [far, j]);
  }
  return pts.filter((_, k) => keep[k]);
}

/**
 * For each line, whether its network (it, the lines sharing a point with
 * it, the lines sharing a point with those, and so on) is shorter than
 * `min` in all.
 */
export function inSmallNetwork(lines: XY[][], min: number): boolean[] {
  const parent = lines.map((_, i) => i);
  const root = (i: number) => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const owner = new Map<string, number>();
  lines.forEach((pts, i) => {
    for (const p of pts) {
      const key = p.join();
      const j = owner.get(key);
      if (j === undefined) owner.set(key, i);
      else parent[root(i)] = root(j);
    }
  });
  const total = new Map<number, number>();
  lines.forEach((pts, i) => total.set(root(i), (total.get(root(i)) ?? 0) + length(pts)));
  return lines.map((_, i) => total.get(root(i))! < min);
}

/**
 * The part of a ring inside `[left, top, right, bottom]` (Sutherland–
 * Hodgman); empty if none is. A concave ring may come back joined along
 * the box's edge, so the box should reach past whatever is shown.
 */
export function clipRing(ring: XY[], [x0, y0, x1, y1]: [number, number, number, number]): XY[] {
  const edges: [(p: XY) => boolean, (a: XY, b: XY) => XY][] = [
    [(p) => p[0] >= x0, (a, b) => [x0, a[1] + ((b[1] - a[1]) * (x0 - a[0])) / (b[0] - a[0])]],
    [(p) => p[0] <= x1, (a, b) => [x1, a[1] + ((b[1] - a[1]) * (x1 - a[0])) / (b[0] - a[0])]],
    [(p) => p[1] >= y0, (a, b) => [a[0] + ((b[0] - a[0]) * (y0 - a[1])) / (b[1] - a[1]), y0]],
    [(p) => p[1] <= y1, (a, b) => [a[0] + ((b[0] - a[0]) * (y1 - a[1])) / (b[1] - a[1]), y1]],
  ];
  let out = ring;
  for (const [isIn, cut] of edges) {
    const pts = out;
    out = [];
    for (let i = 0; i < pts.length; i++) {
      const [a, b] = [pts[(i + pts.length - 1) % pts.length], pts[i]];
      if (isIn(b)) {
        if (!isIn(a)) out.push(cut(a, b));
        out.push(b);
      } else if (isIn(a)) out.push(cut(a, b));
    }
    if (!out.length) break;
  }
  return out;
}
