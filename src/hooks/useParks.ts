// The downloaded parks, and downloads in flight. Lives in App so a
// download keeps going when you switch pages.
import { useCallback, useEffect, useState } from "react";
import { api, errorText, type DownloadProgress, type ParkSummary } from "../api";

export interface Download {
  osmId: string;
  name: string;
  startedAt: number;
  progress?: DownloadProgress;
  error?: string;
}

function without<T>(map: Record<string, T>, key: string): Record<string, T> {
  const next = { ...map };
  delete next[key];
  return next;
}

export function useParks() {
  const [parks, setParks] = useState<ParkSummary[]>([]);
  const [listError, setListError] = useState<string | null>(null);
  const [downloads, setDownloads] = useState<Record<string, Download>>({});
  /** Bumped per park id when a download replaces its file. */
  const [revisions, setRevisions] = useState<Record<string, number>>({});

  const refresh = useCallback(() => {
    api.listParks().then(
      (list) => {
        setParks(list);
        setListError(null);
      },
      (e) => setListError(errorText(e)),
    );
  }, []);

  useEffect(refresh, [refresh]);

  const download = useCallback(
    async (osmId: string, name: string) => {
      setDownloads((d) => ({ ...d, [osmId]: { osmId, name, startedAt: Date.now() } }));
      try {
        const park = await api.downloadPark(osmId, (progress) =>
          setDownloads((d) => (d[osmId] ? { ...d, [osmId]: { ...d[osmId], progress } } : d)),
        );
        setDownloads((d) => without(d, osmId));
        setRevisions((r) => ({ ...r, [park.id]: (r[park.id] ?? 0) + 1 }));
        refresh();
        return park;
      } catch (e) {
        setDownloads((d) => ({ ...d, [osmId]: { ...d[osmId], error: errorText(e) } }));
        return null;
      }
    },
    [refresh],
  );

  /** Forgets the downloads that failed, whose message would else stay until the app quits. */
  const clearFailed = useCallback(() => {
    setDownloads((d) => {
      const failed = Object.keys(d).filter((osmId) => d[osmId].error);
      return failed.length ? failed.reduce(without, d) : d;
    });
  }, []);

  return { parks, listError, downloads, revisions, download, clearFailed };
}

export type Parks = ReturnType<typeof useParks>;
