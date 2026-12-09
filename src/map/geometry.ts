// Plane geometry on projected points, in map pixels.

export type XY = [number, number];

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
