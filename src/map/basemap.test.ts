import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { groundMarkup, renderBaseMap, trailName } from "./basemap";
import { TrailIndex } from "./hit";
import { expandBBox, makeProjection } from "./projection";
import { aerial, crayon, forest } from "./styles";
import type { BBox, FeatureProps, LngLat, Park } from "./types";

const park: Park = {
  id: "way-1",
  name: "Test Park",
  osmId: "way/1",
  bbox: [-86.26, 39.15, -86.2, 39.18],
  osmBase: "2026-12-03T00:00:00Z",
  fetchedAt: "2026-12-04T00:00:00Z",
  routes: [
    { ref: "8", name: "HHC Trail", wayIds: ["way/10"] },
    { ref: null, name: "Discovery Trail", wayIds: ["way/11"] },
  ],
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
        ],
      },
      properties: { highway: "path", nodeIds: [1, 2, 3] },
    },
    {
      type: "Feature",
      id: "way/11",
      geometry: {
        type: "LineString",
        coordinates: [
          [-86.22, 39.17],
          [-86.21, 39.16],
        ],
      },
      properties: { highway: "footway", name: "Discovery", nodeIds: [4, 5] },
    },
    {
      type: "Feature",
      id: "way/12",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [-86.245, 39.155],
            [-86.235, 39.155],
            [-86.24, 39.158],
            [-86.245, 39.155],
          ],
        ],
      },
      properties: { natural: "water", name: "Ogle Lake" },
    },
    {
      type: "Feature",
      id: "way/13",
      geometry: {
        type: "LineString",
        coordinates: [
          [-86.25, 39.152],
          [-86.21, 39.152],
        ],
      },
      properties: { waterway: "stream" },
    },
  ],
};

const frame: BBox = expandBBox(park.bbox, 500);

const line = (id: string, coordinates: LngLat[], properties: FeatureProps) => ({
  type: "Feature" as const,
  id,
  geometry: { type: "LineString" as const, coordinates },
  properties,
});

/** The test park plus things only some zooms draw. */
const detailed: Park = {
  ...park,
  features: [
    ...park.features,
    // An 86 m footway touching nothing: 6 px at zoom 1/4.
    line(
      "way/20",
      [
        [-86.205, 39.175],
        [-86.204, 39.175],
      ],
      { highway: "footway" },
    ),
    line(
      "way/23",
      [
        [-86.255, 39.162],
        [-86.235, 39.162],
      ],
      { highway: "path", name: "Ridge Path" },
    ),
    line(
      "way/21",
      [
        [-86.255, 39.175],
        [-86.25, 39.175],
      ],
      { highway: "service" },
    ),
    {
      type: "Feature",
      id: "way/22",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [-86.215, 39.155],
            [-86.2147, 39.155],
            [-86.2147, 39.1553],
            [-86.215, 39.155],
          ],
        ],
      },
      properties: { natural: "water" },
    },
  ],
};

