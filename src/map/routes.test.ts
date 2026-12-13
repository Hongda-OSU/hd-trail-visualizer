import { describe, expect, it } from "vitest";
import { haversine } from "./geometry";
import { expandBBox } from "./projection";
import { parkRoutes, routesBBox } from "./routes";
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
