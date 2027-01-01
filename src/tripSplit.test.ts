import { describe, expect, it } from "vitest";
import { haversine } from "./map/geometry";
import type { Input, LngLat, Trip } from "./map/types";
import { addStroke, canTrace, needsRoute, nextRoute, toTrip, type EditStep } from "./tripEdit";
import { canSplit, splitStep } from "./tripSplit";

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

const near = (a: LngLat, b: LngLat) => haversine(a, b) < 0.05;

describe("splitStep", () => {
  it("cuts the line where the click lands and shares out the distance and points", () => {
    const placed = [at(0, 5), at(500, 5), at(1000, 5)];
    const steps = [walk("points", placed, EAST, { note: "Trail 8" })];
    const [first, second] = splitStep(steps, 1, at(250, 10), 20, 2);
    const x = first.path[3];
    expect(near(x, at(250, 0))).toBe(true);
    expect(first.path).toEqual([...EAST.slice(0, 3), x]);
    expect(second.path).toEqual([x, ...EAST.slice(3)]);
    expect([first.meters, second.meters]).toEqual([250, steps[0].meters - 250]);
    expect(first).toMatchObject({ key: 1, note: "Trail 8", input: "points", points: [placed[0], x] });
    expect(second).toMatchObject({ key: 2, input: "points", points: [x, placed[1], placed[2]] });
    expect(second.note).toBeUndefined();
    for (const half of [first, second]) {
      expect(half.routedFor).toBe(half.points);
      expect(needsRoute(half)).toBe(false);
      expect(half.strokes).toBeUndefined();
    }
  });

  it("gives each half its share of the free lines", () => {
    const steps = [
      walk("points", [EAST[0], EAST[10]], EAST, {
        freeRanges: [
          [2, 4],
          [6, 8],
        ],
      }),
    ];
    const [first, second] = splitStep(steps, 1, at(250, 10), 20, 2);
    expect(first.freeRanges).toEqual([[2, 3]]);
    expect(second.freeRanges).toEqual([
      [0, 2],
      [4, 6],
    ]);
    const [plain] = splitStep([walk("points", [EAST[0], EAST[10]], EAST)], 1, at(250, 10), 20, 2);
    expect(plain.freeRanges).toBeUndefined();
  });

  it("cuts at a point of the line without doubling it", () => {
    const steps = [walk("points", [EAST[0], EAST[10]], EAST)];
    const [first, second] = splitStep(steps, 1, at(300, 3), 20, 2);
    expect(first.path).toEqual(EAST.slice(0, 4));
    expect(second.path).toEqual(EAST.slice(3));
  });

  it("splits an out-and-back at its first pass and keeps each point on its own pass", () => {
    const path = [...EAST.slice(0, 6), ...EAST.slice(0, 5).reverse()];
    const out = Array.from({ length: 11 }, (_, i) => at(i * 50, 3));
    const back = Array.from({ length: 10 }, (_, i) => at(450 - i * 50, -3));
    const steps = [walk("gpx", [...out, ...back], path)];
    const [first, second] = splitStep(steps, 1, at(200, 2), 20, 2);
    expect(first.path).toEqual(EAST.slice(0, 3));
    expect(first.points).toEqual([...out.slice(0, 5), EAST[2]]);
    expect(second.points).toEqual([EAST[2], ...out.slice(5), ...back]);
    expect([first.meters, second.meters]).toEqual([200, 800]);
  });

  it("leaves the step as it is for a click off its line, or too near either end", () => {
    const steps = [walk("points", [EAST[0], EAST[10]], EAST)];
    expect(splitStep(steps, 1, at(500, 25), 20, 2)).toBe(steps);
    expect(splitStep(steps, 1, at(10, 0), 20, 2)).toBe(steps);
    expect(splitStep(steps, 1, at(995, 0), 20, 2)).toBe(steps);
    expect(splitStep(steps, 7, at(500, 0), 20, 2)).toBe(steps);
  });

  it("splits only routed walks", () => {
    const drive: EditStep = { ...walk("points", [EAST[0], EAST[10]], [EAST[0], EAST[10]]), mode: "drive" };
    expect(canSplit(drive)).toBe(false);
    expect(splitStep([drive], 1, at(500, 0), 20, 2)).toEqual([drive]);
    const waiting = walk("points", [EAST[0], EAST[5], EAST[10]], EAST, { routedFor: [EAST[0], EAST[10]] });
    expect(canSplit(waiting)).toBe(false);
    expect(canSplit(walk("points", [EAST[0], EAST[10]], EAST))).toBe(true);
  });

  it("keeps a traced half open to more strokes, from where its line ends", () => {
    const drawn = [at(0, 4), at(300, 4), at(1000, 4)];
    const [first, second] = splitStep([walk("trace", drawn, EAST)], 1, at(250, 10), 20, 2);
    expect(first.input).toBe("trace");
    expect(canTrace(first)).toBe(true);
    expect(nextRoute(first)).toBeNull();
    const more = addStroke([first, second], 1, [at(260, 0), at(400, 50)], 10);
    expect(nextRoute(more[0])).toMatchObject({
      kind: "match",
      points: [at(260, 0), at(400, 50)],
      from: first.path[3],
      append: true,
    });
  });

  it("saves both halves of a GPX walk as GPX walks", () => {
    const trip = { steps: [], pins: [] } as unknown as Trip;
    const track = Array.from({ length: 21 }, (_, i) => at(i * 50, 2));
    const halves = splitStep([walk("gpx", track, EAST)], 1, at(620, 5), 20, 2);
    const saved = toTrip(trip, halves, []).steps;
    expect(saved.map((s) => s.input)).toEqual(["gpx", "gpx"]);
    expect(saved[0].meters + saved[1].meters).toBe(Math.round(lengthOf(EAST)));
    expect(saved[0].points.length + saved[1].points.length).toBe(track.length + 2);
  });
});
