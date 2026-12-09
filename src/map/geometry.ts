// Plane geometry on projected points, in map pixels.

export type XY = [number, number];

export function length(pts: XY[]): number {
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
