import { describe, expect, it } from "vitest";
import { spreadDots } from "./dots";

const apart = ([ax, ay]: number[], [bx, by]: number[]) => Math.hypot(bx - ax, by - ay);

describe("spreadDots", () => {
  it("leaves dots that do not meet where they are", () => {
    const spots: [number, number][] = [
      [0, 0],
      [30, 0],
      [0, 18.5],
    ];
    expect(spreadDots(spots, 18.5)).toEqual(spots);
  });

  it("moves two that overlap apart by the same amount until they touch", () => {
    const [a, b, far] = spreadDots(
      [
        [100, 50],
        [106, 58],
        [300, 300],
      ],
      20,
    );
    expect(apart(a, b)).toBeCloseTo(20, 1);
    // Along the line between them, each as far as the other.
    expect(a).toEqual([97, 46]);
    expect(b).toEqual([109, 62]);
    expect(far).toEqual([300, 300]);
  });

  it("parts dots on one spot sideways, the earlier to the left", () => {
    expect(
      spreadDots(
        [
          [10, 10],
          [10, 10],
        ],
        18,
      ),
    ).toEqual([
      [1, 10],
      [19, 10],
    ]);
  });

  it("untangles a crowd, the same way every time", () => {
    const crowd: [number, number][] = [
      [0, 0],
      [5, 2],
      [9, -3],
      [4, 8],
      [60, 0],
    ];
    const spread = spreadDots(crowd, 18.5);
    for (let i = 0; i < spread.length; i++) {
      for (let j = i + 1; j < spread.length; j++) expect(apart(spread[i], spread[j])).toBeGreaterThan(18.4);
    }
    expect(spreadDots(crowd, 18.5)).toEqual(spread);
    expect(spread.flat().every((n) => Number.isInteger(Math.round(n * 1e6) / 1e4))).toBe(true);
    expect(crowd[1]).toEqual([5, 2]);
  });
});
