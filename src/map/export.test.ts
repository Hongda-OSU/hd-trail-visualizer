import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { ATTRIBUTION, MAP_H, PANEL_W, exportFrame, renderExport, scaleBar, wrap, type ExportTrip } from "./export";
import { FONT_FILES, embedFonts, hbSubset, type HbSubsetExports } from "./fonts";
import { PX_PER_M, makeProjection } from "./projection";
import { crayon } from "./styles";
import { textWidth } from "./svg";
import { driveArc } from "./trip";
import type { LngLat, Park, Pin, Step } from "./types";

const park: Park = {
  id: "way-1",
  name: "Test Park",
  osmId: "way/1",
  bbox: [-86.3, 39.1, -86.1, 39.2],
  osmBase: "2026-12-03T00:00:00Z",
  fetchedAt: "2026-12-04T00:00:00Z",
  routes: [{ ref: "8", name: "HHC Trail", wayIds: ["way/10"] }],
  features: [
    {
      type: "Feature",
      id: "way/10",
      geometry: {
        type: "LineString",
        coordinates: [
          [-86.25, 39.17],
          [-86.24, 39.165],
          [-86.23, 39.16],
          [-86.22, 39.158],
        ],
      },
      properties: { highway: "path" },
    },
    {
      type: "Feature",
      id: "way/20",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [-86.235, 39.15],
            [-86.225, 39.15],
            [-86.225, 39.155],
            [-86.235, 39.155],
            [-86.235, 39.15],
          ],
        ],
      },
      properties: { natural: "water", name: "Ogle Lake" },
    },
    {
      type: "Feature",
      id: "way/30",
      geometry: {
        type: "LineString",
        coordinates: [
          [-86.26, 39.14],
          [-86.2, 39.175],
        ],
      },
      properties: { highway: "tertiary" },
    },
  ],
};

const walk = (path: LngLat[], meters: number, note?: string, freeRanges?: [number, number][]): Step => ({
  mode: "walk",
  input: "trace",
  points: path,
  path,
  meters,
  note,
  freeRanges,
});
const drive = (a: LngLat, b: LngLat, meters: number, note?: string): Step => ({
  mode: "drive",
  input: "points",
  points: [a, b],
  path: [a, b],
  meters,
  note,
});
const pin = (id: string, lngLat: LngLat, label: string, note = ""): Pin => ({ id, lngLat, label, note });

const day: ExportTrip = {
  title: "Brown County 一日",
  date: "2026-11-28",
  steps: [
    walk(
      [
        [-86.25, 39.17],
        [-86.24, 39.165],
        [-86.23, 39.16],
      ],
      2398,
      "West Lookout 出发，Trail 8 到 Ogle Lake",
    ),
    drive([-86.23, 39.16], [-86.21, 39.168], 1799, "开车到 Trail 10"),
    walk(
      [
        [-86.21, 39.168],
        [-86.205, 39.172],
      ],
      600,
      undefined,
      [[0, 1]],
    ),
  ],
  pins: [pin("p1", [-86.25, 39.17], "West Lookout", "起点")],
};

/** Every place the trip has to show. */
const placesOf = (t: ExportTrip) => [...t.steps.flatMap((s) => s.path), ...t.pins.map((p) => p.lngLat)];

