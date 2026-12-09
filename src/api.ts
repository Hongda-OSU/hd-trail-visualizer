// Typed wrappers around the Rust commands in src-tauri/src/lib.rs.
import { Channel, invoke } from "@tauri-apps/api/core";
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

/** What a download is doing; `attempt` counts rounds over the servers from 1. */
export type DownloadProgress =
  { kind: "trying"; server: string; attempt: number } | { kind: "waiting"; seconds: number; attempt: number };

export const api = {
  searchParks: (query: string) => invoke<Candidate[]>("search_parks", { query }),
  downloadPark: (osmId: string, onProgress: (p: DownloadProgress) => void) => {
    const channel = new Channel<DownloadProgress>();
    channel.onmessage = onProgress;
    return invoke<ParkSummary>("download_park", { osmId, onProgress: channel });
  },
  listParks: () => invoke<ParkSummary[]>("list_parks"),
  loadPark: (id: string) => invoke<Park>("load_park", { id }),
};

/** Rust commands reject with a plain string. */
export function errorText(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  return String(e);
}

/** A UTC timestamp as the local calendar day: `2026-12-05T05:13:09Z` → `2026-12-04` in Chicago. */
export function day(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
