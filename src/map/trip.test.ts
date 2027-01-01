import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderBaseMap } from "./basemap";
import type { XY } from "./geometry";
import { expandBBox, makeProjection } from "./projection";
import { crayon } from "./styles";
import { Pen } from "./svg";
import { driveArc, freeRuns, renderTrip, walkedSegments, type TripDrawing } from "./trip";
import type { Feature, FeatureProps, LngLat, Park, Step } from "./types";

const line = (id: string, coordinates: LngLat[], properties: FeatureProps): Feature => ({
  type: "Feature",
  id,
  geometry: { type: "LineString", coordinates },
  properties,
});

const park: Park = {
  id: "way-1",
  name: "Test Park",
  osmId: "way/1",
  bbox: [-86.26, 39.15, -86.2, 39.18],
  osmBase: "2026-12-03T00:00:00Z",
  fetchedAt: "2026-12-04T00:00:00Z",
  routes: [
    { ref: "8", name: null, wayIds: ["way/10"] },
    { ref: "7", name: null, wayIds: ["way/11"] },
  ],
  features: [
    line(
      "way/10",
      [
        [-86.25, 39.17],
        [-86.24, 39.165],
        [-86.23, 39.16],
      ],
      { highway: "path" },
    ),
    line(
      "way/11",
      [
        [-86.23, 39.16],
        [-86.22, 39.172],
      ],
      { highway: "path" },
    ),
    line(
      "way/12",
      [
        [-86.23, 39.16],
        [-86.225, 39.155],
        [-86.212, 39.155],
      ],
      { highway: "footway", name: "Ridge Path" },
    ),
    {
      type: "Feature",
      id: "way/13",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [-86.248, 39.155],
            [-86.236, 39.155],
            [-86.242, 39.159],
            [-86.248, 39.155],
          ],
        ],
      },
      properties: { natural: "water", name: "Ogle Lake" },
    },
  ],
};

const frame = expandBBox(park.bbox, 500);

const walk = (path: LngLat[], freeRanges?: [number, number][]): Step => ({
  mode: "walk",
  input: "trace",
  points: [path[0], path[path.length - 1]],
  path,
  freeRanges,
  meters: 1000,
});

const drive = (a: LngLat, b: LngLat): Step => ({
  mode: "drive",
  input: "points",
  points: [a, b],
  path: [a, b],
  meters: 500,
});

const trip: TripDrawing = {
  steps: [
    // Half of Trail 8, then Ridge Path.
    walk([
      [-86.24, 39.165],
      [-86.23, 39.16],
      [-86.225, 39.155],
      [-86.212, 39.155],
    ]),
    drive([-86.212, 39.155], [-86.205, 39.175]),
    drive([-86.205, 39.175], [-86.212, 39.155]),
  ],
  pins: [
    { id: "p1", lngLat: [-86.242, 39.157], label: "Ogle Lake", note: "" },
    { id: "p2", lngLat: [-86.205, 39.175], label: "Fire Tower", note: "看日落" },
  ],
};

const layer = (svg: string, name: string) => svg.split(`data-layer="${name}">`)[1].split("</g>")[0];
/** Each line of the labels in the order placed, without the outlines under them. */
const names = (svg: string) =>
  [...layer(svg, "labels").matchAll(/<text(?![^>]*stroke=)[^>]*>([^<]+)<\/text>/g)].map((m) => m[1]);
/** Where each step number is, by number. */
const numbers = (svg: string) =>
  new Map(
    [...layer(svg, "marks").matchAll(/<text x="([\d.-]+)" y="([\d.-]+)"[^>]*>(\d+)<\/text>/g)].map(
      (m) => [Number(m[3]), [Number(m[1]), Number(m[2])] as XY] as const,
    ),
  );

