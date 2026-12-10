// The trip list on the home page, read again each time the page opens.
import { useEffect, useState } from "react";
import { api, errorText, type TripEntry } from "../api";

export function useTrips() {
  const [trips, setTrips] = useState<TripEntry[]>([]);
  const [listError, setListError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api.listTrips().then(
      (list) => live && (setTrips(list), setListError(null)),
      (e) => live && setListError(errorText(e)),
    );
    return () => {
      live = false;
    };
  }, []);

  return { trips, listError };
}
