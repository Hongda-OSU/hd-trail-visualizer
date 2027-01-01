// The look maps are shown in, picked with the switch on a map page and
// shared by every map on screen. Kept in the webview's own storage: it
// is a taste of this machine's user, not part of any park or trip.
import { useCallback, useSyncExternalStore } from "react";
import { lookById, type MapStyle } from "../map/styles";

const KEY = "mapLook";
const listeners = new Set<() => void>();

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

function read(): string {
  return lookById(localStorage.getItem(KEY)).id;
}

export function useLook(): [MapStyle, (id: string) => void] {
  const id = useSyncExternalStore(subscribe, read);
  const set = useCallback((next: string) => {
    localStorage.setItem(KEY, lookById(next).id);
    for (const l of listeners) l();
  }, []);
  return [lookById(id), set];
}