function texts(svg: string): string[] {
  return [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
}

describe("exportFrame", () => {
  const trips: Record<string, ExportTrip> = {
    day,
    "north to south": {
      ...day,
      steps: [
        walk(
          [
            [-86.23, 39.12],
            [-86.229, 39.19],
          ],
          7800,
        ),
      ],
      pins: [],
    },
    "east to west": {
      ...day,
      steps: [
        walk(
          [
            [-86.29, 39.16],
            [-86.11, 39.161],
          ],
          15500,
        ),
      ],
      pins: [],
    },
    "a short walk": {
      ...day,
      steps: [
        walk(
          [
            [-86.23, 39.16],
            [-86.2295, 39.1601],
          ],
          45,
        ),
      ],
      pins: [],
    },
  };

  for (const [name, trip] of Object.entries(trips)) {
    it(`keeps all of ${name} at least the margin inside, at 4:5 to 16:9`, () => {
      const f = exportFrame(trip.steps, trip.pins);
      const proj = makeProjection(f.frame, PX_PER_M * f.zoom);
      expect([proj.width, proj.height]).toEqual([f.width, f.height]);
      expect(f.height).toBe(MAP_H);
      expect(f.width).toBeGreaterThanOrEqual(MAP_H * 0.8 - 0.5);
      expect(f.width).toBeLessThanOrEqual((MAP_H * 16) / 9 + 0.5);
      expect(f.zoom).toBeLessThanOrEqual(4);
      for (const p of placesOf(trip)) {
        const [x, y] = proj.project(p);
        expect(x).toBeGreaterThanOrEqual(59.5);
        expect(x).toBeLessThanOrEqual(f.width - 59.5);
        expect(y).toBeGreaterThanOrEqual(59.5);
        expect(y).toBeLessThanOrEqual(f.height - 59.5);
      }
    });
  }

  it("goes as narrow as 4:5 and as wide as 16:9, and no closer than zoom 4", () => {
    expect(exportFrame(trips["north to south"].steps, []).width).toBe(864);
    expect(exportFrame(trips["east to west"].steps, []).width).toBe(1920);
    expect(exportFrame(trips["a short walk"].steps, []).zoom).toBe(4);
  });

  it("makes room for a drive's arc", () => {
    const d = drive([-86.23, 39.16], [-86.21, 39.16], 1700);
    const f = exportFrame([d], []);
    const proj = makeProjection(f.frame, PX_PER_M * f.zoom);
    const [a, b] = d.path.map(proj.project);
    const { apex } = driveArc(a, b);
    expect(apex[1]).toBeGreaterThanOrEqual(59.5);
    expect(apex[1]).toBeLessThanOrEqual(f.height - 59.5);
    // The ends sit off the middle to make room for it.
    expect(Math.abs(a[1] - f.height / 2)).toBeGreaterThan(20);
  });

  it("shows more above and below for a taller panel, at the same scale", () => {
    const f = exportFrame(day.steps, day.pins);
    const tall = exportFrame(day.steps, day.pins, 1500);
    expect(tall.zoom).toBe(f.zoom);
    expect(tall.width).toBe(f.width);
    expect(makeProjection(tall.frame, PX_PER_M * tall.zoom).height).toBe(1500);
  });
});

describe("scaleBar", () => {
  it("picks the longest round length that fits", () => {
    expect(scaleBar(PX_PER_M)).toMatchObject({ metres: 1000, label: "1 km" });
    expect(scaleBar(PX_PER_M * 4)).toMatchObject({ metres: 250, label: "250 m" });
    expect(scaleBar(PX_PER_M / 4)).toMatchObject({ metres: 2500, label: "2.5 km" });
  });
});

describe("wrap", () => {
  it("breaks between words and Chinese characters, within the width", () => {
    const s = "West Lookout 出发，Trail 8 到 Ogle Lake";
    const lines = wrap(crayon, s, 22, 326);
    expect(lines.length).toBe(2);
    for (const line of lines) expect(textWidth(crayon, line, s) * 22).toBeLessThanOrEqual(326);
    expect(lines.join("").replace(/\s/g, "")).toBe(s.replace(/\s/g, ""));
  });

  it("splits a word too long for a line", () => {
    const lines = wrap(crayon, "x".repeat(80), 22, 200);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join("")).toBe("x".repeat(80));
  });
});

