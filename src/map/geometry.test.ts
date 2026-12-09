import { describe, expect, it } from "vitest";
import { simplify, type XY } from "./geometry";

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
