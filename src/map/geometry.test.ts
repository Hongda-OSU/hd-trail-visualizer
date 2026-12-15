import { describe, expect, it } from "vitest";
import { along, clipRing, haversine, inSmallNetwork, inside, simplify, type XY } from "./geometry";

describe("simplify", () => {
  it("drops points that stay within the tolerance", () => {
    expect(
      simplify(
        [
          [0, 0],
          [5, 0.4],
          [10, 0],
        ],
        1,
      ),
    ).toEqual([
      [0, 0],
      [10, 0],
    ]);
  });

  it("keeps corners", () => {
    const corner: XY[] = [
      [0, 0],
      [5, 5],
      [10, 0],
    ];
    expect(simplify(corner, 1)).toEqual(corner);
  });

  it("keeps a closed ring's shape", () => {
    const ring: XY[] = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
      [0, 0],
    ];
    expect(simplify(ring, 1)).toEqual(ring);
  });
});

describe("inSmallNetwork", () => {
  it("measures each line together with the lines it touches", () => {
    const a: XY[] = [
      [0, 0],
      [10, 0],
    ];
    const b: XY[] = [
      [10, 0],
      [10, 10],
    ];
    const alone: XY[] = [
      [50, 50],
      [55, 50],
    ];
    expect(inSmallNetwork([a, b, alone], 15)).toEqual([false, false, true]);
  });
});

describe("along and inside", () => {
  it("finds the point and the line's direction part of the way along", () => {
    const line: XY[] = [
      [0, 0],
      [0, 0],
      [10, 0],
      [10, 10],
    ];
    expect(along(line, 0.25)).toEqual({ at: [5, 0], dir: [1, 0] });
    expect(along(line, 0.75)).toEqual({ at: [10, 5], dir: [0, 1] });
  });

  it("tells a point inside a ring from one outside", () => {
    const ring: XY[] = [
      [0, 0],
      [10, 0],
      [5, 10],
      [0, 0],
    ];
    expect(inside([5, 3], ring)).toBe(true);
    expect(inside([1, 8], ring)).toBe(false);
  });
});

describe("haversine", () => {
  it("measures M0's drive to Trail 10 as M0 did", () => {
    // M0's trip.json gives this drive as 1799 m.
    expect(Math.round(haversine([-86.2371862, 39.1694742], [-86.2166439, 39.1666419]))).toBe(1799);
  });

  it("is zero between a point and itself", () => {
    expect(haversine([-86.2, 39.1], [-86.2, 39.1])).toBe(0);
  });
});

describe("clipRing", () => {
  const box: [number, number, number, number] = [0, 0, 10, 10];
  const area = (ring: XY[]) =>
    Math.abs(
      ring.reduce((sum, [x, y], i) => {
        const [nx, ny] = ring[(i + 1) % ring.length];
        return sum + x * ny - nx * y;
      }, 0),
    ) / 2;

  it("keeps a ring inside the box as it is", () => {
    const ring: XY[] = [
      [2, 2],
      [8, 2],
      [5, 8],
    ];
    expect(clipRing(ring, box)).toEqual(ring);
  });

  it("cuts a ring at the box's edges", () => {
    const corner: XY[] = [
      [5, 5],
      [15, 5],
      [5, 15],
    ];
    const cut = clipRing(corner, box);
    expect(area(cut)).toBeCloseTo(25);
    expect(cut.every(([x, y]) => x >= 0 && x <= 10 && y >= 0 && y <= 10)).toBe(true);
    const around: XY[] = [
      [-10, 5],
      [5, -10],
      [20, 5],
      [5, 20],
    ];
    expect(area(clipRing(around, box))).toBeCloseTo(100);
  });

  it("gives nothing for a ring outside the box", () => {
    const ring: XY[] = [
      [20, 20],
      [30, 20],
      [25, 30],
    ];
    expect(clipRing(ring, box)).toEqual([]);
  });
});
