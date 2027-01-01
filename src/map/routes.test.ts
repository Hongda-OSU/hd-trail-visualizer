import { describe, expect, it } from "vitest";
import { haversine } from "./geometry";
import { expandBBox } from "./projection";
import { linesBBox, parkRoutes, routesBBox } from "./routes";
import type { LngLat, Park } from "./types";

const a: LngLat[] = [
  [-86.25, 39.17],
  [-86.24, 39.165],
];
const b: LngLat[] = [
  [-86.22, 39.17],
  [-86.21, 39.16],
];
const way = (id: string, coordinates: LngLat[]) => ({
  type: "Feature" as const,
  id,
  geometry: { type: "LineString" as const, coordinates },
  properties: { highway: "path" },
});
const park: Park = {
  id: "way-1",
  name: "Test Park",
  osmId: "way/1",
  bbox: [-86.26, 39.15, -86.2, 39.18],
  osmBase: "2026-12-03T00:00:00Z",
  fetchedAt: "2026-12-04T00:00:00Z",
  features: [way("way/10", a), way("way/11", b)],
  routes: [
    { ref: null, name: "Discovery Trail", wayIds: ["way/11"] },
    { ref: "10", name: "Fire Tower Trail", wayIds: ["way/11"] },
    // A way listed twice counts once; one missing from the file is left out.
    { ref: "8", name: "HHC Trail", wayIds: ["way/10", "way/11", "way/10", "way/99"] },
    { ref: "5", name: "Trail 5", wayIds: ["way/10"] },
    { ref: null, name: null, wayIds: ["way/10"] },
  ],
};
const m = (c: LngLat[]) => haversine(c[0], c[1]);

describe("parkRoutes", () => {
  it("lists labelled routes, numbered first, with their lengths", () => {
    expect(parkRoutes(park)).toEqual([
      { label: "Trail 5", number: "5", name: null, meters: Math.round(m(a)), wayIds: ["way/10"] },
      {
        label: "Trail 8",
        number: "8",
        name: "HHC Trail",
        meters: Math.round(m(a) + m(b)),
        wayIds: ["way/10", "way/11"],
      },
      { label: "Trail 10", number: "10", name: "Fire Tower Trail", meters: Math.round(m(b)), wayIds: ["way/11"] },
      { label: "Discovery Trail", number: null, name: null, meters: Math.round(m(b)), wayIds: ["way/11"] },
    ]);
  });
});

describe("parkRoutes in a park that names its trails by number and gives no refs", () => {
  it("reads the numbers from the names and lists by them, the rest in natural order", () => {
    const names = ["Trail 10", "Trail 2", "Loop 10", "Trail 1", "Loop 2"];
    const byName: Park = { ...park, routes: names.map((name) => ({ ref: null, name, wayIds: ["way/10"] })) };
    expect(parkRoutes(byName).map((r) => [r.number, r.label])).toEqual([
      ["1", "Trail 1"],
      ["2", "Trail 2"],
      ["10", "Trail 10"],
      [null, "Loop 2"],
      [null, "Loop 10"],
    ]);
  });
});

describe("parkRoutes in a park with no waymarked routes", () => {
  const path = (id: string, name: string | undefined, highway: string, coordinates: LngLat[]) => ({
    ...way(id, coordinates),
    properties: { highway, name },
  });
  // About 20 m.
  const short: LngLat[] = [
    [-86.25, 39.17],
    [-86.2498, 39.1701],
  ];
  const unmapped: Park = {
    ...park,
    routes: [],
    features: [
      path("way/1", "Bluff Trail", "footway", a),
      path("way/2", "Bluff Trail", "steps", b),
      path("way/3", "Canyon Trail", "path", b),
      path("way/4", undefined, "footway", a),
      path("way/5", "Upper Bridge", "footway", short),
      path("way/6", "CLOSED", "path", a),
      path("way/7", "Closed Trail", "path", a),
      path("way/8", "North 27th Road", "track", a),
      path("way/9", "Canal Trail", "cycleway", a),
      // Past the park's own box, in the margin the file also covers: a neighbour's trail.
      path("way/20", "Bluff Trail", "footway", [
        [-86.25, 39.149],
        [-86.24, 39.14],
      ]),
      path("way/21", "Dells Trail", "footway", [
        [-86.25, 39.151],
        [-86.24, 39.14],
      ]),
    ],
  };

  it("lists its named footpaths long enough to be trails, each over all its ways", () => {
    expect(parkRoutes(unmapped)).toEqual([
      { label: "Bluff Trail", number: null, name: null, meters: Math.round(m(a) + m(b)), wayIds: ["way/1", "way/2"] },
      { label: "Canyon Trail", number: null, name: null, meters: Math.round(m(b)), wayIds: ["way/3"] },
    ]);
  });

  it("leaves other named footpaths out where the park has routes", () => {
    const some: Park = { ...unmapped, routes: [{ ref: "8", name: "HHC Trail", wayIds: ["way/4"] }] };
    expect(parkRoutes(some).map((r) => r.label)).toEqual(["Trail 8"]);
  });

  it("adds a footpath named by a number to the route with that number, or lists it as one", () => {
    const partly: Park = {
      ...unmapped,
      routes: [
        { ref: null, name: "Trail 1", wayIds: ["way/4"] },
        { ref: "2", name: "CCC Trail", wayIds: ["way/4"] },
      ],
      features: [
        path("way/4", undefined, "footway", a),
        path("way/10", "Trail 1", "footway", b),
        path("way/11", "Trail 2", "path", b),
        path("way/12", "Trail #12", "footway", b),
        path("way/13", "Trail 13", "footway", short),
        path("way/14", "Trail 14", "track", a),
      ],
    };
    expect(parkRoutes(partly)).toEqual([
      { label: "Trail 1", number: "1", name: null, meters: Math.round(m(a) + m(b)), wayIds: ["way/4", "way/10"] },
      {
        label: "Trail 2",
        number: "2",
        name: "CCC Trail",
        meters: Math.round(m(a) + m(b)),
        wayIds: ["way/4", "way/11"],
      },
      { label: "Trail 12", number: "12", name: null, meters: Math.round(m(b)), wayIds: ["way/12"] },
    ]);
  });
});

describe("routesBBox", () => {
  it("spans the routes' ways and a margin round them", () => {
    const five = parkRoutes(park).filter((r) => r.label === "Trail 5");
    expect(routesBBox(park, five, 300)).toEqual(expandBBox([-86.25, 39.165, -86.24, 39.17], 300));
    expect(routesBBox(park, parkRoutes(park), 0)).toEqual([-86.25, 39.16, -86.21, 39.17]);
  });

  it("is null without routes", () => {
    expect(routesBBox(park, [], 300)).toBeNull();
  });
});

describe("linesBBox", () => {
  it("spans every line and a margin round them, or is null without a point", () => {
    expect(linesBBox([a, b], 0)).toEqual([-86.25, 39.16, -86.21, 39.17]);
    expect(linesBBox([a], 300)).toEqual(expandBBox([-86.25, 39.165, -86.24, 39.17], 300));
    expect(linesBBox([[]], 300)).toBeNull();
  });
});
