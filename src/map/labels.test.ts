import { describe, expect, it } from "vitest";
import type { XY } from "./geometry";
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

  it("keeps labels on the map and off the boxes to avoid", () => {
    expect(placeLabels(crayon, [label("Trail 1", { x: 370, y: 100 })], 400, 400)).toEqual([]);
    expect(placeLabels(crayon, [label("Trail 1", { x: 100, y: 100 })], 400, 400, [[110, 80, 130, 100]])).toEqual([]);
    expect(placeLabels(crayon, [label("Trail 1", { x: 100, y: 100 })], 400, 400, [[290, 290, 310, 310]])).toHaveLength(
      1,
    );
  });

  it("keeps letters off the lines given, but lets a name sit beside one", () => {
    const line = Array.from({ length: 50 }, (_, i): XY => [i * 4, 100]);
    // Baseline on the line: the letters stand on it.
    expect(placeLabels(crayon, [label("Trail 1", { x: 20, y: 100 })], 400, 400, [], line)).toHaveLength(1);
    // Baseline below it: the line runs through the letters.
    expect(placeLabels(crayon, [label("Trail 1", { x: 20, y: 108 })], 400, 400, [], line)).toEqual([]);
  });

  it("places a label marked always at its first spot when it fits nowhere", () => {
    const first = label("Trail 1", { x: 100, y: 100 });
    const pin = { ...label("Fire Tower", { x: 104, y: 102 }), always: true };
    const out = placeLabels(crayon, [first, pin], 400, 400);
    expect(out).toHaveLength(2);
    expect(out[1]).toContain('x="104"');
  });

  it("places a second line with the first, or neither", () => {
    const pin: Label = {
      ...label("Fire Tower", { x: 100, y: 100 }, { x: 100, y: 300 }),
      weight: 700,
      below: { text: "看日落", size: 22, fill: crayon.walk.stroke, dy: 30 },
    };
    // The note's line is taken at the first spot, so both move.
    const [out] = placeLabels(crayon, [pin], 400, 400, [[90, 120, 110, 140]]);
    expect(out.match(/<text/g)).toHaveLength(4);
    expect(out).toContain('y="300"');
    expect(out).toContain('y="330"');
    expect(out).toContain('font-weight="700"');
  });
});
