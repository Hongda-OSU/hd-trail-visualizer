import { describe, expect, it } from "vitest";
import { LOOKS, aerial, crayon, forest, isDark, lookById, luminance, olive } from ".";

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("map looks", () => {
  it("falls back to the first look for a missing or unknown id", () => {
    expect(lookById(null)).toBe(olive);
    expect(lookById("neon")).toBe(olive);
    expect(lookById("toString")).toBe(olive);
    expect(lookById("forest")).toBe(forest);
    expect(LOOKS[0]).toBe(olive);
  });

  it("knows which grounds are dark", () => {
    expect(isDark(olive)).toBe(false);
    expect(isDark(crayon)).toBe(false);
    expect(isDark(forest)).toBe(true);
    expect(isDark(aerial)).toBe(true);
  });

  it("gives the dark look terrain shading and the satellite look a photo", () => {
    expect(LOOKS.map((l) => l.ground?.kind)).toEqual([undefined, "relief", "aerial"]);
    expect(crayon.ground).toBeUndefined();
  });

  it.each([crayon, ...LOOKS])("writes $id's names at 4.5:1 on its paper", (style) => {
    for (const ink of [style.ink, style.muted, style.water.label]) {
      expect(contrast(ink, style.paper)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each([olive, forest])("keeps $id's roads two edges with its paper between", (style) => {
    expect(style.road.inner?.stroke).toBe(style.paper);
  });
});
