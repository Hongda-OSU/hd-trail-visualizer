import { describe, expect, it } from "vitest";
import { renderBaseMap } from "./basemap";
import type { XY } from "./geometry";
import { expandBBox, makeProjection } from "./projection";
import { STAMP, placeStamps, renderStamps, type Stamp } from "./stamps";
import { crayon } from "./styles";
import { Pen, type Box } from "./svg";
import type { TripDrawing } from "./trip";
import type { LngLat, Park, Photo } from "./types";

const park: Park = {
  id: "way-1",
  name: "Test Park",
  osmId: "way/1",
  bbox: [-86.26, 39.15, -86.2, 39.18],
  osmBase: "2026-12-03T00:00:00Z",
  fetchedAt: "2026-12-04T00:00:00Z",
  routes: [{ ref: "8", name: null, wayIds: ["way/10"] }],
  features: [
    {
      type: "Feature",
      id: "way/10",
      geometry: {
        type: "LineString",
        coordinates: [
          [-86.25, 39.17],
          [-86.23, 39.16],
          [-86.21, 39.16],
        ],
      },
      properties: { highway: "path" },
    },
  ],
};
const frame = expandBBox(park.bbox, 500);
const path: LngLat[] = [
  [-86.25, 39.17],
  [-86.23, 39.16],
  [-86.21, 39.16],
];

const photo = (id: string, lngLat: LngLat, more: Partial<Photo> = {}): Photo => ({
  id,
  file: `${id}.jpg`,
  width: 1200,
  height: 800,
  lngLat,
  ...more,
});
const wide = photo("ph1", [-86.24, 39.165], { caption: "Ogle Lake" });
const tall = photo("ph2", [-86.2395, 39.1648], { width: 800, height: 1200 });
const trip: TripDrawing = {
  steps: [{ mode: "walk", input: "trace", points: [path[0], path[2]], path, meters: 3000 }],
  pins: [{ id: "p1", lngLat: [-86.23, 39.16], label: "Lookout", note: "" }],
  photos: [wide, tall],
};

const boxOf = (s: Stamp, room = 0): Box => [
  s.center[0] - s.width / 2 - room,
  s.center[1] - s.height / 2 - room,
  s.center[0] + s.width / 2 + room,
  s.center[1] + s.height / 2 + room,
];
const apart = (a: Box, b: Box) => a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1];
const holds = (b: Box, [x, y]: XY) => x > b[0] && x < b[2] && y > b[1] && y < b[3];

