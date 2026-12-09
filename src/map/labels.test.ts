import { describe, expect, it } from "vitest";
import { placeLabels, type Label } from "./labels";
import { crayon } from "./styles";

const label = (text: string, ...spots: Label["spots"]): Label => ({ text, size: 20, fill: crayon.ink, spots });

describe("placeLabels", () => {
  it("moves a label to its next spot rather than cover another", () => {
    const out = placeLabels(
      crayon,
      [label("Trail 1", { x: 100, y: 100 }), label("Trail 2", { x: 100, y: 100 }, { x: 100, y: 200 })],
      400,
      400,
    );
    expect(out).toHaveLength(2);
    expect(out[1]).toContain('y="200"');
  });

  it("leaves out a label that fits nowhere", () => {
    const out = placeLabels(
      crayon,
      [label("Trail 1", { x: 100, y: 100 }), label("Trail 2", { x: 110, y: 104 })],
      400,
      400,
    );
    expect(out).toHaveLength(1);
  });

  it("keeps labels on the map and off the points to avoid", () => {
    expect(placeLabels(crayon, [label("Trail 1", { x: 370, y: 100 })], 400, 400)).toEqual([]);
    expect(placeLabels(crayon, [label("Trail 1", { x: 100, y: 100 })], 400, 400, [[120, 95]])).toEqual([]);
    expect(placeLabels(crayon, [label("Trail 1", { x: 100, y: 100 })], 400, 400, [[300, 300]])).toHaveLength(1);
  });
});