describe("renderBaseMap", () => {
  it("gives the same markup for the same input", () => {
    const a = renderBaseMap(park, frame, crayon).svg;
    const b = renderBaseMap(park, frame, crayon).svg;
    expect(a).toBe(b);
    expect(a.length).toBeGreaterThan(1000);
  });

  it("draws every layer and names the trails", () => {
    const { svg } = renderBaseMap(park, frame, crayon);
    for (const layer of ["water", "rivers", "roads", "trails", "labels"]) {
      expect(svg).toContain(`data-layer="${layer}"`);
    }
    expect(svg).toContain(">Trail 8</text>");
    expect(svg).toContain(">Discovery Trail</text>");
    expect(svg).toContain(`stroke="${crayon.river.stroke}"`);
    expect(svg).toContain(`stroke="${crayon.water.fill}"`);
  });

  it("writes numbers with at most two decimals", () => {
    for (const zoom of [0.25, 1, 4]) {
      expect(renderBaseMap(park, frame, crayon, { zoom }).svg).not.toMatch(/\d\.\d{3}/);
    }
  });

  it("leaves out what is too small to see zoomed out, and adds minor roads zoomed in", () => {
    const paths = (zoom: number, layer: string) => {
      const svg = renderBaseMap(detailed, frame, crayon, { zoom }).svg;
      return svg.split(`data-layer="${layer}">`)[1].split("</g>")[0].match(/<path/g)?.length ?? 0;
    };
    expect(paths(0.25, "trails")).toBe(paths(1, "trails") - 1);
    expect(paths(0.25, "water")).toBeLessThan(paths(1, "water"));
    expect(paths(0.25, "rivers")).toBe(paths(1, "rivers"));
    expect(paths(1, "roads")).toBe(0);
    // One service road: its edges, then its middle.
    expect(paths(2, "roads")).toBe(2);
  });

  it("draws what another zoom would when asked, at the size of its own", () => {
    const draw = (options: { zoom: number; detail?: number }) => renderBaseMap(detailed, frame, crayon, options);
    const paths = (svg: string, layer: string) =>
      svg.split(`data-layer="${layer}">`)[1].split("</g>")[0].match(/<path/g)?.length ?? 0;
    expect(draw({ zoom: 2, detail: 2 }).svg).toBe(draw({ zoom: 2 }).svg);
    const close = draw({ zoom: 2, detail: 1 });
    expect(paths(close.svg, "roads")).toBe(0);
    expect(close.proj.width).toBe(draw({ zoom: 2 }).proj.width);
    const far = draw({ zoom: 1, detail: 0.5 });
    expect(paths(far.svg, "trails")).toBe(paths(draw({ zoom: 1 }).svg, "trails") - 1);
  });

  it("names routes and lakes, and other trails only in a park without routes", () => {
    const at = (zoom: number, p = detailed) => renderBaseMap(p, frame, crayon, { zoom }).svg;
    for (const zoom of [0.25, 1, 4]) {
      expect(at(zoom)).toContain(">Trail 8</text>");
      expect(at(zoom)).toContain(">Ogle Lake</text>");
      expect(at(zoom)).not.toContain(">Ridge Path</text>");
      expect(at(zoom, { ...detailed, routes: [] })).toContain(">Ridge Path</text>");
    }
  });

  it("draws only the part of a lake near the frame", () => {
    // A lake hundreds of kilometres across, as Lake Michigan beside a city park.
    const lake: Park = {
      ...park,
      features: [
        ...park.features,
        {
          type: "Feature",
          id: "relation/9",
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [-90, 35],
                [-80, 35],
                [-80, 45],
                [-90, 45],
                [-90, 35],
              ],
            ],
          },
          properties: { natural: "water", name: "Big Lake" },
        },
      ],
    };
    const { svg, proj } = renderBaseMap(lake, frame, crayon);
    const water = svg.split('data-layer="water">')[1].split('<g data-layer="rivers">')[0];
    const numbers = [...water.matchAll(/ d="([^"]+)"/g)].flatMap((m) => m[1].match(/-?\d+(\.\d+)?/g)!.map(Number));
    const xs = numbers.filter((_, i) => i % 2 === 0);
    const ys = numbers.filter((_, i) => i % 2 === 1);
    // Past the frame by the clip's 40 px, and a little wobble.
    expect(Math.min(...xs)).toBeGreaterThan(-60);
    expect(Math.max(...xs)).toBeLessThan(proj.width + 60);
    expect(Math.min(...ys)).toBeGreaterThan(-60);
    expect(Math.max(...ys)).toBeLessThan(proj.height + 60);
  });

  it("draws at other zooms with lines and text the same size in pixels", () => {
    const sizes = (svg: string) => new Set(svg.match(/(stroke-width|font-size)="[\d.]+"/g));
    const one = renderBaseMap(park, frame, crayon);
    expect(sizes(one.svg)).toContain('font-size="17"');
    expect(renderBaseMap(park, frame, crayon, { zoom: 1 }).svg).toBe(one.svg);
    for (const zoom of [0.5, 2]) {
      const other = renderBaseMap(park, frame, crayon, { zoom });
      expect(Math.abs(other.proj.width - one.proj.width * zoom)).toBeLessThanOrEqual(1);
      expect(sizes(other.svg)).toEqual(sizes(one.svg));
    }
  });
});