describe("photo stamps", () => {
  it("adds nothing to a trip without photos", () => {
    const bare = { ...trip, photos: undefined };
    const a = renderBaseMap(park, frame, crayon, { trip: bare });
    expect(a.svg).not.toContain('data-layer="stamps"');
    expect(a.stamps).toEqual([]);
    expect(renderBaseMap(park, frame, crayon, { trip: { ...trip, photos: [] } }).svg).toBe(a.svg);
  });

  it("sizes a stamp by its photo: the longer side as asked, a deeper foot for words", () => {
    const proj = makeProjection(frame);
    const [a, b] = placeStamps([wide, tall], proj.project, 100, [], [], [0, 0, proj.width, proj.height]);
    // 100 by 67 and 67 by 100, a margin of 8.5 each side, and 23 under the words.
    expect([a.width, a.height]).toEqual([117, 67 + 8.5 + 23]);
    expect([b.width, b.height]).toEqual([84, 117]);
    // A few spaces are no words.
    const [c] = placeStamps([{ ...wide, caption: "  " }], proj.project, 100, [], [], [0, 0, 9999, 9999]);
    expect(c.height).toBe(84);
  });

  it("puts each stamp beside its place, off the trip's lines, its numbers, its pins and the other stamps", () => {
    const { svg, stamps, proj } = renderBaseMap(park, frame, crayon, { trip });
    expect(stamps.map((s) => s.id)).toEqual(["ph1", "ph2"]);
    const line = path.map(proj.project);
    const onLine: XY[] = [];
    for (let i = 1; i < line.length; i++) {
      for (let t = 0; t <= 1; t += 0.01) {
        onLine.push([
          line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t,
          line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t,
        ]);
      }
    }
    for (const s of stamps) {
      const box = boxOf(s);
      expect(onLine.some((p) => holds(box, p))).toBe(false);
      // Beside its place, not on it, and not far off.
      expect(holds(box, s.at)).toBe(false);
      expect(Math.hypot(s.center[0] - s.at[0], s.center[1] - s.at[1])).toBeLessThan(STAMP * 2.5);
      expect(holds(box, proj.project([-86.23, 39.16]))).toBe(false);
    }
    expect(apart(boxOf(stamps[0]), boxOf(stamps[1]))).toBe(true);
    const number = /data-layer="marks">.*?<text x="([\d.-]+)" y="([\d.-]+)"/.exec(svg)!;
    for (const s of stamps) expect(holds(boxOf(s), [Number(number[1]), Number(number[2])])).toBe(false);
    // Drawn last, over everything else.
    expect(svg.indexOf('data-layer="stamps"')).toBeGreaterThan(svg.indexOf('data-layer="marks"'));
  });

  it("leaves a dragged stamp where it was dropped", () => {
    const dropped: LngLat = [-86.22, 39.17];
    const moved = { ...trip, photos: [{ ...wide, stampAt: dropped }, tall] };
    const { stamps, proj } = renderBaseMap(park, frame, crayon, { trip: moved });
    expect(stamps[0].center).toEqual(proj.project(dropped));
    expect(stamps[0].at).toEqual(proj.project(wide.lngLat));
  });

  it("moves a stamp dropped over the picture's edge back inside it", () => {
    const proj = makeProjection(frame);
    const past = proj.invert([proj.width + 40, -40]);
    const edges: [number, number, number, number] = [0, 0, proj.width, proj.height];
    const [s] = placeStamps([{ ...wide, stampAt: past }], proj.project, STAMP, [], [], edges);
    expect(s.center[0]).toBeCloseTo(proj.width - s.width / 2, 5);
    expect(s.center[1]).toBeCloseTo(s.height / 2, 5);
  });

  it("keeps stamps inside the picture and off the boxes it is told to keep clear", () => {
    const proj = makeProjection(frame);
    const corner = proj.invert([20, 20]);
    const [s] = placeStamps([photo("ph1", corner)], proj.project, STAMP, [], [], [0, 0, proj.width, proj.height]);
    const box = boxOf(s);
    expect(box[0] >= 0 && box[1] >= 0 && box[2] <= proj.width && box[3] <= proj.height).toBe(true);
    const at = proj.project(wide.lngLat);
    const free = placeStamps([wide], proj.project, STAMP, [], [], [0, 0, proj.width, proj.height])[0];
    const taken = boxOf(free);
    const [pushed] = placeStamps([wide], proj.project, STAMP, [], [taken], [0, 0, proj.width, proj.height]);
    expect(apart(boxOf(pushed), taken)).toBe(true);
    expect(pushed.at).toEqual(at);
  });

  it("draws the stamp: a toothed edge, the picture, the words, a line to the place", () => {
    const hrefs = { "ph1.jpg": "blob:one" };
    const { svg, stamps } = renderBaseMap(park, frame, crayon, { trip, stamps: { hrefs } });
    const layer = svg.split('data-layer="stamps">')[1];
    expect(layer).toContain('data-photo="ph1"');
    expect(layer).toContain('<image href="blob:one"');
    expect(layer).toContain(">Ogle Lake</text>");
    // The photo without a picture yet is a blank stamp, not a broken one.
    expect(layer.split('data-photo="ph2"')[1]).not.toContain("<image");
    // Teeth all round: an arc every tenth of the longer side or so.
    const teeth = (layer.split('data-photo="ph1"')[1].split("</g>")[0].match(/A/g) ?? []).length / 2;
    expect(teeth).toBeGreaterThan(30);
    // A dot at each place.
    for (const s of stamps) expect(layer).toContain(`<circle cx="${Math.round(s.at[0] * 100) / 100}"`);
    expect(layer).not.toMatch(/\d\.\d{3}/);
  });

  it("writes words that are too long smaller, and escapes them", () => {
    const long = { ...wide, caption: "A very long line of words <for> one small stamp & more" };
    const proj = makeProjection(frame);
    const placed = placeStamps([long, wide], proj.project, STAMP, [], [], [0, 0, proj.width, proj.height]);
    const out = renderStamps([long, wide], placed, crayon, new Pen());
    const sizes = [...out.matchAll(/font-size="([\d.]+)"/g)].map((m) => Number(m[1]));
    expect(sizes[1]).toBe(STAMP * 0.15);
    expect(sizes[0]).toBeLessThan(sizes[1] / 2);
    expect(out).toContain("&lt;for&gt; one small stamp &amp; more");
  });

  it("tilts each photo its own way, the same every time, and draws at the size asked", () => {
    const a = renderBaseMap(park, frame, crayon, { trip });
    const b = renderBaseMap(park, frame, crayon, { trip });
    expect(b.svg).toBe(a.svg);
    expect(a.stamps[0].tilt).not.toBe(a.stamps[1].tilt);
    // Taking the first photo off leaves the second its tilt.
    const alone = renderBaseMap(park, frame, crayon, { trip: { ...trip, photos: [tall] } });
    expect(alone.stamps[0].tilt).toBe(a.stamps[1].tilt);
    const small = renderBaseMap(park, frame, crayon, { trip, stamps: { size: 64 } });
    expect(small.stamps[1].height).toBe(a.stamps[1].height / 2);
  });

  it("keeps the map's names off the stamps", () => {
    const plain = renderBaseMap(park, frame, crayon, { trip: { ...trip, photos: [] } });
    const name = /<text x="([\d.-]+)" y="([\d.-]+)"[^>]*>Trail 8<\/text>/;
    const was = name.exec(plain.svg)!;
    // A stamp dropped right on the trail's name.
    const on = plain.proj.invert([Number(was[1]), Number(was[2])]);
    const covered = renderBaseMap(park, frame, crayon, { trip: { ...trip, photos: [{ ...wide, stampAt: on }] } });
    const box = boxOf(covered.stamps[0]);
    expect(holds(box, [Number(was[1]), Number(was[2])])).toBe(true);
    // The name goes elsewhere along the trail, or is left out.
    const now = name.exec(covered.svg);
    if (now) expect(holds(box, [Number(now[1]), Number(now[2])])).toBe(false);
  });
});