describe("a trip on the map", () => {
  it("adds nothing to a map without a trip", () => {
    const { svg } = renderBaseMap(park, frame, crayon);
    expect(svg).not.toContain('data-layer="trip"');
    expect(svg).not.toContain('data-layer="marks"');
  });

  it("draws the same trip the same way at every zoom, with at most two decimals", () => {
    for (const zoom of [0.5, 1, 2]) {
      const a = renderBaseMap(park, frame, crayon, { trip, zoom }).svg;
      expect(renderBaseMap(park, frame, crayon, { trip, zoom }).svg).toBe(a);
      expect(a).not.toMatch(/\d\.\d{3}/);
    }
  });

  it("draws walks solid, drives dashed, and numbers every step", () => {
    const { svg } = renderBaseMap(park, frame, crayon, { trip });
    const lines = layer(svg, "trip");
    expect(lines).toContain(`stroke="${crayon.walk.stroke}"`);
    expect(lines).toContain(`stroke-dasharray="${crayon.drive.dash.join(" ")}"`);
    expect(lines).not.toContain(`stroke-dasharray="${crayon.walk.free.dash.join(" ")}"`);
    expect([...numbers(svg).keys()]).toEqual([1, 2, 3]);
  });

  it("names pins first, then the trails walked, even ones that are not routes", () => {
    const { svg } = renderBaseMap(park, frame, crayon, { trip });
    // Walked trails longest walked first; the pin's name stands in for the lake's.
    expect(names(svg)).toEqual(["Ogle Lake", "Fire Tower", "看日落", "Ridge Path", "Trail 8", "Trail 7"]);
    expect(layer(svg, "labels")).toContain('font-weight="700"');
    // Without the trip, Ridge Path goes unnamed: the park has routes.
    expect(names(renderBaseMap(park, frame, crayon).svg)).toEqual(["Trail 8", "Trail 7", "Ogle Lake"]);
  });

  it("draws a pin on a lake like the lake's name: no dot, in the water's colour", () => {
    const { svg } = renderBaseMap(park, frame, crayon, { trip });
    // Fire Tower's dot only.
    expect(layer(svg, "marks").match(new RegExp(`fill="${crayon.ink}" stroke="none"`, "g"))).toHaveLength(1);
    expect(layer(svg, "labels")).toContain(`fill="${crayon.water.label}">Ogle Lake</text>`);
    expect(layer(svg, "labels")).toContain(`fill="${crayon.ink}">Fire Tower</text>`);
  });

  it("takes a pin named after a lake, just off its shore, to be on the lake", () => {
    const shore = (label: string, lat: number): TripDrawing => ({
      steps: [],
      pins: [{ id: "p1", lngLat: [-86.242, lat], label, note: "" }],
    });
    const dots = (t: TripDrawing) =>
      layer(renderBaseMap(park, frame, crayon, { trip: t }).svg, "marks").match(
        new RegExp(`fill="${crayon.ink}" stroke="none"`, "g"),
      )?.length ?? 0;
    // 50 m south of the shore, then 500 m.
    expect(dots(shore("Ogle Lake", 39.15455))).toBe(0);
    expect(dots(shore("Parking", 39.15455))).toBe(1);
    expect(dots(shore("Ogle Lake", 39.1505))).toBe(1);
  });

  it("keeps step numbers apart, and names off them", () => {
    const path: LngLat[] = [
      [-86.25, 39.17],
      [-86.24, 39.165],
    ];
    const twice: TripDrawing = { steps: [walk(path), walk(path)], pins: [] };
    const at = numbers(renderBaseMap(park, frame, crayon, { trip: twice }).svg);
    expect(Math.hypot(at.get(1)![0] - at.get(2)![0], at.get(1)![1] - at.get(2)![1])).toBeGreaterThanOrEqual(38);
    const layers = renderTrip(trip, makeProjection(frame), crayon, new Pen());
    expect(layers.avoid).toHaveLength(trip.steps.length + trip.pins.length);
  });

  it("draws names, pins and notes bigger or smaller when asked, and nothing else", () => {
    const sizes = (svg: string) => [...layer(svg, "labels").matchAll(/font-size="([\d.]+)"/g)].map((m) => +m[1]);
    const widths = (svg: string) => [...layer(svg, "labels").matchAll(/stroke-width="([\d.]+)"/g)].map((m) => +m[1]);
    const one = renderBaseMap(park, frame, crayon, { trip }).svg;
    expect(renderBaseMap(park, frame, crayon, { trip, nameScale: 1 }).svg).toBe(one);
    const half = renderBaseMap(park, frame, crayon, { trip, nameScale: 0.5 }).svg;
    expect(names(half)).toEqual(names(one));
    expect(sizes(half)).toEqual(sizes(one).map((n) => n / 2));
    expect(widths(half)).toEqual(widths(one).map((n) => n / 2));
    for (const name of ["trails", "trip", "marks"]) expect(layer(half, name)).toBe(layer(one, name));
  });

  it("draws step numbers smaller when asked: circle, digit and room kept, and nothing else", () => {
    const one = renderBaseMap(park, frame, crayon, { trip }).svg;
    expect(renderBaseMap(park, frame, crayon, { trip, numberScale: 1 }).svg).toBe(one);
    const half = renderBaseMap(park, frame, crayon, { trip, numberScale: 0.5 }).svg;
    const digits = (svg: string) =>
      [...layer(svg, "marks").matchAll(/font-size="([\d.]+)"[^>]*>\d+</g)].map((m) => +m[1]);
    expect(digits(one)).toHaveLength(trip.steps.length);
    expect(digits(half)).toEqual(digits(one).map((n) => n / 2));
    for (const name of ["trails", "trip"]) expect(layer(half, name)).toBe(layer(one, name));
    const proj = makeProjection(frame);
    const [big, small] = [1, 0.5].map((n) => renderTrip(trip, proj, crayon, new Pen(), [], [], 1, n).avoid);
    const across = ([x0, , x1]: number[]) => x1 - x0;
    trip.steps.forEach((_, i) => expect(across(small[i])).toBeCloseTo(across(big[i]) / 2));
  });

  it("draws a free part of a walk dotted, and does not count it as walked", () => {
    const path: LngLat[] = [
      [-86.25, 39.17],
      [-86.24, 39.165],
      [-86.235, 39.17],
      [-86.23, 39.16],
    ];
    const free: TripDrawing = { steps: [walk(path, [[1, 2]])], pins: [] };
    const lines = layer(renderBaseMap(park, frame, crayon, { trip: free }).svg, "trip");
    expect(lines).toContain(`stroke-dasharray="${crayon.walk.free.dash.join(" ")}"`);
    expect([...walkedSegments(free)]).toEqual([
      "-86.25,39.17;-86.24,39.165",
      "-86.24,39.165;-86.25,39.17",
      "-86.235,39.17;-86.23,39.16",
      "-86.23,39.16;-86.235,39.17",
    ]);
  });
});

