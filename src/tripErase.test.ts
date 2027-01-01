import { describe, expect, it } from "vitest";
import { haversine } from "./map/geometry";
import type { Input, LngLat } from "./map/types";
import { needsRoute, type EditStep, type Routed } from "./tripEdit";
import { canErase, eraseLine, erasePoints, planErase } from "./tripErase";

const ORIGIN: LngLat = [-86.25, 39.16];
const M_PER_DEG = (6_371_000 * Math.PI) / 180;
const round7 = (x: number) => Math.round(x * 1e7) / 1e7;

/** The point `x` metres east and `y` metres north of `ORIGIN`. */
function at(x: number, y: number): LngLat {
  const kx = M_PER_DEG * Math.cos((ORIGIN[1] * Math.PI) / 180);
  return [round7(ORIGIN[0] + x / kx), round7(ORIGIN[1] + y / M_PER_DEG)];
}

const lengthOf = (line: LngLat[]) => line.slice(1).reduce((m, p, i) => m + haversine(line[i], p), 0);

/** A routed walk with key 1 along `path`. */
function walk(input: Input, points: LngLat[], path: LngLat[], more: Partial<EditStep> = {}): EditStep {
  const step: EditStep = { mode: "walk", input, points, path, meters: Math.round(lengthOf(path)), key: 1, snapM: 20 };
  step.routedFor = points;
  if (input !== "points") step.strokes = [{ drawn: points, snapM: 20, upTo: points }];
  return { ...step, ...more };
}

/** 0 to 1000 m east, a point every 100 m. */
const EAST = Array.from({ length: 11 }, (_, i) => at(i * 100, 0));

/** Each point of `line` as metres east and north of `ORIGIN`, to the metre. */
function xy(line: LngLat[]): [number, number][] {
  const kx = M_PER_DEG * Math.cos((ORIGIN[1] * Math.PI) / 180);
  return line.map(([lon, lat]) => [Math.round((lon - ORIGIN[0]) * kx), Math.round((lat - ORIGIN[1]) * M_PER_DEG)]);
}

const routed = (path: LngLat[], freeRanges: [number, number][] = []): Routed => ({
  path,
  meters: Math.round(lengthOf(path)),
  freeRanges,
});

/** The eraser's reach in these tests; not a whole number, so the line's ends at it are clear of rounding. */
const R = 10.5;

/** Rubs `track` out of `s`, joining with `join` for every join asked. */
function rub(s: EditStep, track: LngLat[], join: (a: LngLat, b: LngLat) => Routed | null): EditStep {
  const plan = planErase(s, track, R);
  if (!plan) return s;
  return eraseLine(
    [s],
    s.key,
    s.path,
    plan,
    plan.joins.map(([a, b]) => join(a, b)),
  )[0];
}

describe("planErase", () => {
  it("finds the stretch of line within the eraser's reach", () => {
    const plan = planErase(walk("trace", EAST, EAST), [at(500, -20), at(500, 20)], R)!;
    expect(plan.cuts).toHaveLength(1);
    expect(Math.abs(plan.cuts[0][0] - 490)).toBeLessThan(1);
    expect(Math.abs(plan.cuts[0][1] - 510)).toBeLessThan(1);
    expect(xy(plan.joins[0])).toEqual([
      [490, 0],
      [510, 0],
    ]);
  });

  it("touches nothing out of reach, and leaves a line rubbed out whole as it is", () => {
    const s = walk("trace", EAST, EAST);
    expect(planErase(s, [at(500, 30)], R)).toBeNull();
    expect(planErase(s, [at(0, 0), at(1000, 0)], R)).toBeNull();
  });

  it("needs no join where the rubbing reaches an end of the line", () => {
    const plan = planErase(walk("trace", EAST, EAST), [at(1000, 0)], R)!;
    expect(plan.joins).toEqual([]);
    expect(plan.cuts).toHaveLength(1);
  });
});

