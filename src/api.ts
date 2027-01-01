// Typed wrappers around the Rust commands in src-tauri/src/lib.rs.
import { Channel, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { GroundKind } from "./map/styles";
import type { BBox, LngLat, Park, Trip } from "./map/types";
import type { Routed } from "./tripEdit";

export interface Candidate {
  osmId: string;
  name: string;
  /** The OSM tag that made it a park, e.g. `leisure=nature_reserve`. */
  kind: string;
  /** Where it is, e.g. "Brown County, Indiana, United States". */
  place: string;
  bbox: BBox;
}

export interface ParkSummary {
  id: string;
  name: string;
  osmId: string;
  bbox: BBox;
  osmBase: string;
  fetchedAt: string;
  /** Trails with a name, each name counted once. */
  namedTrails: number;
  /** Every trail in the file end to end. */
  trailMeters: number;
  /** Lakes and ponds with a name, each name counted once. */
  lakes: number;
}

/** One line of the trip list: a trip, or a file that is not a valid trip. */
export type TripEntry =
  | {
      file: string;
      id: string;
      parkId: string;
      parkName: string;
      date: string;
      title: string;
      /** How many steps it has. */
      steps: number;
      walkMeters: number;
      driveMeters: number;
      /** The park file is gone; opening the trip offers to download it again. */
      parkMissing: boolean;
    }
  | { file: string; error: string };

/**
 * What adding one photo came to: its copy in the trip's photo folder,
 * and where it says it was taken, or why it was not added. `name` is
 * the file picked.
 */
export type AddedPhoto =
  | { name: string; file: string; width: number; height: number; lngLat: LngLat | null }
  | { name: string; error: string };

/** A trip and the file it is saved in, under `trips/`. */
export interface TripFile {
  file: string;
  trip: Trip;
}

/** What a download is doing; `attempt` counts rounds over the servers from 1. */
export type DownloadProgress =
  | { kind: "trying"; server: string; attempt: number }
  | { kind: "waiting"; seconds: number; attempt: number }
  /** The park is saved; its ground pictures are being fetched. */
  | { kind: "ground" };

/** Which pictures of the ground a park has, and the box they cover. */
export interface Ground {
  bbox: BBox;
  fetchedAt: string;
  relief: boolean;
  aerial: boolean;
}

/** A place to walk to and the way there along the trails. */
export interface Place {
  name: string;
  /** Where the place is; `path` ends on the trail beside it. */
  at: LngLat;
  /** Whole metres, one way. */
  meters: number;
  path: LngLat[];
}

/** A park's places, nearest first, as walked to from its visitor centre, `from`. */
export interface Places {
  from: string;
  places: Place[];
}

export const api = {
  searchParks: (query: string) => invoke<Candidate[]>("search_parks", { query }),
  downloadPark: (osmId: string, onProgress: (p: DownloadProgress) => void) => {
    const channel = new Channel<DownloadProgress>();
    channel.onmessage = onProgress;
    return invoke<ParkSummary>("download_park", { osmId, onProgress: channel });
  },
  listParks: () => invoke<ParkSummary[]>("list_parks"),
  loadPark: (id: string) => invoke<Park>("load_park", { id }),
  /** None for a park downloaded before there were ground pictures, or outside the United States. */
  groundInfo: (parkId: string) => invoke<Ground | null>("ground_info", { parkId }),
  /** A ground picture's JPEG. */
  groundPicture: (parkId: string, kind: GroundKind) => invoke<ArrayBuffer>("ground_picture", { parkId, kind }),
  listTrips: () => invoke<TripEntry[]>("list_trips"),
  loadTrip: (file: string) => invoke<Trip>("load_trip", { file }),
  createTrip: (parkId: string, date: string, title: string) => invoke<TripFile>("create_trip", { parkId, date, title }),
  /** Saves `trip`, read from `file`; the file it is in now comes back, renamed if its date changed. */
  saveTrip: (file: string, trip: Trip) => invoke<TripFile>("save_trip", { file, trip }),
  /** Asks which photos to stick on the trip and copies each, small and without its place; none when cancelled. */
  addPhotos: (tripId: string) => invoke<AddedPhoto[]>("add_photos", { tripId }),
  /** A photo's JPEG bytes. */
  photoPicture: (tripId: string, file: string) => invoke<ArrayBuffer>("photo_picture", { tripId, file }),
  /** The park's overlooks, canyons and rocks with the ways to them; null when its file has no visitor centre. */
  places: (parkId: string) => invoke<Places | null>("places", { parkId }),
  /** Joins placed points along the park's trails; points farther than `snapMeters` from a trail stay put. */
  route: (parkId: string, points: LngLat[], snapMeters: number) =>
    invoke<Routed>("route", { parkId, points, snapMeters }),
  /**
   * Snaps a traced line onto the trails it follows; parts farther than `snapMeters` stay as traced.
   * Given `from`, where the line before it ends, the line goes on from there: along trails if it
   * starts farther away.
   */
  matchStroke: (parkId: string, stroke: LngLat[], snapMeters: number, from?: LngLat) =>
    invoke<Routed>("match_stroke", { parkId, stroke, snapMeters, from: from ?? null }),
  /** The track in a GPX file's text, thinned to about 10 m apart; rejects a file with no track in the park. */
  readGpx: (parkId: string, text: string) => invoke<LngLat[]>("read_gpx", { parkId, text }),
  /**
   * Asks where to save a picture of the trip in `file`, offering a name with its style and
   * format, and saves `bytes` there; the path, or null when the dialog is cancelled.
   */
  exportPicture: (file: string, style: string, format: "png" | "svg", bytes: Uint8Array) =>
    invoke<string | null>("export_picture", bytes, {
      headers: { "x-trip-file": file, "x-style": style, "x-format": format },
    }),
  /** Asks for a folder and copies the trip in `file` and its park into its trips/ and parks/; the folder, or null. */
  exportTrip: (file: string) => invoke<string | null>("export_trip", { file }),
  /** Puts `width` × `height` RGBA pixels on the clipboard. */
  copyPicture: (rgba: Uint8Array, width: number, height: number) =>
    invoke<void>("copy_picture", rgba, { headers: { "x-width": String(width), "x-height": String(height) } }),
  /** While set, closing the window or quitting asks the page first, through onCloseRequest. */
  setUnsaved: (unsaved: boolean) => invoke<void>("set_unsaved", { unsaved }),
  quitAnyway: () => invoke<void>("quit_anyway"),
  /** Calls back when the window is closed or the app quit while setUnsaved is on; resolves to stop listening. */
  onCloseRequest: (f: () => void) => listen("confirm-close", f),
};

/** A park id back to its OSM id: `way-280173685` → `way/280173685`. */
export function osmIdOf(parkId: string): string {
  return parkId.replace("-", "/");
}

/** Rust commands reject with a plain string. */
export function errorText(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  return String(e);
}

/** Metres as kilometres with one decimal: `11300` → `11.3 km`. */
export function km(meters: number): string {
  return `${(meters / 1000).toFixed(1)} km`;
}

/** A park's length of trail: whole kilometres, or one decimal under 10 km. */
export function trailKm(meters: number): string {
  return meters < 10_000 ? km(meters) : `${Math.round(meters / 1000)} km`;
}

/** A park's name without a trailing "State Park" or "National Park", for narrow places. */
export function shortPark(name: string): string {
  return name.replace(/ (State|National) Park$/, "");
}

/** A UTC timestamp as the local calendar day: `2026-12-05T05:13:09Z` → `2026-12-04` in Chicago. */
export function day(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
