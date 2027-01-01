import { describe, expect, it } from "vitest";
import type { BBox, LngLat, Trip } from "./map/types";
import { toTrip } from "./tripEdit";
import {
  deletePhoto,
  moveStamp,
  newPhotos,
  placePhoto,
  placed,
  savedPhotos,
  setCaption,
  undoPhotos,
  type EditPhoto,
} from "./tripPhotos";

const FRAME: BBox = [-89.05, 41.28, -88.93, 41.34];
const IN: LngLat = [-88.99, 41.32];
const ELSEWHERE: LngLat = [-87.62, 41.88];

const picked = [
  { file: "ph1.jpg", width: 1200, height: 900, lngLat: IN },
  { file: "ph2.jpg", width: 900, height: 1200, lngLat: null },
  { file: "ph3.jpg", width: 1200, height: 800, lngLat: ELSEWHERE },
];

describe("newPhotos", () => {
  it("places what was taken on the map and leaves the rest waiting", () => {
    const photos = newPhotos(picked, FRAME);
    expect(photos).toEqual([
      { id: "ph1", file: "ph1.jpg", width: 1200, height: 900, lngLat: IN },
      { id: "ph2", file: "ph2.jpg", width: 900, height: 1200 },
      { id: "ph3", file: "ph3.jpg", width: 1200, height: 800, offMap: true },
    ]);
    expect(photos.map(placed)).toEqual([true, false, false]);
  });
});

describe("placing and moving", () => {
  const photos = newPhotos(picked, FRAME);

  it("gives a waiting photo its place, and forgets it was off the map", () => {
    const at: LngLat = [-88.98, 41.31];
    expect(placePhoto(photos, "ph3", at)[2]).toEqual({
      id: "ph3",
      file: "ph3.jpg",
      width: 1200,
      height: 800,
      lngLat: at,
    });
    expect(placePhoto(photos, "ph3", at)[0]).toBe(photos[0]);
  });

  it("moves a stamp without moving where the photo was taken", () => {
    const at: LngLat = [-88.97, 41.3];
    const moved = moveStamp(photos, "ph1", at);
    expect(moved[0]).toEqual({ ...photos[0], stampAt: at });
    // Its place can change after; the stamp stays where it was dragged.
    expect(placePhoto(moved, "ph1", ELSEWHERE)[0]).toEqual({ ...photos[0], lngLat: ELSEWHERE, stampAt: at });
  });

  it("does not move the stamp of a photo that has none", () => {
    expect(moveStamp(photos, "ph2", IN)[1]).toBe(photos[1]);
  });

  it("deletes one photo", () => {
    expect(deletePhoto(photos, "ph2").map((p) => p.id)).toEqual(["ph1", "ph3"]);
  });
});

describe("undoPhotos", () => {
  it("goes back, keeping what is written now", () => {
    const before = newPhotos(picked, FRAME);
    const now = setCaption(moveStamp(before, "ph1", ELSEWHERE), "ph1", "French Canyon");
    expect(undoPhotos(before, now)[0]).toEqual({ ...before[0], caption: "French Canyon" });
    expect(undoPhotos(before, now)[1]).toBe(before[1]);
    expect(undoPhotos(before, before)).toBe(before);
  });

  it("brings a deleted photo back as it was", () => {
    const before = setCaption(newPhotos(picked, FRAME), "ph1", "French Canyon");
    expect(undoPhotos(before, deletePhoto(before, "ph1"))).toEqual(before);
  });
});

describe("saving", () => {
  const trip: Trip = {
    id: "t",
    parkId: "relation-6421401",
    parkName: "Starved Rock State Park",
    date: "2026-12-06",
    title: "",
    steps: [],
    pins: [],
    createdAt: "2026-12-06T00:00:00Z",
    updatedAt: "2026-12-06T00:00:00Z",
  };

  it("saves only photos with a place, without editor fields or an empty caption", () => {
    let photos: EditPhoto[] = newPhotos(picked, FRAME);
    photos = setCaption(photos, "ph1", "  ");
    expect(savedPhotos(photos)).toEqual([{ id: "ph1", file: "ph1.jpg", width: 1200, height: 900, lngLat: IN }]);
    photos = setCaption(placePhoto(photos, "ph3", IN), "ph3", "砂岩洞");
    expect(savedPhotos(photos)[1]).toEqual({
      id: "ph3",
      file: "ph3.jpg",
      width: 1200,
      height: 800,
      lngLat: IN,
      caption: "砂岩洞",
    });
  });

  it("leaves `photos` out of a trip that has none", () => {
    const waiting = newPhotos(picked.slice(1), FRAME);
    expect("photos" in toTrip(trip, [], waiting)).toBe(false);
    expect("photos" in toTrip({ ...trip, photos: [] }, [], [])).toBe(false);
    expect(toTrip(trip, [], newPhotos(picked, FRAME)).photos).toHaveLength(1);
  });
});
