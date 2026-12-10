import { describe, expect, it } from "vitest";
import { makeProjection } from "./projection";
import type { BBox } from "./types";

describe("makeProjection", () => {
  it("inverts what it projects", () => {
    const bbox: BBox = [-86.28, 39.13, -86.19, 39.21];
    const proj = makeProjection(bbox);
    const at: [number, number] = [-86.2371862, 39.1694742];
    const [lon, lat] = proj.invert(proj.project(at));
    expect(lon).toBeCloseTo(at[0], 9);
    expect(lat).toBeCloseTo(at[1], 9);
  });
});