describe("a picture of the ground", () => {
  const picture = { href: "blob:ground", bbox: frame };

  it("is left out by a style that has no use for one", () => {
    expect(renderBaseMap(park, frame, crayon, { ground: picture }).svg).toBe(renderBaseMap(park, frame, crayon).svg);
  });

  it("takes the paper's place under the lines, across the box it covers", () => {
    const { svg, proj } = renderBaseMap(park, frame, forest, { ground: picture });
    expect(svg).not.toContain(`fill="${forest.paper}"/><g clip-path`);
    // The frame's far corner, to two decimals as every number is.
    const [w, h] = proj.project([frame[2], frame[1]]).map((n) => Math.round(n * 100) / 100);
    const image = `<image href="blob:ground" x="0" y="0" width="${w}" height="${h}"`;
    expect(svg).toContain(`fill="${forest.ground!.under}"/>${image}`);
    expect(svg).toContain('opacity="0.5" style="mix-blend-mode:multiply"/><g data-layer="water">');
  });

  it("shows through the satellite look's lakes and roads, under a wash", () => {
    const { svg } = renderBaseMap(park, frame, aerial, { ground: picture });
    expect(svg).toContain(`fill="${aerial.ground!.veil!.fill}" opacity="0.4"/><g data-layer="water" opacity="0.55">`);
    expect(svg).toContain('<g data-layer="roads" opacity="0.8">');
    // Without its photo the look has its paper and solid lines.
    const bare = renderBaseMap(park, frame, aerial).svg;
    expect(bare).toContain(`fill="${aerial.paper}"/><g clip-path`);
    expect(bare).toContain('<g data-layer="water">');
  });

  it("is left to the caller when the caller lays it", () => {
    const { svg, proj } = renderBaseMap(park, frame, forest, { zoom: 2, ground: { ...picture, laid: true } });
    expect(svg).not.toContain("<image");
    expect(svg).toContain('<g clip-path="url(#map-clip)"><g data-layer="water">');
    // Laid at zoom 1 under a map drawn at any zoom.
    const one = makeProjection(frame);
    const [w] = one.project([frame[2], frame[1]]).map((n) => Math.round(n * 100) / 100);
    expect(proj.width).toBeGreaterThan(one.width * 1.9);
    expect(groundMarkup(forest, one, picture)).toContain(`<image href="blob:ground" x="0" y="0" width="${w}"`);
    expect(groundMarkup(crayon, one, picture)).toBe("");
  });
});

describe("trail names and hit testing", () => {
  it("names a trail by its route's label and name, else by its own name", () => {
    expect(trailName(park, "way/10")).toBe("Trail 8 · HHC Trail");
    expect(trailName(park, "way/11")).toBe("Discovery Trail");
    expect(trailName(park, "way/99")).toBeNull();
  });

  it("names a trail on two routes by both, one to a line", () => {
    const shared: Park = { ...park, routes: [...park.routes, { ref: "9", name: "Trail 9", wayIds: ["way/10"] }] };
    expect(trailName(shared, "way/10")).toBe("Trail 8 · HHC Trail\nTrail 9");
  });

  it("finds the nearest trail within reach", () => {
    const proj = makeProjection(frame);
    const index = new TrailIndex(park, proj);
    const [x, y] = proj.project([-86.24, 39.165]);
    expect(index.nearest([x + 3, y + 3], 10)).toBe("way/10");
    expect(index.nearest([x + 300, y + 300], 10)).toBeNull();
  });
});

// HDTV_PARK_JSON=/path/to/way-280173685.json pnpm test
const real = process.env.HDTV_PARK_JSON;
describe.skipIf(!real)("a real park", () => {
  it("renders quickly enough to open", () => {
    const p: Park = JSON.parse(readFileSync(real!, "utf8"));
    const t0 = performance.now();
    const { svg, proj } = renderBaseMap(p, expandBBox(p.bbox, 500), crayon);
    const ms = performance.now() - t0;
    console.log(`${p.name}: ${proj.width}×${proj.height}px, ${(svg.length / 1e6).toFixed(1)} MB, ${ms.toFixed(0)} ms`);
    expect(ms).toBeLessThan(5000);
  });
});
