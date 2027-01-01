import { describe, expect, it } from "vitest";
import type { LngLat, Trip } from "./map/types";
import {
  addGpx,
  addPin,
  addPoint,
  addStep,
  addStroke,
  applyRoute,
  canPlace,
  canTrace,
  complete,
  deleteStep,
  fromTrip,
  GPX_SNAP_M,
  movePin,
  movePoint,
  nextPinId,
  needsRoute,
  nextRoute,
  setNote,
  setPinText,
  toTrip,
  undoPins,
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

describe("addStep after a traced or imported walk", () => {
  it("starts where the walk's line ends, which rubbing out may have moved from its last point", () => {
    const waiting = addGpx([], 1, [A, B]);
    // Still waiting for its line: the last point of the track.
    expect(addStep(waiting, "walk", 2)[1].points).toEqual([B]);
    const routed = applyRoute(waiting, 1, waiting[0].points, { path: [A, C], meters: 2700, freeRanges: [] });
    expect(addStep(routed, "drive", 2)[1].points).toEqual([C]);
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

describe("movePoint", () => {
  it("makes a walk wait for a route for the moved point", () => {
    const moved = movePoint(routedWalk(1), 1, 1, C, 10);
    expect(moved[0].points).toEqual([A, C]);
    expect(needsRoute(moved[0])).toBe(true);
  });

  it("snaps a walk read from its file as far as the drag reaches", () => {
    const [read] = fromTrip({
      ...trip,
      steps: [{ mode: "walk", input: "points", points: [A, B], path: [A, B], meters: 9 }],
    });
    expect(movePoint([read], read.key, 1, C, 30)[0].snapM).toBe(30);
  });

  it("redraws a drive at once", () => {
    const steps = addPoint(addPoint(addStep([], "drive", 1), 1, A, 10), 1, B, 10);
    const moved = movePoint(steps, 1, 0, C, 10);
    expect(moved[0]).toMatchObject({ points: [C, B], path: [C, B] });
    expect(moved[0].meters).not.toBe(steps[0].meters);
  });

  it("leaves traced steps and points it does not have alone", () => {
    const traced = addStroke(addStep([], "walk", 1), 1, [A, B], 10);
    expect(movePoint(traced, 1, 0, C, 10)).toEqual(traced);
    const walk = routedWalk(1);
    expect(movePoint(walk, 1, 5, C, 10)).toEqual(walk);
  });

  it("shows a reply for where a dragged point was a moment ago", () => {
    const first = movePoint(routedWalk(1), 1, 1, C, 10);
    const second = movePoint(first, 1, 1, B, 10);
    const late = { path: [A, C], meters: 5, freeRanges: [] };
    expect(applyRoute(second, 1, first[0].points, late)).toEqual(second);
    const shown = applyRoute(second, 1, first[0].points, late, true);
    expect(shown[0].path).toEqual([A, C]);
    // Still waits for the reply to where the point is now.
    expect(needsRoute(shown[0])).toBe(true);
  });
});

describe("tracing", () => {
  const D: LngLat = [-86.22, 39.16];
  const E: LngLat = [-86.21, 39.15];
  /** Applies what Rust would answer to step 1's next ask. */
  const reply = (steps: EditStep[], path: LngLat[], meters: number, freeRanges: [number, number][] = []) =>
    applyRoute(steps, 1, nextRoute(steps[0])!.upTo, { path, meters, freeRanges });

  it("lets a walk be traced or placed until a second point is placed", () => {
    const fresh = addStep(routedWalk(9), "walk", 1).filter((s) => s.key === 1);
    expect(canTrace(fresh[0]) && canPlace(fresh[0])).toBe(true);
    const placed = addPoint(fresh, 1, C, 10);
    expect(canTrace(placed[0])).toBe(false);
    expect(addStroke(placed, 1, [C, D], 10)).toEqual(placed);
    const traced = addStroke(fresh, 1, [C, D], 10);
    expect(traced[0]).toMatchObject({ input: "trace", points: [B, C, D] });
    expect(canPlace(traced[0])).toBe(false);
    expect(addPoint(traced, 1, E, 10)).toEqual(traced);
    expect(canTrace(addStep([], "drive", 1)[0])).toBe(false);
  });

  it("snaps the first stroke from the step's start and later ones from the line's end", () => {
    const fresh = addStep(routedWalk(9), "walk", 1).filter((s) => s.key === 1);
    const one = addStroke(fresh, 1, [C, D], 10);
    expect(nextRoute(one[0])).toMatchObject({ kind: "match", points: [C, D], from: B, snapM: 10, append: false });
    const two = addStroke(one, 1, [D, E], 4);
    // The second waits for the first, whose end it starts from.
    expect(nextRoute(two[0])!.upTo).toBe(one[0].points);
    const first = reply(two, [B, C, [-86.22, 39.1601]], 900);
    expect(nextRoute(first[0])).toMatchObject({ points: [D, E], from: [-86.22, 39.1601], snapM: 4, append: true });
    const both = reply(first, [[-86.22, 39.1601], E], 1200);
    expect(both[0]).toMatchObject({ path: [B, C, [-86.22, 39.1601], E], meters: 2100 });
    expect(complete(both[0])).toBe(true);
  });

  it("joins free lines on, and a reply that starts apart with a free line", () => {
    const fresh = addStep([], "walk", 1);
    const first = reply(addStroke(fresh, 1, [A, B], 10), [A, B], 100, [[0, 1]]);
    const next = addStroke(first, 1, [B, C], 10);
    // Starts at B: the free line A–B runs on into the reply's.
    const free = reply(next, [B, C, D], 300, [[0, 1]]);
    expect(free[0]).toMatchObject({ path: [A, B, C, D], meters: 400, freeRanges: [[0, 2]] });
    // Starts a road's width off: joins as trail.
    const near: LngLat = [D[0] + 0.00003, D[1]];
    const beside = reply(addStroke(free, 1, [D, E], 10), [near, E], 500);
    expect(beside[0]).toMatchObject({ path: [A, B, C, D, near, E], meters: 903, freeRanges: [[0, 2]] });
    // Starts 2 km off: a free line bridges the gap and counts.
    const apart = reply(addStroke(free, 1, [D, E], 10), [C, E], 500);
    expect(apart[0].path).toEqual([A, B, C, D, C, E]);
    expect(apart[0].freeRanges).toEqual([
      [0, 2],
      [3, 4],
    ]);
    expect(apart[0].meters).toBeGreaterThan(900 + 1000);
  });

  it("goes on from the line read from a file", () => {
    const [read] = fromTrip({
      ...trip,
      steps: [{ mode: "walk", input: "trace", points: [A, B], path: [A, C, B], meters: 3000 }],
    });
    expect(nextRoute(read)).toBeNull();
    const more = addStroke([read], read.key, [B, D], 10);
    expect(nextRoute(more[0])).toMatchObject({ points: [B, D], from: B, append: true });
  });
});

describe("gpx", () => {
  const track: LngLat[] = [A, C, B];

  it("adds a walk that snaps the whole track as one stroke, from where the track starts", () => {
    const steps = addGpx(routedWalk(9), 1, track);
    const s = steps[1];
    expect(s).toMatchObject({ mode: "walk", input: "gpx", points: track, key: 1 });
    expect(nextRoute(s)).toEqual({ kind: "match", points: track, snapM: GPX_SNAP_M, upTo: track, append: false });
  });

  it("takes no strokes or placed points", () => {
    const steps = addGpx([], 1, track);
    expect(canTrace(steps[0]) || canPlace(steps[0])).toBe(false);
    expect(addPoint(steps, 1, A, 10)).toEqual(steps);
    expect(addStroke(steps, 1, [A, B], 10)).toEqual(steps);
  });

  it("saves as a GPX walk once snapped, and needs no snapping when read back", () => {
    const steps = addGpx([], 1, track);
    const snapped = applyRoute(steps, 1, track, { path: [A, C, B], meters: 3000, freeRanges: [[1, 2]] });
    expect(complete(snapped[0])).toBe(true);
    const saved = toTrip(trip, snapped, []);
    expect(saved.steps).toEqual([
      { mode: "walk", input: "gpx", points: track, path: [A, C, B], meters: 3000, freeRanges: [[1, 2]] },
    ]);
    expect(needsRoute(fromTrip(saved)[0])).toBe(false);
  });

  it("ignores a track of fewer than two points", () => {
    expect(addGpx([], 1, [A])).toEqual([]);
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
    const saved = toTrip(trip, steps, []);
    expect(saved.steps).toEqual([
      { mode: "walk", input: "points", points: [A, B], path: [A, [-86.23, 39.168], B], meters: 2000 },
    ]);
  });

  it("round-trips through fromTrip", () => {
    const saved = toTrip(trip, setNote(routedWalk(1), 1, "Trail 8"), []);
    const reopened = fromTrip(saved);
    expect(reopened.every(complete)).toBe(true);
    expect(toTrip(trip, reopened, [])).toEqual(saved);
  });
});

describe("pins", () => {
  it("numbers new pins after the highest p-number, as M0 did", () => {
    expect(nextPinId([])).toBe("p1");
    const pins = addPin(addPin([], "p4", A), "fire-tower", B);
    expect(nextPinId(pins)).toBe("p5");
    expect(pins[0]).toEqual({ id: "p4", lngLat: A, label: "", note: "" });
  });

  it("moves and names one pin", () => {
    const pins = addPin(addPin([], "p1", A), "p2", B);
    expect(movePin(pins, "p2", C)[1].lngLat).toEqual(C);
    expect(setPinText(pins, "p1", { label: "Fire Tower" })[0]).toMatchObject({ label: "Fire Tower", note: "" });
  });

  it("goes back to the earlier pins but keeps names typed since", () => {
    const before = addPin([], "p1", A);
    const moved = setPinText(movePin(before, "p1", C), "p1", { label: "Fire Tower", note: "看日落" });
    expect(undoPins(before, moved)).toEqual([{ id: "p1", lngLat: A, label: "Fire Tower", note: "看日落" }]);
    expect(undoPins(before, before)).toBe(before);
  });
});

describe("walkMeters", () => {
  it("adds up walks that are drawn, not drives", () => {
    let steps = routedWalk(1);
    steps = addPoint(addStep(steps, "drive", 2), 2, C, 20);
    expect(walkMeters(steps)).toBe(2000);
  });
});
