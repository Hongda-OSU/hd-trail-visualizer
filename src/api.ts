// Typed wrappers around the Rust commands in src-tauri/src/lib.rs.
import { invoke } from "@tauri-apps/api/core";
import type { BBox, Park } from "./map/types";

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
}

export const api = {
  searchParks: (query: string) => invoke<Candidate[]>("search_parks", { query }),
  downloadPark: (osmId: string) => invoke<ParkSummary>("download_park", { osmId }),
  listParks: () => invoke<ParkSummary[]>("list_parks"),
  loadPark: (id: string) => invoke<Park>("load_park", { id }),
};

/** Rust commands reject with a plain string. */
export function errorText(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  return String(e);
}

/** `2026-12-05T05:13:09Z` → `2026-12-05`. */
export function day(iso: string): string {
  return iso.slice(0, 10);
}
