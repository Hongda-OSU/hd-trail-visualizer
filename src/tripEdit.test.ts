import { describe, expect, it } from "vitest";
import type { LngLat, Trip } from "./map/types";
import {
  addPoint,
  addStep,
  applyRoute,
  complete,
  deleteStep,
  fromTrip,
  needsRoute,
  setNote,
  toTrip,
  undoTo,
  walkMeters,
  type EditStep,
} from "./tripEdit";

const A: LngLat = [-86.2371862, 39.1694742];
const B: LngLat = [-86.2166439, 39.1666419];
const C: LngLat = [-86.219, 39.1454];

const trip: Trip = {
  id: "t",
  parkId: "way-280173685",
  parkName: "Brown County State Park",
  date: "2026-11-28",
  title: "Brown County 一日",
  steps: [],
  pins: [],
  createdAt: "2026-12-09T00:00:00Z",
  updatedAt: "2026-12-09T00:00:00Z",
};

/** A walk A → B that Rust has routed. */
function routedWalk(key: number): EditStep[] {
  const steps = addPoint(addPoint(addStep([], "walk", key), key, A, 20), key, B, 20);
  return applyRoute(steps, key, steps[0].points, { path: [A, [-86.23, 39.168], B], meters: 2000, freeRanges: [] });
}

describe("addStep", () => {
  it("starts the first step empty and later ones where the last one ends", () => {
    const first = addStep([], "walk", 1);
    expect(first[0].points).toEqual([]);
    const second = addStep(routedWalk(1), "drive", 2);
    expect(second[1]).toMatchObject({ mode: "drive", input: "points", points: [B], key: 2 });
  });
});

describe("addPoint", () => {
  it("makes a walk wait for a route and keeps its old line meanwhile", () => {
    const steps = addPoint(routedWalk(1), 1, C, 10);
    expect(steps[0].points).toEqual([A, B, C]);
    expect(steps[0].path).toHaveLength(3);
    expect(needsRoute(steps[0])).toBe(true);
    expect(complete(steps[0])).toBe(false);
  });

  it("keeps the widest snap distance a walk has used", () => {
    expect(addPoint(routedWalk(1), 1, C, 5)[0].snapM).toBe(20);
    expect(addPoint(routedWalk(1), 1, C, 40)[0].snapM).toBe(40);
  });

  it("draws a drive straight and moves its end on a third click", () => {
    let steps = addPoint(addPoint(addStep([], "drive", 1), 1, A, 20), 1, B, 20);
    expect(steps[0].path).toEqual([A, B]);
    expect(Math.round(steps[0].meters)).toBe(1799);
    expect(complete(steps[0])).toBe(true);
    steps = addPoint(steps, 1, C, 20);
    expect(steps[0].points).toEqual([A, C]);
    expect(steps[0].path).toEqual([A, C]);
  });
});

describe("applyRoute", () => {
  it("ignores a reply for points the step no longer has", () => {
    const asked = addPoint(routedWalk(1), 1, C, 10);
    const moved = addPoint(asked, 1, A, 10);
    const late = applyRoute(moved, 1, asked[0].points, { path: [A, C], meters: 5, freeRanges: [] });
    expect(late).toEqual(moved);
  });

  it("keeps free ranges only when there are some", () => {
    const steps = addPoint(routedWalk(1), 1, C, 10);
    const free = applyRoute(steps, 1, steps[0].points, { path: [A, B, C], meters: 3000, freeRanges: [[1, 2]] });
    expect(free[0].freeRanges).toEqual([[1, 2]]);
    const again = addPoint(free, 1, A, 10);
    const none = applyRoute(again, 1, again[0].points, { path: [A, B, C, A], meters: 4000, freeRanges: [] });
    expect(none[0]).not.toHaveProperty("freeRanges");
  });
});

describe("undoTo", () => {
  it("goes back to the earlier steps but keeps notes typed since", () => {
    const before = routedWalk(1);
    const after = setNote(addPoint(before, 1, C, 10), 1, "Trail 8");
    const undone = undoTo(before, after);
    expect(undone[0].points).toEqual([A, B]);
    expect(undone[0].note).toBe("Trail 8");
  });

  it("brings back a deleted step", () => {
    const before = routedWalk(1);
    expect(undoTo(before, deleteStep(before, 1))).toEqual(before);
  });
});

describe("toTrip", () => {
  it("saves only complete steps, without editor fields or empty notes", () => {
    let steps = setNote(routedWalk(1), 1, "  ");
    steps = addStep(steps, "drive", 2);
    const saved = toTrip(trip, steps);
    expect(saved.steps).toEqual([
      { mode: "walk", input: "points", points: [A, B], path: [A, [-86.23, 39.168], B], meters: 2000 },
    ]);
  });

  it("round-trips through fromTrip", () => {
    const saved = toTrip(trip, setNote(routedWalk(1), 1, "Trail 8"));
    const reopened = fromTrip(saved);
    expect(reopened.every(complete)).toBe(true);
    expect(toTrip(trip, reopened)).toEqual(saved);
  });
});

describe("walkMeters", () => {
  it("adds up walks that are drawn, not drives", () => {
    let steps = routedWalk(1);
    steps = addPoint(addStep(steps, "drive", 2), 2, C, 20);
    expect(walkMeters(steps)).toBe(2000);
  });
});