describe("renderExport", () => {
  it("draws the same bytes every time", () => {
    expect(renderExport(park, day).svg).toBe(renderExport(park, day).svg);
  });

  it("sticks the trip's photos on as stamps, with room for where they were taken", () => {
    // Taken well east of everything else the trip shows.
    const away: LngLat = [-86.19, 39.166];
    const photos = [
      {
        id: "ph1",
        file: "ph1.jpg",
        width: 1200,
        height: 900,
        lngLat: [-86.24, 39.165] as LngLat,
        caption: "Ogle Lake",
      },
      { id: "ph2", file: "ph2.jpg", width: 900, height: 1200, lngLat: away },
    ];
    const href = "data:image/jpeg;base64,/9j/4AAQ";
    const { svg, width, height } = renderExport(park, { ...day, photos }, { "ph1.jpg": href });
    expect(svg).toBe(renderExport(park, { ...day, photos }, { "ph1.jpg": href }).svg);
    const stamps = svg.slice(svg.indexOf('data-layer="stamps"'), svg.indexOf('data-layer="furniture"'));
    expect(stamps.match(/data-photo="/g)).toHaveLength(2);
    // One with its picture and its words, one blank; 128 pixels on the longer side.
    expect(stamps).toContain(`<image href="${href}" x="-64" y="-57.28" width="128" height="96"`);
    expect(texts(stamps)).toEqual(["Ogle Lake"]);
    expect(stamps.match(/<rect x="-48" y="-64" width="96" height="128" fill="#d9d2c1"/g)).toHaveLength(1);
    // The map reaches the far photo's place, and each stamp is whole inside it.
    const plain = exportFrame(day.steps, day.pins);
    const wider = exportFrame(day.steps, day.pins, MAP_H, [away]);
    expect(wider.frame[2]).toBeGreaterThan(away[0]);
    expect(plain.frame[2]).toBeLessThan(wider.frame[2]);
    for (const m of stamps.matchAll(/data-photo="[^"]+" transform="translate\(([\d.-]+) ([\d.-]+)\)/g)) {
      const [x, y] = [Number(m[1]), Number(m[2])];
      expect(x > 64 && x < width - PANEL_W - 64 && y > 64 && y < height - 64).toBe(true);
    }
    // A trip with no photos has no stamps at all.
    expect(renderExport(park, day).svg).not.toContain('data-layer="stamps"');
    expect(renderExport(park, { ...day, photos: [] }).svg).toBe(renderExport(park, day).svg);
  });

  it("lays out map and panel as M0", () => {
    const { svg, width, height } = renderExport(park, day);
    const map = exportFrame(day.steps, day.pins);
    expect([width, height]).toEqual([map.width + PANEL_W, MAP_H]);
    expect(svg.startsWith(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"`)).toBe(true);
    const t = texts(svg);
    for (const s of [
      ATTRIBUTION,
      "N",
      "Brown County 一日",
      "2026-11-28 · 步行 3.0 km",
      "2.4 km",
      "开车到 Trail 10",
      "开车",
      "步行",
      "0.6 km",
      "步行（沿步道自动连线）",
      "开车（只连两点）",
      "自由线（附近没有步道）",
      "数据：OpenStreetMap，2026-12-03",
    ]) {
      expect(t).toContain(s);
    }
    // Numbered on the map and in the panel.
    expect(t.filter((s) => s === "1").length).toBe(2);
    expect(t.filter((s) => s === "3").length).toBe(2);
  });

  it("moves the north arrow and scale bar off the corners the trip runs through", () => {
    const corners = (t: ExportTrip) => {
      const { svg, width } = renderExport(park, t);
      const xOf = (s: string) => Number(new RegExp(`<text x="([\\d.]+)"[^>]*>${s}</text>`).exec(svg)![1]);
      const mapW = width - PANEL_W;
      return { north: xOf("N") > mapW / 2 ? "right" : "left", bar: xOf("\\d+ k?m") > mapW / 2 ? "right" : "left" };
    };
    expect(corners(day)).toEqual({ north: "right", bar: "left" });
    // South-west to north-east, through the corners M0 used.
    const diagonal = walk(
      [
        [-86.27, 39.12],
        [-86.13, 39.19],
      ],
      14000,
    );
    expect(corners({ ...day, steps: [diagonal], pins: [] })).toEqual({ north: "left", bar: "right" });
  });

  it("writes numbers with at most two decimals", () => {
    const { svg } = renderExport(park, day);
    expect(svg.match(/\d\.\d{3,}/g)).toBeNull();
  });

  it("leaves out steps not finished, and numbers the rest from 1", () => {
    const { svg } = renderExport(park, {
      ...day,
      steps: [walk([[-86.25, 39.17]], 0), drive([-86.23, 39.16], [-86.21, 39.168], 1799, "开车到 Trail 10")],
    });
    const t = texts(svg);
    expect(t.filter((s) => s === "1").length).toBe(2);
    expect(t).not.toContain("2");
    expect(t).not.toContain("步行（沿步道自动连线）");
    expect(t).toContain("2026-11-28");
  });

  it("refuses a trip with nothing drawn", () => {
    expect(() => renderExport(park, { ...day, steps: [walk([[-86.25, 39.17]], 0)] })).toThrow();
  });

  it("grows taller to fit the steps, and the map with it", () => {
    const many = Array.from({ length: 14 }, (_, i) =>
      walk(
        [
          [-86.25 + i * 0.002, 39.17],
          [-86.248 + i * 0.002, 39.168],
        ],
        250,
        "沿着峡谷走到瀑布下面，再从另一边的台阶爬回来看日落",
      ),
    );
    const { svg, height } = renderExport(park, { ...day, steps: many });
    expect(height).toBeGreaterThan(MAP_H);
    expect(svg).toMatch(new RegExp(`<clipPath id="map-clip"><rect x="0" y="0" width="\\d+" height="${height}"/>`));
    expect(svg).toContain(`y="${height - 40}" font-family`);
  });
});

// Draws M0's day as an export with its fonts, to set beside M0's picture:
// HDTV_PARK_JSON=/path/to/way-280173685.json HDTV_M0_TRIP=/path/to/m0/trip.json \
//   HDTV_SVG_OUT=/tmp/m0-export.svg pnpm test export
const realPark = process.env.HDTV_PARK_JSON;
const m0Trip = process.env.HDTV_M0_TRIP;
describe.skipIf(!realPark || !m0Trip)("M0's day as an export", () => {
  it("lays out all eight steps in one 1080 px picture", async () => {
    const p: Park = JSON.parse(readFileSync(realPark!, "utf8"));
    const t: ExportTrip = JSON.parse(readFileSync(m0Trip!, "utf8"));
    const picture = renderExport(p, t);
    expect(picture.height).toBe(MAP_H);
    const out = process.env.HDTV_SVG_OUT;
    if (out) {
      const wasm = createRequire(import.meta.url).resolve("harfbuzzjs/dist/harfbuzz-subset.wasm");
      const { instance } = await WebAssembly.instantiate(readFileSync(wasm));
      const fonts = Object.fromEntries(
        Object.entries(FONT_FILES).map(([family, file]) => [
          family,
          new Uint8Array(readFileSync(new URL(`../assets/fonts/${file}`, import.meta.url))),
        ]),
      );
      writeFileSync(out, embedFonts(picture.svg, fonts, hbSubset(instance.exports as unknown as HbSubsetExports)));
    }
  });
});
