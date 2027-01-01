import { describe, expect, it } from "vitest";
import { haversine } from "./map/geometry";
import type { Input, LngLat } from "./map/types";
import { needsRoute, type EditStep, type Routed } from "./tripEdit";
import { canRedraw, planRedraw, redrawLine } from "./tripRedraw";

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

/** A stroke from 300 m to 700 m along `EAST` that bulges 40 m north. */
const BULGE = [at(300, 4), at(300, 40), at(500, 42), at(700, 40), at(700, 4)];

describe("planRedraw", () => {
  it("finds where the stroke leaves the line and comes back", () => {
    const plan = planRedraw(walk("trace", EAST, EAST), BULGE, 10)!;
    expect(plan.from).toBeCloseTo(300, 1);
    expect(plan.to).toBeCloseTo(700, 1);
    expect(xy(plan.stroke)).toEqual([[300, 0], ...xy(BULGE), [700, 0]]);
  });

  it("turns a stroke drawn against the line round", () => {
    const plan = planRedraw(walk("trace", EAST, EAST), [...BULGE].reverse(), 10)!;
    expect(plan.from).toBeCloseTo(300, 1);
    expect(plan.to).toBeCloseTo(700, 1);
    expect(xy(plan.stroke)).toEqual([[300, 0], ...xy(BULGE), [700, 0]]);
  });

  it("needs both ends on the line", () => {
    const s = walk("trace", EAST, EAST);
    expect(planRedraw(s, [at(300, 20), ...BULGE.slice(1)], 10)).toBeNull();
    expect(planRedraw(s, [...BULGE.slice(0, -1), at(700, 20)], 10)).toBeNull();
  });

  it("takes the passes whose stretch of line is as long as the stroke", () => {
    // Out along y = 0 and back along y = 10: each end of the stroke lies
    // near both ways, and the stroke stands in for 400 m of one of them.
    const there = [at(0, 0), at(1000, 0), at(1000, 10), at(0, 10)];
    const plan = planRedraw(walk("gpx", there, there), [at(300, 5), at(500, 8), at(700, 5)], 10)!;
    expect(plan.to - plan.from).toBeCloseTo(400, 0);
  });
});

describe("redrawLine", () => {
  it("puts the stroke snapped onto trails in place of the line between", () => {
    const s = walk("trace", EAST, EAST);
    const plan = planRedraw(s, BULGE, 10)!;
    const snapped = routed([at(300, 0), at(300, 40), at(700, 40), at(700, 0)]);
    const out = redrawLine([s], 1, s.path, plan, snapped)[0];
    expect(xy(out.path)).toEqual([
      [0, 0],
      [100, 0],
      [200, 0],
      [300, 0],
      [300, 40],
      [700, 40],
      [700, 0],
      [800, 0],
      [900, 0],
      [1000, 0],
    ]);
    expect(out.meters).toBe(1080);
    expect(out.points).toBe(s.points);
    expect(needsRoute(out)).toBe(false);
  });

  it("adds a loop where the stroke leaves and comes back at one place", () => {
    const s = walk("trace", EAST, EAST);
    const plan = planRedraw(s, [at(500, 3), at(500, 50), at(550, 50), at(500, 3)], 10)!;
    expect(plan.to).toBe(plan.from);
    const snapped = routed([at(500, 0), at(500, 50), at(550, 50), at(500, 0)]);
    const out = redrawLine([s], 1, s.path, plan, snapped)[0];
    expect(xy(out.path).slice(4, 9)).toEqual([
      [400, 0],
      [500, 0],
      [500, 50],
      [550, 50],
      [500, 0],
    ]);
    expect(out.meters).toBe(1171);
  });

  it("adds a way out and back where the stroke leaves and comes back at one place", () => {
    const s = walk("trace", EAST, EAST);
    const plan = planRedraw(s, [at(500, 3), at(500, 80), at(500, 3)], 10)!;
    expect(plan.to).toBe(plan.from);
    const snapped = routed([at(500, 0), at(500, 80), at(500, 0)]);
    const out = redrawLine([s], 1, s.path, plan, snapped)[0];
    expect(xy(out.path).slice(4, 9)).toEqual([
      [400, 0],
      [500, 0],
      [500, 80],
      [500, 0],
      [600, 0],
    ]);
    expect(out.meters).toBe(1160);
  });

  it("keeps a way out and back traced as part of the stroke", () => {
    const s = walk("trace", EAST, EAST);
    const drawn = [at(300, 4), at(300, 40), at(500, 40), at(500, 120), at(500, 40), at(700, 40), at(700, 4)];
    const plan = planRedraw(s, drawn, 10)!;
    const snapped = routed([at(300, 0), at(300, 40), at(500, 40), at(500, 120), at(500, 40), at(700, 40), at(700, 0)]);
    const out = redrawLine([s], 1, s.path, plan, snapped)[0];
    expect(xy(out.path).slice(3, 10)).toEqual([
      [300, 0],
      [300, 40],
      [500, 40],
      [500, 120],
      [500, 40],
      [700, 40],
      [700, 0],
    ]);
    expect(out.meters).toBe(1240);
  });

  it("drops the way back along the line that the stroke starts with", () => {
    const s = walk("trace", EAST, EAST);
    const plan = planRedraw(s, BULGE, 10)!;
    const snapped = routed([at(300, 0), at(250, 0), at(250, 40), at(700, 40), at(700, 0)]);
    const out = redrawLine([s], 1, s.path, plan, snapped)[0];
    expect(xy(out.path).slice(2, 7)).toEqual([
      [200, 0],
      [250, 0],
      [250, 40],
      [700, 40],
      [700, 0],
    ]);
    expect(out.meters).toBe(1080);
  });

  it("keeps the free lines of both the line and the stroke", () => {
    const s = walk("gpx", EAST, EAST, { freeRanges: [[8, 9]] });
    const plan = planRedraw(s, BULGE, 10)!;
    const snapped = routed([at(300, 0), at(300, 40), at(700, 40), at(700, 0)], [[1, 2]]);
    const out = redrawLine([s], 1, s.path, plan, snapped)[0];
    expect(out.freeRanges).toEqual([
      [4, 5],
      [7, 8],
    ]);
  });

  it("leaves a walk whose line has changed since it was planned", () => {
    const s = walk("trace", EAST, EAST);
    const plan = planRedraw(s, BULGE, 10)!;
    const moved = { ...s, path: [...EAST] };
    expect(redrawLine([moved], 1, s.path, plan, routed(plan.stroke))[0]).toBe(moved);
  });
});

describe("canRedraw", () => {
  it("takes traced and imported walks", () => {
    expect(canRedraw(walk("trace", EAST, EAST))).toBe(true);
    expect(canRedraw(walk("gpx", EAST, EAST))).toBe(true);
    expect(canRedraw(walk("points", EAST, EAST))).toBe(false);
  });
});