describe("eraseLine", () => {
  it("joins the ends along trails", () => {
    const s = walk("trace", EAST, EAST);
    const out = rub(s, [at(500, -20), at(500, 20)], (a, b) => routed([a, at(490, 30), at(510, 30), b]));
    expect(xy(out.path)).toEqual([
      [0, 0],
      [100, 0],
      [200, 0],
      [300, 0],
      [400, 0],
      [490, 0],
      [490, 30],
      [510, 30],
      [510, 0],
      [600, 0],
      [700, 0],
      [800, 0],
      [900, 0],
      [1000, 0],
    ]);
    expect(out.meters).toBe(Math.round(lengthOf(out.path)));
    expect(Math.abs(out.meters - 1060)).toBeLessThan(2);
    expect(out.freeRanges).toBeUndefined();
    // The walk keeps what was drawn, and does not wait for a route.
    expect(out.points).toBe(s.points);
    expect(needsRoute(out)).toBe(false);
  });

  it("drops what is left of a side path rubbed out short of where it leaves the line", () => {
    const spur = [at(0, 0), at(500, 0), at(500, 60), at(500, 0), at(1000, 0)];
    const out = rub(walk("trace", spur, spur), [at(500, 50)], (a, b) => routed([a, b]));
    expect(xy(out.path)).toEqual([
      [0, 0],
      [500, 0],
      [1000, 0],
    ]);
    expect(out.meters).toBe(1000);
  });

  it("keeps what is left of a long side path, which then turns round sooner", () => {
    const spur = [at(0, 0), at(500, 0), at(500, 500), at(500, 0), at(1000, 0)];
    const out = rub(walk("trace", spur, spur), [at(500, 500)], (a, b) => routed([a, b]));
    const line = xy(out.path);
    expect(line).toHaveLength(5);
    expect(line[2][0]).toBe(500);
    expect(line[2][1]).toBeGreaterThan(485);
    expect(line[2][1]).toBeLessThan(495);
    expect(out.meters).toBeGreaterThan(1970);
  });

  it("only turns a walk that is all out and back round sooner", () => {
    // Back to where it started, and back to 6 m short of there.
    for (const back of [0, 6]) {
      const line = [at(0, 0), at(1000, 0), at(back, 0)];
      const out = rub(walk("gpx", line, line), [at(1000, 0)], (a, b) => routed([a, b]));
      const far = Math.max(...xy(out.path).map(([x]) => x));
      expect(far).toBeGreaterThan(985);
      expect(far).toBeLessThan(995);
      expect(xy(out.path)[0]).toEqual([0, 0]);
      expect(xy(out.path)[out.path.length - 1]).toEqual([back, 0]);
      expect(out.meters).toBeGreaterThan(1960);
    }
  });

  it("drops the way back along the line that a join starts with", () => {
    // A road from 400 to 600 m rubbed out: the join leaves the end
    // before the cut back along it to the junction at 400 m, then takes
    // the trail round.
    const out = rub(walk("trace", EAST, EAST), [at(450, 0), at(550, 0)], (a, b) =>
      routed([a, at(400, 0), at(400, 40), at(600, 40), at(600, 0), b]),
    );
    expect(xy(out.path)).toEqual([
      [0, 0],
      [100, 0],
      [200, 0],
      [300, 0],
      [400, 0],
      [400, 40],
      [600, 40],
      [600, 0],
      [700, 0],
      [800, 0],
      [900, 0],
      [1000, 0],
    ]);
  });

  it("cuts the line short where the rubbing reaches an end", () => {
    const out = rub(walk("trace", EAST, EAST), [at(1000, 0)], () => null);
    expect(xy(out.path)[out.path.length - 1]).toEqual([990, 0]);
    expect(out.meters).toBe(990);
  });

  it("joins straight, as a free line, where no way or only a detour is found", () => {
    const s = walk("trace", EAST, EAST);
    const track = [at(500, -20), at(500, 20)];
    for (const join of [() => null, (a: LngLat, b: LngLat) => routed([a, at(490, 1000), at(510, 1000), b])]) {
      const out = rub(s, track, join);
      expect(xy(out.path.slice(4, 8))).toEqual([
        [400, 0],
        [490, 0],
        [510, 0],
        [600, 0],
      ]);
      expect(out.freeRanges).toEqual([[5, 6]]);
      expect(out.meters).toBe(1000);
    }
  });

  it("keeps free lines on the parts it keeps", () => {
    const s = walk("gpx", EAST, EAST, { freeRanges: [[8, 9]] });
    const out = rub(s, [at(500, 0)], (a, b) => routed([a, b]));
    expect(xy(out.path).slice(9, 11)).toEqual([
      [800, 0],
      [900, 0],
    ]);
    expect(out.freeRanges).toEqual([[9, 10]]);
  });

  it("leaves a walk whose line has changed since it was planned", () => {
    const s = walk("trace", EAST, EAST);
    const plan = planErase(s, [at(500, 0)], R)!;
    const moved = { ...s, path: [...EAST] };
    expect(eraseLine([moved], 1, s.path, plan, [routed(plan.joins[0])])[0]).toBe(moved);
  });
});

describe("erasePoints", () => {
  const placed = [at(0, 0), at(300, 0), at(600, 0), at(1000, 0)];

  it("takes away the placed points rubbed out, and routes the walk again", () => {
    const [out] = erasePoints([walk("points", placed, EAST)], 1, [at(290, 0), at(310, 0)], R, 40);
    expect(out.points).toEqual([at(0, 0), at(600, 0), at(1000, 0)]);
    expect(out.snapM).toBe(40);
    expect(needsRoute(out)).toBe(true);
  });

  it("leaves a walk with no point rubbed out, or too few left", () => {
    const s = walk("points", placed, EAST);
    expect(erasePoints([s], 1, [at(450, 0)], R, 40)[0]).toBe(s);
    expect(erasePoints([s], 1, [at(0, 0), at(700, 0)], R, 40)[0]).toBe(s);
  });
});

describe("canErase", () => {
  it("takes a walk with a line that waits for nothing", () => {
    expect(canErase(walk("trace", EAST, EAST))).toBe(true);
    expect(canErase(walk("trace", EAST, EAST, { mode: "drive" }))).toBe(false);
    expect(canErase(walk("trace", EAST, [EAST[0]]))).toBe(false);
    expect(canErase(walk("points", [...EAST, at(1100, 0)], EAST, { routedFor: EAST }))).toBe(false);
  });
});