describe("trip geometry", () => {
  it("bows a drive there and back to both sides", () => {
    const there = driveArc([0, 0], [100, 0]);
    const back = driveArc([100, 0], [0, 0]);
    expect(there.apex[0]).toBeCloseTo(50);
    expect(there.apex[1]).toBeCloseTo(18);
    expect(back.apex[1]).toBeCloseTo(-18);
  });

  it("splits a path into snapped and free runs that share their ends", () => {
    const path: XY[] = [
      [0, 0],
      [1, 0],
      [2, 0],
      [3, 0],
      [4, 0],
    ];
    expect(freeRuns(path, [[1, 3]])).toEqual([
      { pts: path.slice(0, 2), free: false },
      { pts: path.slice(1, 4), free: true },
      { pts: path.slice(3), free: false },
    ]);
    // A range of one point frees no segment.
    expect(freeRuns(path, [[2, 2]])).toEqual([{ pts: path, free: false }]);
    expect(freeRuns(path)).toEqual([{ pts: path, free: false }]);
  });
});

// Draws M0's day on a real park, to set beside M0's picture:
// HDTV_PARK_JSON=/path/to/way-280173685.json HDTV_M0_TRIP=/path/to/m0/trip.json \
//   HDTV_SVG_OUT=/tmp/m0.svg pnpm test trip
const realPark = process.env.HDTV_PARK_JSON;
const m0Trip = process.env.HDTV_M0_TRIP;
describe.skipIf(!realPark || !m0Trip)("M0's day on a real park", () => {
  it("names the trails walked and numbers all eight steps", () => {
    const p: Park = JSON.parse(readFileSync(realPark!, "utf8"));
    const t: TripDrawing = JSON.parse(readFileSync(m0Trip!, "utf8"));
    const { svg, proj } = renderBaseMap(p, expandBBox(p.bbox, 500), crayon, { trip: t });
    const out = process.env.HDTV_SVG_OUT;
    if (out) {
      writeFileSync(
        out,
        `<svg xmlns="http://www.w3.org/2000/svg" width="${proj.width}" height="${proj.height}">${svg}</svg>`,
      );
    }
    expect([...numbers(svg).keys()]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    // Five pins, one with a note, then the four trails walked.
    expect(names(svg).slice(7, 11).sort()).toEqual(["Trail 10", "Trail 6", "Trail 7", "Trail 8"]);
  });
});
