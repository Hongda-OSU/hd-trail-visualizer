// The pictures of a trip's photos, read from its photo folder as they
// are first wanted and kept while the trip is the one open.
import { useEffect, useState } from "react";
import { api } from "../api";

/** Each photo's picture, as an object URL, by its file name. */
export type Pictures = Record<string, string>;

const NONE: Pictures = {};
// One trip's pictures at a time: another trip's let the last one's go.
let held: { tripId: string; urls: Map<string, Promise<string>> } | null = null;

function pictureUrl(tripId: string, file: string): Promise<string> {
  if (held?.tripId !== tripId) {
    const old = held?.urls;
    held = { tripId, urls: new Map() };
    old?.forEach((url) => void url.then(URL.revokeObjectURL, () => undefined));
  }
  const { urls } = held;
  let url = urls.get(file);
  if (!url) {
    url = api
      .photoPicture(tripId, file)
      .then((bytes) => URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" })));
    urls.set(file, url);
    // One that could not be read is asked for again the next time.
    url.catch(() => urls.delete(file));
  }
  return url;
}

/**
 * The pictures of `files` in trip `tripId`, those read so far; the same
 * object until another is read. A file that cannot be read has none.
 */
export function usePhotoPictures(tripId: string | undefined, files: string[]): Pictures {
  const [read, setRead] = useState<{ tripId: string; pictures: Pictures } | null>(null);
  const wanted = files.join("/");

  useEffect(() => {
    if (!tripId || !wanted) return;
    let live = true;
    const names = wanted.split("/");
    void Promise.allSettled(names.map((file) => pictureUrl(tripId, file))).then((urls) => {
      if (!live) return;
      setRead((now) => {
        const pictures = now?.tripId === tripId ? { ...now.pictures } : {};
        let fresh = now?.tripId !== tripId;
        urls.forEach((url, i) => {
          if (url.status !== "fulfilled" || pictures[names[i]] === url.value) return;
          pictures[names[i]] = url.value;
          fresh = true;
        });
        return fresh ? { tripId, pictures } : now;
      });
    });
    return () => {
      live = false;
    };
  }, [tripId, wanted]);

  return read && read.tripId === tripId ? read.pictures : NONE;
}
