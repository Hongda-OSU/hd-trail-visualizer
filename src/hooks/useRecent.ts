// The trips opened last, newest first, for the home page's sidebar. Kept
// by trip id, which stays the same when a new date renames the file, in
// the webview's own storage: the trip files do not change.
import { useCallback, useState } from "react";

const KEY = "recentTrips";
export const RECENT_MAX = 3;

/** `ids` with `id` moved to the front, at most `RECENT_MAX` long. */
export function pushRecent(ids: string[], id: string): string[] {
  return [id, ...ids.filter((x) => x !== id)].slice(0, RECENT_MAX);
}

/** Stored ids, or none when the value is missing or not a list of strings. */
export function readRecent(raw: string | null): string[] {
  try {
    const value: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(value) ? value.filter((x): x is string => typeof x === "string").slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

export function useRecent() {
  const [ids, setIds] = useState(() => readRecent(localStorage.getItem(KEY)));
  const add = useCallback((id: string) => {
    setIds((prev) => {
      const next = pushRecent(prev, id);
      localStorage.setItem(KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  return { ids, add };
}
